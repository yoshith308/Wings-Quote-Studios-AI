import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addDaysToIso,
  buildMondayFirstMonthGrid,
  formatFriendlyDate,
  getDateRangeRole,
  parseIsoDate,
} from './calendarUtils';

test('buildMondayFirstMonthGrid builds exact February 2027 28-day Monday-first grid', () => {
  // Feb 1, 2027 is a Monday — matches the reference Liquid Glass screenshot exactly (4 rows of 7)
  const cells = buildMondayFirstMonthGrid(2027, 1, '2027-02-09');
  assert.equal(cells.length, 28);
  assert.equal(cells[0].isoDate, '2027-02-01');
  assert.equal(cells[0].inCurrentMonth, true);
  assert.equal(cells[8].isoDate, '2027-02-09');
  assert.equal(cells[8].isToday, true);
  assert.equal(cells[27].isoDate, '2027-02-28');
});

test('getDateRangeRole correctly assigns start, between, and end pills', () => {
  assert.equal(getDateRangeRole('2027-02-09', '2027-02-09', '2027-02-11'), 'start');
  assert.equal(getDateRangeRole('2027-02-10', '2027-02-09', '2027-02-11'), 'between');
  assert.equal(getDateRangeRole('2027-02-11', '2027-02-09', '2027-02-11'), 'end');
  assert.equal(getDateRangeRole('2027-02-12', '2027-02-09', '2027-02-11'), 'none');
  assert.equal(getDateRangeRole('2027-02-09', '2027-02-09', null), 'single');
});

test('addDaysToIso and formatFriendlyDate handle month rollovers cleanly', () => {
  assert.equal(addDaysToIso('2027-02-26', 5), '2027-03-03');
  assert.deepEqual(parseIsoDate('2027-02-09'), { year: 2027, monthIndex: 1, day: 9 });
  assert.equal(formatFriendlyDate('2027-02-09'), '9 Feb 2027');
});
