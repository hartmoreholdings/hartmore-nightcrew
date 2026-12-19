import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  appendLedger, readLedger, verifyLedger, writeCheckpoint, readCheckpoint,
  recordExternalAction, hasExternalAction,
} from '../src/ledger.js';

function tempPath(t, name) {
  const runs = path.join(process.cwd(), 'runs');
  fs.mkdirSync(runs, { recursive: true });
  const dir = fs.mkdtempSync(path.join(runs, 'test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, 'nested', name);
}

test('appendLedger refuses traversal outside runs', () => {
  assert.throws(() => appendLedger('runs/../outside/ledger.jsonl', 'step', {}), /outside runs/);
});

test('writeCheckpoint refuses a sibling directory with the runs prefix', () => {
  const file = path.resolve('runs-other', 'state.json');
  assert.throws(() => writeCheckpoint(file, {}), /outside runs/);
});

test('ledger chains three entries with sequential numbers and SHA-256 hashes', (t) => {
  const file = tempPath(t, 'ledger.jsonl');
  assert.deepEqual(readLedger(file), []);
  assert.deepEqual(verifyLedger(file), { ok: true, entries: 0 });
  const entries = [1, 2, 3].map((seq) => appendLedger(file, 'step', { seq }));
  assert.deepEqual(readLedger(file), entries);
  let prev_hash = 'GENESIS';
  for (const [index, entry] of entries.entries()) {
    const seq = index + 1;
    const ts = new Date(entry.ts).toISOString();
    const payload = { seq, ts, event: 'step', data: { seq }, prev_hash };
    const sha256 = createHash('sha256').update(JSON.stringify(payload)).digest('hex');
    assert.deepEqual(entry, { ...payload, sha256 });
    prev_hash = sha256;
  }
  assert.deepEqual(verifyLedger(file), { ok: true, entries: 3 });
});

test('verifyLedger detects tampering in a copy without changing the original', (t) => {
  const file = tempPath(t, 'ledger.jsonl');
  appendLedger(file, 'start', {});
  appendLedger(file, 'finish', { status: 'OK' });
  const copy = `${file}.copy`;
  const text = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(copy, text.replace('OK', 'ERROR'));
  const result = verifyLedger(copy);
  assert.equal(result.ok, false);
  assert.equal(result.entries, 2);
  assert.match(result.error, /sha256/);
  assert.deepEqual(verifyLedger(file), { ok: true, entries: 2 });
});

test('verifyLedger rejects sequence gaps, broken links and malformed JSON', (t) => {
  const file = tempPath(t, 'ledger.jsonl');
  const first = appendLedger(file, 'start', {});
  const second = appendLedger(file, 'end', {});
  for (const [line, reason] of [
    [JSON.stringify({ ...second, seq: 3 }), /seq/],
    [JSON.stringify({ ...second, prev_hash: 'GENESIS' }), /prev_hash/],
    ['{"seq":', /JSON/],
  ]) {
    fs.writeFileSync(file, `${JSON.stringify(first)}\n${line}\n`);
    const result = verifyLedger(file);
    assert.equal(result.ok, false);
    assert.match(result.error, reason);
  }
});

test('checkpoint round-trips and overwrites state without leaving a temporary file', (t) => {
  const file = tempPath(t, 'state.json');
  assert.equal(readCheckpoint(file), null);
  for (const state of [{ step: 1, pending: ['repair'] }, { step: 2, pending: [] }]) {
    writeCheckpoint(file, state);
    assert.deepEqual(readCheckpoint(file), state);
    assert.equal(fs.existsSync(`${file}.tmp`), false);
  }
});

test('external actions preserve the first entry and do not append duplicates', (t) => {
  const file = tempPath(t, 'actions.jsonl');
  assert.equal(hasExternalAction(file, 'pr:1'), false);
  const first = recordExternalAction(file, 'pr:1', { id: 42 });
  assert.equal(first.recorded, true);
  assert.equal(first.duplicate, false);
  assert.equal(first.entry.key, 'pr:1');
  assert.deepEqual(first.entry.detail, { id: 42 });
  assert.equal(new Date(first.entry.ts).toISOString(), first.entry.ts);
  assert.deepEqual(recordExternalAction(file, 'pr:1', { id: 99 }), {
    recorded: false, duplicate: true, entry: first.entry,
  });
  assert.equal(fs.readFileSync(file, 'utf8'), `${JSON.stringify(first.entry)}\n`);
  assert.equal(hasExternalAction(file, 'pr:1'), true);
  assert.equal(hasExternalAction(file, 'pr:2'), false);
  assert.equal(recordExternalAction(file, 'pr:2', { id: 43 }).recorded, true);
  assert.equal(hasExternalAction(file, 'pr:2'), true);
});
