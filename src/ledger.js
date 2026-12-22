import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function assertInsideRunsBase(filePath) {
  const base = path.resolve(process.cwd(), 'runs');
  const resolved = path.resolve(filePath);
  if (resolved !== base && !resolved.startsWith(base + path.sep)) {
    throw new Error('Path outside runs directory refused');
  }
  return resolved;
}

function readText(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function readLines(filePath) {
  const text = readText(filePath) ?? '';
  const lines = text.split(/\r?\n/);
  const needsNewline = lines.at(-1) !== '';
  if (!needsNewline) lines.pop();
  return { lines, needsNewline };
}

function readLog(filePath) {
  const { lines, needsNewline } = readLines(filePath);
  return { entries: lines.map((line) => JSON.parse(line)), needsNewline };
}

function appendLine(filePath, entry, needsNewline) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.appendFileSync(filePath, `${needsNewline ? '\n' : ''}${JSON.stringify(entry)}\n`);
}

function hashEntry({ seq, ts, event, data, prev_hash }) {
  const payload = JSON.stringify({ seq, ts, event, data, prev_hash });
  return createHash('sha256').update(payload).digest('hex');
}

export function appendLedger(filePath, event, data) {
  const ledgerPath = assertInsideRunsBase(filePath);
  const { entries, needsNewline } = readLog(ledgerPath);
  const entry = {
    seq: entries.length + 1,
    ts: new Date().toISOString(),
    event,
    data,
    prev_hash: entries.length ? entries.at(-1).sha256 : 'GENESIS',
  };
  entry.sha256 = hashEntry(entry);
  appendLine(ledgerPath, entry, needsNewline);
  return entry;
}

export function readLedger(filePath) {
  const ledgerPath = assertInsideRunsBase(filePath);
  return readLog(ledgerPath).entries;
}

export function verifyLedger(filePath) {
  const ledgerPath = assertInsideRunsBase(filePath);
  const { lines } = readLines(ledgerPath);
  const entries = lines.length;
  let previous = 'GENESIS';
  for (const [index, line] of lines.entries()) {
    const seq = index + 1;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      return { ok: false, entries, error: `Invalid JSON at line ${seq}` };
    }
    if (entry?.seq !== seq) {
      return { ok: false, entries, error: `Invalid seq at line ${seq}` };
    }
    if (entry.prev_hash !== previous) {
      return { ok: false, entries, error: `Invalid prev_hash at line ${seq}` };
    }
    if (entry.sha256 !== hashEntry(entry)) {
      return { ok: false, entries, error: `Invalid sha256 at line ${seq}` };
    }
    previous = entry.sha256;
  }
  return { ok: true, entries };
}

export function writeCheckpoint(filePath, state) {
  const statePath = assertInsideRunsBase(filePath);
  const tmpPath = assertInsideRunsBase(`${statePath}.tmp`);
  fs.mkdirSync(path.dirname(statePath), { recursive: true });
  fs.writeFileSync(tmpPath, JSON.stringify(state));
  fs.renameSync(tmpPath, statePath);
}

export function readCheckpoint(filePath) {
  const statePath = assertInsideRunsBase(filePath);
  const text = readText(statePath);
  return text === null ? null : JSON.parse(text);
}

export function recordExternalAction(filePath, key, detail) {
  const actionsPath = assertInsideRunsBase(filePath);
  const { entries, needsNewline } = readLog(actionsPath);
  const existing = entries.find((entry) => entry.key === key);
  if (existing) return { recorded: false, duplicate: true, entry: existing };

  const entry = { key, ts: new Date().toISOString(), detail };
  appendLine(actionsPath, entry, needsNewline);
  return { recorded: true, duplicate: false, entry };
}

export function hasExternalAction(filePath, key) {
  const actionsPath = assertInsideRunsBase(filePath);
  return readLog(actionsPath).entries.some((entry) => entry.key === key);
}
