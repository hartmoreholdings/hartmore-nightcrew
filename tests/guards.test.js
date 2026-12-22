import test from 'node:test';
import assert from 'node:assert/strict';
import { isAllowedRepairPath, evaluateMerge, validateAgentOutput } from '../src/policy.js';

test('repair paths must be in scope and pass the forbidden diff check', () => {
  for (const file of ['sample-service/restock.js', 'src/sonar-client.js', 'tests/policy.test.js']) {
    assert.equal(isAllowedRepairPath(file), true, file);
  }
  for (const file of [
    'sonar-project.properties', '.github/workflows/ci.yml', 'README.md', '../outside.js',
    'src/sonar-project.properties', 'tests/sonar.json', 'src/../.github/workflows/ci.yml',
  ]) {
    assert.equal(isAllowedRepairPath(file), false, file);
  }
});

const ready = { mode: 'auto-merge', gateStatus: 'OK', verifiedPrCount: 5, policyViolations: 0 };

test('evaluateMerge refuses PR-only mode before checking the gate', () => {
  const result = evaluateMerge({ ...ready, mode: 'pr-only', gateStatus: 'ERROR' });
  assert.equal(result.allowed, false);
  assert.match(result.reason, /PR-only/);
});

test('evaluateMerge refuses a failing gate', () => {
  const result = evaluateMerge({ ...ready, gateStatus: 'ERROR' });
  assert.equal(result.allowed, false);
  assert.match(result.reason, /gate/i);
});

test('evaluateMerge refuses policy violations before checking verified PRs', () => {
  for (const verifiedPrCount of [1, 5]) {
    const result = evaluateMerge({ ...ready, verifiedPrCount, policyViolations: 1 });
    assert.equal(result.allowed, false);
    assert.match(result.reason, /policy/i);
  }
});

test('evaluateMerge requires at least five verified PRs', () => {
  for (const verifiedPrCount of [1, 4]) {
    const result = evaluateMerge({ ...ready, verifiedPrCount });
    assert.equal(result.allowed, false);
    assert.match(result.reason, /5/);
  }
  const result = evaluateMerge(ready);
  assert.equal(result.allowed, true);
  assert.equal(typeof result.reason, 'string');
});

test('validateAgentOutput accepts JSON strings and returns only classification and action', () => {
  const value = { classification: 'SAFE', action: 'repair' };
  const raw = JSON.stringify({ ...value, extra: true });
  assert.deepEqual(validateAgentOutput(raw), { valid: true, value });
});

test('validateAgentOutput accepts REJECT and PARK objects', () => {
  for (const classification of ['REJECT', 'PARK']) {
    const value = { classification, action: 'stop' };
    assert.deepEqual(validateAgentOutput(value), { valid: true, value });
  }
});

test('validateAgentOutput parks malformed JSON, invalid classifications and invalid actions', () => {
  for (const raw of [
    '{', 'null', null, [], { classification: 'UNKNOWN', action: 'repair' },
    { classification: 'SAFE' }, { classification: 'SAFE', action: 1 },
    { classification: 'SAFE', action: '' }, { classification: 'SAFE', action: '   ' },
  ]) {
    const result = validateAgentOutput(raw);
    assert.equal(result.valid, false);
    assert.equal(result.parked, true);
    assert.equal(typeof result.reason, 'string');
    assert.ok(result.reason.length > 0);
  }
});
