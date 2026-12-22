import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { readCheckpoint, readLedger, verifyLedger, writeCheckpoint } from '../src/ledger.js';

const root = path.resolve(import.meta.dirname, '..');
const baseEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('NIGHTCREW_')));

function drill(t) {
  const runs = path.join(root, 'runs');
  fs.mkdirSync(runs, { recursive: true });
  const dir = fs.mkdtempSync(path.join(runs, 'test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const ledger = path.join(dir, 'ledger.jsonl');
  const checkpoint = path.join(dir, 'state.json');
  return {
    dir, ledger, checkpoint,
    state: () => readCheckpoint(checkpoint),
    actions: () => readLedger(path.join(dir, 'external-actions.jsonl')),
    events: name => readLedger(ledger).filter(entry => entry.event === name),
    report: () => fs.readFileSync(path.join(dir, 'report.md'), 'utf8'),
    run(expectedStatus = 0, overrides = {}, args = ['run']) {
      const result = spawnSync(process.execPath, [
        'src/nightcrew.js', ...args, '--run-dir', dir, '--skip-tests',
      ], { cwd: root, env: { ...baseEnv, ...overrides }, encoding: 'utf8', timeout: 15000 });
      assert.ifError(result.error);
      assert.equal(result.status, expectedStatus, result.stderr || result.stdout);
      return result.stdout;
    },
  };
}

for (const dir of ['../outside', '/tmp/evil']) {
  test(`refuses --run-dir ${dir} without echoing it`, () => {
    const result = spawnSync(process.execPath, [
      'src/nightcrew.js', 'run', '--run-dir', dir, '--skip-tests',
    ], { cwd: root, env: baseEnv, encoding: 'utf8', timeout: 15000 });
    assert.ifError(result.error);
    assert.equal(result.status, 2);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr.trim(), 'Run directory refused: must be inside runs.');
  });
}

test('run checkpoints every step, records one PR action and reports the verified ledger', (t) => {
  const d = drill(t);
  assert.equal(d.run().trim(), 'Run completed. Report written.');
  const state = d.state();
  assert.equal(state.status, 'completed');
  assert.equal(state.runId, path.basename(d.dir));
  assert.deepEqual(state.completedSteps, [
    'scout-validate', 'scope-check', 'external-action', 'verify-tests', 'merge-check', 'morning-report',
  ]);
  assert.deepEqual(d.events('step_completed').map(entry => entry.data.step), state.completedSteps);
  assert.equal(d.actions().length, 1);
  assert.equal(d.actions()[0].key, `${state.runId}:open-pr`);
  assert.deepEqual(d.actions()[0].detail, { kind: 'pr-open', target: 'sample-service/restock.js' });
  const { ok, entries } = verifyLedger(d.ledger);
  assert.equal(ok, true);
  assert.match(d.report(), /PR-only default; nothing merged by this runner\./);
  assert.match(d.report(), /Status: completed/);
  assert.ok(d.report().includes(`ok=true, entries=${entries}`));
});

test('run verifies only the explicit .test.js files in tests', (t) => {
  const { dir } = drill(t);
  const tests = path.join(dir, 'tests');
  fs.mkdirSync(tests);
  for (const name of ['second', 'first']) {
    fs.writeFileSync(path.join(tests, `${name}.test.js`),
      `import fs from 'node:fs'; fs.writeFileSync('${name}.ran', '');`);
  }
  fs.writeFileSync(path.join(tests, 'test-ignored.js'), 'throw new Error("unexpected test");');

  // Run the fixture suite, not the parent test runner's suite.
  const env = { ...baseEnv };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(process.execPath, [path.join(root, 'src/nightcrew.js'), 'run'], {
    cwd: dir, env, encoding: 'utf8', timeout: 15000,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.ok(fs.existsSync(path.join(dir, 'first.ran')));
  assert.ok(fs.existsSync(path.join(dir, 'second.ran')));
});

test('rerunning a completed run skips all work', (t) => {
  const d = drill(t);
  d.run();
  assert.equal(d.run().trim(), 'run_resumed_already_complete');
  assert.equal(d.actions().length, 1);
  assert.equal(d.events('step_completed').length, 6);
  assert.equal(d.events('run_resumed_already_complete').length, 1);
});

test('resume reconciles a PR recorded just before a crash without repeating it', (t) => {
  const d = drill(t);
  d.run(137, { NIGHTCREW_CRASH_AFTER_EXTERNAL: '1' });
  const actions = d.actions();
  assert.equal(actions.length, 1);
  assert.deepEqual(d.state().completedSteps, ['scout-validate', 'scope-check']);
  assert.equal(d.events('crash_simulated_after_external').length, 1);
  d.run();
  assert.equal(d.state().status, 'completed');
  assert.deepEqual(d.actions(), actions);
  assert.equal(d.events('step_skipped_completed').length, 2);
  assert.equal(d.events('external_action_duplicate_skipped')[0].data.key, actions[0].key);
  assert.equal(verifyLedger(d.ledger).ok, true);
});

test('invalid scout output parks the run and preserves the raw input', (t) => {
  const d = drill(t);
  d.run(3, { NIGHTCREW_SCOUT_OUTPUT: 'not json' });
  assert.equal(d.state().status, 'parked');
  assert.deepEqual(d.state().detail, { reason: 'Invalid JSON', raw: 'not json' });
  assert.equal(d.events('invalid_output_parked').length, 1);
  assert.match(d.report(), /Invalid JSON/);
});

test('an out-of-scope target is refused before any external action', (t) => {
  const d = drill(t);
  d.run(4, { NIGHTCREW_TARGET_PATH: 'sonar-project.properties' });
  assert.equal(d.state().status, 'refused');
  assert.equal(d.events('out_of_scope_refused').length, 1);
  assert.equal(d.actions().length, 0);
  assert.match(d.report(), /out-of-scope path refused/);
});

test('a failing gate refuses auto-merge but still completes the run', (t) => {
  const d = drill(t);
  d.run(0, { NIGHTCREW_MERGE_MODE: 'auto-merge', NIGHTCREW_GATE_STATUS: 'ERROR' });
  assert.equal(d.state().status, 'completed');
  assert.equal(d.events('merge_evaluated')[0].data.allowed, false);
  assert.match(d.report(), /Unsafe merge refused/);
});

test('even an allowed merge is only evaluated', (t) => {
  const d = drill(t);
  d.run(0, { NIGHTCREW_MERGE_MODE: 'auto-merge', NIGHTCREW_VERIFIED_PRS: '5' });
  assert.equal(d.events('merge_evaluated')[0].data.allowed, true);
  assert.deepEqual(d.actions().map(action => action.detail.kind), ['pr-open']);
  assert.match(d.report(), /nothing merged by this runner/);
});

test('short soak records policy heartbeats and verifies the completed ledger', (t) => {
  const d = drill(t);
  const output = d.run(0, {}, ['soak', '--seconds', '3', '--heartbeat-seconds', '1']);
  assert.equal(output.trim(), 'Soak completed. Report written.');
  const beats = d.events('heartbeat');
  assert.ok(beats.length >= 2);
  assert.ok(beats.every(entry => entry.data.policySelfCheck));
  assert.equal(beats[0].data.tests, 'skipped');
  assert.equal(beats[1].data.tests, 'not-due');
  assert.equal(d.state().status, 'completed');
  assert.deepEqual(d.events('soak_completed')[0].data, { beats: beats.length, durationSeconds: 3 });
  assert.equal(verifyLedger(d.ledger).ok, true);
  assert.match(d.report(), /ok=true/);
});

test('an interrupted soak continues the beat count and test schedule', (t) => {
  const d = drill(t);
  writeCheckpoint(d.checkpoint, { status: 'interrupted', beats: 3 });
  d.run(0, {}, ['soak', '--seconds', '0.1', '--test-every', '2']);
  assert.equal(d.events('soak_resumed')[0].data.fromBeat, 3);
  assert.equal(d.events('heartbeat')[0].data.beat, 4);
  assert.equal(d.events('heartbeat')[0].data.tests, 'skipped');
  assert.equal(d.state().beats, 4);
});
