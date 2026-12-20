import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { findingKey, parseOmegaClassification, planCycleTimes, verifyDiffPolicy } from '../src/autonomous.js';

const runner = path.resolve(import.meta.dirname, '../src/autonomous.js');
const issue = { rule: 'js:S1', component: 'project:src/task.js', line: 5, message: 'Remove unused variable' };
const marker = ['NO', 'SONAR'].join('');

test('finding key normalizes Sonar components and ignores message changes', () => {
  const key = findingKey(issue);
  assert.equal(key, findingKey({ ...issue, file: 'src/task.js', message: 'Updated' }));
  for (const change of [{ rule: 'js:S2' }, { file: 'src/other.js' }, { line: 6 }]) {
    assert.notEqual(key, findingKey({ ...issue, ...change }));
  }
});

test('Omega needs an unambiguous JSON classification', () => {
  for (const classification of ['SAFE', 'PARK', 'REJECT']) {
    const raw = JSON.stringify({ classification });
    assert.equal(parseOmegaClassification(raw), classification);
    assert.equal(parseOmegaClassification(`result:\n\`\`\`json\n${raw}\n\`\`\``), classification);
  }
  for (const invalid of [null, 'SAFE', '{', '[{"classification":"SAFE"}]', '{"classification":"safe"}', '{"other":"SAFE"}',
    '{"classification":"PARK"}\n{"classification":"SAFE"}']) {
    assert.equal(parseOmegaClassification(invalid), null);
  }
});

test('schedule uses offsets in minutes, starting now and excluding the deadline', () => {
  assert.deepEqual(planCycleTimes(60, 15), [0, 15, 30, 45]);
  assert.deepEqual(planCycleTimes(2.1, 1), [0, 1, 2]);
  assert.deepEqual(planCycleTimes(1, 5), [0]);
  for (const n of [0, -1, Infinity, NaN]) {
    assert.throws(() => planCycleTimes(1, n));
    assert.throws(() => planCycleTimes(n, 1));
  }
});

test('diff policy rejects empty, out-of-scope, config and suppression changes', () => {
  assert.equal(verifyDiffPolicy(['src/task.js', 'tests/task.js'], '+return 42;').ok, true);
  for (const files of [[], ['src/task.js', 'README.md'], ['src/../file'], ['src/sonar.json']]) {
    assert.equal(verifyDiffPolicy(files, '').ok, false);
  }
  for (const token of [marker, marker.toLowerCase(), 'SoNaR-DiSaBlE']) {
    assert.equal(verifyDiffPolicy(['src/task.js'], `+// ${token}`).ok, false);
  }
});

// A disposable checkout and a tiny npm test script keep repairs off the real branch
// and prevent the runner's verification step from recursively running this suite.
function fixture(t) {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'nightcrew-'));
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(NIGHTCREW_|GIT_)/.test(k)));
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: os.devNull, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.invalid', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.invalid',
    NIGHTCREW_OMEGA_CMD: path.join(cwd, 'omega'), NIGHTCREW_TIRION_CMD: path.join(cwd, 'tirion'),
    NIGHTCREW_SKIP_PUSH: '1', NIGHTCREW_HEARTBEAT_SECONDS: '0.05',
  });
  function invoke(cmd, args, overrides = {}, status = 0) {
    const result = spawnSync(cmd, args, { cwd, env: { ...env, ...overrides }, encoding: 'utf8', timeout: 15000 });
    assert.ifError(result.error);
    assert.equal(result.status, status, result.stderr || result.stdout);
    return result.stdout.trim();
  }
  const git = (...args) => invoke('git', args);
  const write = (file, data) => fs.writeFileSync(path.join(cwd, file), data, { mode: 0o755 });
  const read = file => fs.readFileSync(path.join(cwd, file), 'utf8');
  fs.mkdirSync(path.join(cwd, 'src'));
  write('src/task.js', 'const task = 1;\n');
  write('package.json', JSON.stringify({ scripts: { test: 'node --check src/task.js' } }));
  git('init', '-b', 'nightcrew/test');
  git('add', 'src/task.js', 'package.json');
  git('commit', '-m', 'fixture');
  write('omega', `#!/usr/bin/env node
    const args = process.argv.slice(2);
    const prompt = args[2];
    if (!args.includes('ollama:qwen3:8b') || !args.includes('deny') || !args.includes('--workspace')) process.exit(2);
    if (prompt.includes('offline')) process.exit(1);
    const classification = prompt.includes('uncertain') && prompt.startsWith('Repair & Review') ? 'PARK' : 'SAFE';
    console.log(JSON.stringify({ classification }));
  `);
  write('tirion', `#!/usr/bin/env node
    const fs = require('node:fs');
    if (process.argv[2] !== '--prompt' || !process.argv[3].includes('src/task.js')) process.exit(2);
    if (process.argv[3].includes('line 7:')) process.exit(1);
    fs.appendFileSync('src/task.js', process.env.PATCH || 'console.log(task);\\n');
    if (process.env.EXTRA) fs.writeFileSync('extra.txt', 'not allowed');
  `);
  return {
    git, read, write,
    run(issues, overrides = {}, args = ['--once'], status = 0) {
      const url = `data:application/json,${encodeURIComponent(JSON.stringify({ issues }))}`;
      return invoke(process.execPath, [runner, '--run-dir', 'runs/test', '--branch', 'nightcrew/test',
        '--minutes', '1', '--cycle-minutes', '1', ...args], { NIGHTCREW_SONAR_URL: url, ...overrides }, status);
    },
    state: () => JSON.parse(read('runs/test/state.json')),
    events: name => read('runs/test/ledger.jsonl').trim().split('\n').map(line => JSON.parse(line))
      .filter(entry => entry.event === name).map(entry => entry.data),
  };
}

test('both agents approve once, a verified repair commits locally, and restart skips it', t => {
  const d = fixture(t);
  d.run([issue, issue]);
  d.run([issue]);
  assert.deepEqual(d.state().completedCycles, [1]);
  assert.deepEqual(d.state().completedFindings, [findingKey(issue)]);
  const decisions = d.events('omega_result');
  assert.deepEqual(decisions.map(d => d.role), ['Scout', 'Repair & Review']);
  const hash = createHash('sha256').update('{"classification":"SAFE"}\n').digest('hex');
  assert.ok(decisions.every(d => d.sha256 === hash && d.classification === 'SAFE'));
  assert.equal(d.git('log', '-1', '--format=%s'), 'NightCrew autonomous repair: js:S1 src/task.js');
  assert.ok(d.events('heartbeat').length > 1);
  assert.ok(d.events('heartbeat').every(beat => beat.policySelfCheck));
  assert.equal(d.events('finding_completed')[0].pushed, false);
});

test('local policy stops unsafe proposals and caps a cycle at three unique findings', t => {
  const d = fixture(t);
  const unsafe = ['Add a suppression', 'Rotate a password', 'Change sonar config'].map((message, line) =>
    ({ ...issue, message, line }));
  d.run([unsafe[0], ...unsafe, issue]);
  assert.deepEqual(Object.values(d.state().parkedFindings).map(p => p.classification), ['REJECT', 'PARK', 'REJECT']);
  assert.equal(d.events('omega_result').length, 0);
  assert.equal(d.git('log', '-1', '--format=%s'), 'fixture');
});

test('only failed Omega calls retry once on the next cycle; explicit parks stay parked', t => {
  const d = fixture(t);
  const offline = { ...issue, message: 'offline' };
  const uncertain = { ...issue, line: 6, message: 'uncertain' };
  d.run([offline, offline, uncertain], {}, ['--minutes', '0.03', '--cycle-minutes', '0.01']);
  assert.deepEqual(d.state().completedCycles, [1, 2, 3]);
  assert.deepEqual(d.events('finding_parked').map(p => [p.id, p.reason]), [
    [1, 'Omega failed'], [1, 'Omega parked'], [2, 'Omega failed'],
  ]);
  assert.equal(d.state().parkedFindings[findingKey(offline)].retryCycle, undefined);
  assert.equal(d.events('finding_completed').length, 0);
});

test('a bad Sonar response parks the slot; resume fetches again with heartbeats', t => {
  const d = fixture(t);
  const schedule = ['--minutes', '0.02', '--cycle-minutes', '0.01'];
  d.run(null, {}, [...schedule, '--once']);
  assert.equal(d.events('cycle_parked').length, 1);
  d.run([], {}, schedule);
  assert.deepEqual(d.events('cycle_started').map(c => c.id), [1, 2]);
  assert.equal(d.state().parkedCycles.length, 1);
  assert.ok(d.events('heartbeat').length > 2);
});

for (const [reason, overrides] of [
  ['Suppression in diff', { PATCH: `// ${marker}\n` }],
  ['Change outside the single-file repair', { EXTRA: '1' }],
  ['npm test failed', { PATCH: 'const = ;' }],
]) {
  test(`rollback on ${reason}`, t => {
    const d = fixture(t);
    d.run([issue], overrides);
    assert.equal(d.state().parkedFindings[findingKey(issue)].reason, reason);
    assert.equal(d.read('src/task.js'), 'const task = 1;\n');
    assert.equal(d.git('status', '--porcelain', '--', 'extra.txt', 'src'), '');
  });
}

test('skip-commit keeps verified changes staged and does not push', t => {
  const d = fixture(t);
  d.run([issue, { ...issue, line: 7 }], { NIGHTCREW_SKIP_COMMIT: '1', NIGHTCREW_SKIP_PUSH: '0' });
  assert.equal(d.events('finding_parked')[0].reason, 'Tirion failed');
  assert.equal(d.read('src/task.js'), 'const task = 1;\nconsole.log(task);\n');
  assert.equal(d.git('diff', '--cached', '--name-only'), 'src/task.js');
  assert.equal(d.git('log', '-1', '--format=%s'), 'fixture');
  assert.equal(d.events('finding_completed')[0].pushed, false);
});

test('a mismatched checkout never reaches the patcher', t => {
  const d = fixture(t);
  d.git('branch', '-m', 'unrelated');
  d.run([issue]);
  assert.match(d.events('finding_parked')[0].reason, /requested repair branch/);
  assert.equal(d.read('src/task.js'), 'const task = 1;\n');
});

test('refuses main, dirty tracked files and damaged ledgers', t => {
  const d = fixture(t);
  d.run([issue], {}, ['--branch', 'main'], 1);
  d.write('src/task.js', 'local changes');
  d.run([issue, { ...issue, line: 7 }]);
  assert.equal(d.events('finding_parked')[0].reason, 'Working tree not clean');
  assert.equal(d.read('src/task.js'), 'local changes');
  d.write('runs/test/ledger.jsonl', '{}\n');
  d.run([], {}, ['--once'], 1);
  assert.equal(d.read('runs/test/ledger.jsonl'), '{}\n');
});
