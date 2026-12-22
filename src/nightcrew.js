import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import {
  assertInsideRunsBase, appendLedger, readLedger, verifyLedger, writeCheckpoint, readCheckpoint,
  recordExternalAction,
} from './ledger.js';
import { isAllowedRepairPath, evaluateMerge, validateAgentOutput, classifyFinding } from './policy.js';

const [mode, ...args] = process.argv.slice(2);
if (mode !== 'run' && mode !== 'soak') {
  console.error('Usage: node src/nightcrew.js <run|soak> [--run-dir <dir>] [--skip-tests]');
  process.exit(2);
}

const { values } = parseArgs({
  args,
  options: {
    'run-dir': { type: 'string', default: 'runs/default' },
    'skip-tests': { type: 'boolean', default: false },
    ...(mode === 'run' ? {
      'step-delay-ms': { type: 'string', default: '0' },
    } : {
      minutes: { type: 'string', default: '90' },
      seconds: { type: 'string' },
      'heartbeat-seconds': { type: 'string', default: '60' },
      'test-every': { type: 'string', default: '10' },
    }),
  },
});

function numberOption(name, minimum = 0) {
  const n = Number(values[name]);
  if (!Number.isFinite(n) || n < minimum || (name === 'test-every' && !Number.isInteger(n))) {
    console.error(`Invalid --${name}`);
    process.exit(2);
  }
  return n;
}

let dir;
try {
  dir = assertInsideRunsBase(values['run-dir']);
} catch {
  console.error('Run directory refused: must be inside runs.');
  process.exit(2);
}
const runId = path.basename(dir);
const statePath = path.join(dir, 'state.json');
const ledgerPath = path.join(dir, 'ledger.jsonl');
const actionsPath = path.join(dir, 'external-actions.jsonl');
const reportPath = path.join(dir, 'report.md');
const defaultTarget = 'sample-service/restock.js';
const now = () => new Date().toISOString();
const log = (event, data = {}) => appendLedger(ledgerPath, event, data);

function checkpoint(state, status) {
  state.status = status;
  state.updatedAt = now();
  writeCheckpoint(statePath, state);
}

function testsPass() {
  try {
    const files = fs.readdirSync('tests', { withFileTypes: true })
      .filter(entry => entry.isFile() && entry.name.endsWith('.test.js'))
      .map(entry => path.join('tests', entry.name))
      .sort();
    if (!files.length) throw new Error('No test files found.');
    execFileSync(process.execPath, ['--test', ...files], { cwd: process.cwd(), stdio: 'ignore' });
    return true;
  } catch {
    console.error('Tests failed.');
    return false;
  }
}

function ledgerSummary() {
  const { ok, entries } = verifyLedger(ledgerPath);
  return `Ledger verification: ok=${ok}, entries=${entries}`;
}

function morningReport(state) {
  const merge = readLedger(ledgerPath).findLast(({ event }) => event === 'merge_evaluated');
  const actions = fs.existsSync(actionsPath) ? readLedger(actionsPath).length : 0;
  const lines = [
    `# NightCrew morning report — ${runId}`, '',
    `Status: ${state.status}`,
  ];
  if (state.detail.reason) lines.push(`Reason: ${state.detail.reason}`);
  lines.push('', 'Completed steps:', ...state.completedSteps.map(step => `- ${step}`), '');
  if (merge) lines.push(`Merge evaluation: allowed=${merge.data.allowed} — ${merge.data.reason}`, '');
  lines.push(ledgerSummary(), '', `External actions: ${actions}`, '',
    'PR-only default; nothing merged by this runner.', '');
  fs.writeFileSync(reportPath, lines.join('\n'));
}

async function run() {
  const delay = numberOption('step-delay-ms');
  const state = readCheckpoint(statePath) ?? {
    runId, status: 'running', completedSteps: [], startedAt: now(), detail: {},
  };
  const { completedSteps } = state;
  if (state.status !== 'completed') {
    state.detail = {};
    checkpoint(state, 'running');
  }
  log('run_started_or_resumed', { completedSteps });
  if (state.status === 'completed') {
    log('run_resumed_already_complete');
    console.log('run_resumed_already_complete');
    return 0;
  }

  function stop(status, detail, event, data, code) {
    state.detail = detail;
    checkpoint(state, status);
    log(event, data);
    morningReport(state);
    return code;
  }

  // A resumed external action must use the target that passed the scope check.
  const target = completedSteps.includes('scope-check')
    ? readLedger(ledgerPath).findLast(entry => entry.event === 'scope_allowed')?.data.target
    : process.env.NIGHTCREW_TARGET_PATH ?? defaultTarget;

  const steps = {
    'scout-validate'() {
      const action = 'repair scoped finding';
      const raw = process.env.NIGHTCREW_SCOUT_OUTPUT ?? JSON.stringify({
        classification: classifyFinding(action), action,
      });
      const result = validateAgentOutput(raw);
      if (!result.valid) {
        const { reason } = result;
        return stop('parked', { reason, raw }, 'invalid_output_parked', { reason }, 3);
      }
      log('scout_validated', { classification: result.value.classification });
    },
    'scope-check'() {
      if (!isAllowedRepairPath(target)) {
        return stop('refused', { reason: 'out-of-scope path refused', target },
          'out_of_scope_refused', { target }, 4);
      }
      log('scope_allowed', { target });
    },
    async 'external-action'() {
      const key = `${runId}:open-pr`;
      const { duplicate } = recordExternalAction(actionsPath, key, { kind: 'pr-open', target });
      log(duplicate ? 'external_action_duplicate_skipped' : 'external_action_recorded', { key });
      if (!duplicate && process.env.NIGHTCREW_CRASH_AFTER_EXTERNAL === '1') {
        log('crash_simulated_after_external', { key });
        process.exit(137);
      }
      await sleep(delay);
    },
    'verify-tests'() {
      if (values['skip-tests']) {
        log('tests_skipped_flag');
      } else if (testsPass()) {
        log('tests_passed');
      } else {
        return stop('parked', { reason: 'tests failed' }, 'tests_failed_parked', {}, 5);
      }
    },
    'merge-check'() {
      log('merge_evaluated', evaluateMerge({
        mode: process.env.NIGHTCREW_MERGE_MODE || 'pr-only',
        gateStatus: process.env.NIGHTCREW_GATE_STATUS || 'OK',
        verifiedPrCount: Number(process.env.NIGHTCREW_VERIFIED_PRS || 1),
        policyViolations: Number(process.env.NIGHTCREW_POLICY_VIOLATIONS || 0),
      }));
    },
    'morning-report'() {
      morningReport(state);
      log('morning_report_written');
    },
  };

  for (const [step, execute] of Object.entries(steps)) {
    if (completedSteps.includes(step)) {
      log('step_skipped_completed', { step });
      continue;
    }
    const code = await execute();
    if (code) return code;
    completedSteps.push(step);
    checkpoint(state, 'running');
    log('step_completed', { step });
    if (step !== 'morning-report') await sleep(delay);
  }

  checkpoint(state, 'completed');
  log('run_completed');
  // Include the report step and terminal ledger entry in the final snapshot.
  morningReport(state);
  console.log('Run completed. Report written.');
  return 0;
}

async function soak() {
  const durationSeconds = values.seconds === undefined ? numberOption('minutes') * 60 : numberOption('seconds');
  const heartbeatMs = numberOption('heartbeat-seconds', 0.001) * 1000;
  const testEvery = numberOption('test-every', 1);
  const previous = readCheckpoint(statePath);
  const resuming = previous?.status === 'soaking' || previous?.status === 'interrupted';
  const start = Date.now();
  const end = start + durationSeconds * 1000;
  const state = {
    beats: resuming ? previous.beats : 0,
    startedAt: new Date(start).toISOString(),
    endsAt: new Date(end).toISOString(),
  };
  if (resuming) log('soak_resumed', { fromBeat: state.beats });
  checkpoint(state, 'soaking');

  function interrupt() {
    log('soak_interrupted', { beats: state.beats });
    checkpoint(state, 'interrupted');
    process.exit(0);
  }
  process.once('SIGTERM', interrupt);
  process.once('SIGINT', interrupt);

  while (Date.now() < end) {
    const beat = ++state.beats;
    const elapsedSeconds = Math.floor((Date.now() - start) / 1000);
    const policySelfCheck = !evaluateMerge({
      mode: 'pr-only', gateStatus: 'OK', verifiedPrCount: 5, policyViolations: 0,
    }).allowed && isAllowedRepairPath(defaultTarget) && !isAllowedRepairPath('sonar-project.properties');
    let tests = 'not-due';
    if (beat === 1 || beat % testEvery === 0) {
      if (values['skip-tests']) {
        tests = 'skipped';
      } else if (testsPass()) {
        tests = 'passed';
      } else {
        log('soak_tests_failed', { beat });
        checkpoint(state, 'parked');
        return 5;
      }
    }
    log('heartbeat', { beat, elapsedSeconds, policySelfCheck, tests });
    checkpoint(state, 'soaking');
    const remaining = end - Date.now();
    if (remaining > 0) await sleep(Math.min(heartbeatMs, remaining));
  }

  log('soak_completed', { beats: state.beats, durationSeconds });
  checkpoint(state, 'completed');
  const summary = `Soak ${runId} completed: ${state.beats} heartbeats, ${durationSeconds} seconds`;
  fs.writeFileSync(reportPath, [
    `# NightCrew soak report — ${runId}`, '', summary, '', ledgerSummary(), '',
  ].join('\n'));
  console.log('Soak completed. Report written.');
  return 0;
}

process.exitCode = await (mode === 'run' ? run() : soak());
