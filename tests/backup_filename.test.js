'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { leagueBackupFilename } = require('../src/lib/export.ts');

test('backup filenames use a sortable device-local date and a safe league name', () => {
  const date = new Date(2026, 0, 2, 0, 3).toISOString();
  assert.equal(leagueBackupFilename(' Waves / M-D: Season 1 ', date), 'Waves-M-D-Season-1-Backup-2026-01-02.json');
  assert.equal(leagueBackupFilename('Ligue Cafe\u0301', date), 'Ligue-Caf\u00e9-Backup-2026-01-02.json');
  assert.equal(leagueBackupFilename('***', date), 'Draft-League-Backup-2026-01-02.json');
});

test('a backup exported after local midnight uses the new date even before UTC midnight', (t) => {
  const previous = process.env.TZ;
  process.env.TZ = 'Asia/Shanghai';
  t.after(() => {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  });
  assert.equal(leagueBackupFilename('Waves', '2026-12-11T16:05:00.000Z'), 'Waves-Backup-2026-12-12.json');
});
