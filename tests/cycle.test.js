import test from 'node:test';
import assert from 'node:assert';
import { classifyProposal, summarizeCycle } from '../src/cycle.js';

test('classifyProposal rejects an inline suppression', () => {
  const marker = ['NO', 'SONAR'].join('');
  assert.strictEqual(classifyProposal(`Add // ${marker} to suppress the warning`), 'REJECT');
});

test('classifyProposal rejects config changes even when a secret is mentioned', () => {
  assert.strictEqual(classifyProposal('Edit sonar-project.properties'), 'REJECT');
  assert.strictEqual(classifyProposal('Update a secret in .github/workflows/ci.yml'), 'REJECT');
});

test('classifyProposal parks secrets and passwords', () => {
  assert.strictEqual(classifyProposal({ text: 'Rotate the API secret' }), 'PARK');
  assert.strictEqual(classifyProposal('Remove a hardcoded password'), 'PARK');
});

test('classifyProposal marks a numeric comparator as safe', () => {
  assert.strictEqual(classifyProposal('Sort with the numeric comparator (a, b) => a - b'), 'SAFE');
});

test('summarizeCycle counts findings by classification', () => {
  const findings = [
    { classification: 'SAFE' },
    { classification: 'PARK' },
    { classification: 'REJECT' },
    { classification: 'SAFE' },
  ];
  assert.deepStrictEqual(summarizeCycle(findings), { total: 4, safe: 2, parked: 1, rejected: 1 });
  assert.deepStrictEqual(summarizeCycle([]), { total: 0, safe: 0, parked: 0, rejected: 0 });
});
