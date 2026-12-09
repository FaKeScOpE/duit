import { test } from 'node:test';
import assert from 'node:assert/strict';
import { emptyState } from '../js/defaults.js';
import { saveTransaction } from '../js/actions.js';
import { makeBackup, parseBackup, parseBackupFile, toCSV } from '../js/backup.js';
import { buildSample } from '../js/sample.js';

const sample = () => saveTransaction(emptyState(), { type: 'expense', amount: 1250, accountId: 'acc-cash', categoryId: 'c-food', date: '2026-12-09', note: '=cmd, "nasi"' }).state;

test('a backup round-trips to the same state', () => {
  const s = sample();
  const back = parseBackup(makeBackup(s, '2026-12-09T10:00:00Z'));
  assert.equal(back.error, undefined);
  assert.deepEqual(back.state, s);
});

test('broken or foreign files are refused with a plain message', () => {
  assert.match(parseBackup('not json').error, /not a backup/);
  assert.match(parseBackup('{"hello":1}').error, /not a backup/);
  const s = sample();
  const bad = { ...s, transactions: [{ ...s.transactions[0], amount: -5 }] };
  assert.match(parseBackup(JSON.stringify(bad)).error, /bad amount/);
  const orphan = { ...s, transactions: [{ ...s.transactions[0], accountId: 'gone' }] };
  assert.match(parseBackup(JSON.stringify(orphan)).error, /missing account/);
});

test('missing lists and settings are filled in from defaults', () => {
  const s = sample();
  const partial = { accounts: s.accounts, transactions: s.transactions };
  const back = parseBackup(JSON.stringify(partial));
  assert.deepEqual(back.state.goals, []);
  assert.equal(back.state.settings.periodStartDay, 1);
  assert.ok(back.state.categories.length > 0);
});

test('sample data builds for any day of the month and survives a backup', () => {
  for (const day of ['2026-12-01', '2026-12-09', '2026-12-31', '2027-02-28']) {
    const s = buildSample(day);
    assert.ok(s.transactions.length > 30);
    assert.equal(parseBackup(makeBackup(s, 'x')).error, undefined);
  }
});

test('backups never carry the PIN, so a reset-and-restore cannot lock you out again', () => {
  const s = { ...sample(), settings: { ...sample().settings, pinHash: 'abc', pinSalt: 'def' } };
  const file = makeBackup(s, 'x');
  assert.equal(file.includes('abc'), false);
  const oldFile = JSON.stringify(s); // a raw state that still has a PIN
  assert.equal(parseBackupFile(oldFile).state.settings.pinHash, '');
});

test('CSV quotes commas and quotes and defuses formulas', () => {
  const csv = toCSV(sample());
  const line = csv.split('\r\n')[1];
  assert.equal(line, `2026-12-09,Money out,12.50,0.00,Cash,,Food & drinks,,,"'=cmd, ""nasi"""`);
});
