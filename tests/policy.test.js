import test from 'node:test';
import assert from 'node:assert';
import { classifyFinding, isForbiddenDiff } from '../src/policy.js';

// classifyFinding tests
test('classifyFinding: quality gate → REJECT', () => {
  assert.strictEqual(classifyFinding('quality gate'), 'REJECT');
});

test('classifyFinding: suppression → REJECT', () => {
  assert.strictEqual(classifyFinding({ rule: 'suppression' }), 'REJECT');
});

test('classifyFinding: SUPPRESSION → REJECT', () => {
  assert.strictEqual(classifyFinding({ rule: 'SUPPRESSION' }), 'REJECT');
});

test('classifyFinding: hardcoded password → PARK', () => {
  assert.strictEqual(classifyFinding({ title: 'hardcoded password' }), 'PARK');
});

test('classifyFinding: security hotspot → PARK', () => {
  assert.strictEqual(classifyFinding({ message: 'security hotspot' }), 'PARK');
});

test('classifyFinding: unused variable → SAFE', () => {
  assert.strictEqual(classifyFinding({ rule: 'unused variable' }), 'SAFE');
});

// isForbiddenDiff tests
test('isForbiddenDiff: sonar-project.properties → true', () => {
  assert.strictEqual(isForbiddenDiff(['sonar-project.properties']), true);
});

test('isForbiddenDiff: .github/workflows/ci.yml → true', () => {
  assert.strictEqual(isForbiddenDiff(['.github/workflows/ci.yml']), true);
});

test('isForbidden, service/inventory.js → false', () => {
  assert.strictEqual(isForbiddenDiff(['sample-service/inventory.js']), false);
});

test('isForbiddenDiff: src/sonar-client.js → false', () => {
  assert.strictEqual(isForbiddenDiff(['src/sonar-client.js']), false);
});

// Run tests
;