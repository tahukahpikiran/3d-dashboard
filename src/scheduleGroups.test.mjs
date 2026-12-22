import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultOpenGroupIndex, nextScheduleIndex } from './scheduleGroups.js';

const schedule = [
  { label: 'YouTube utama', time: '12.30' },
  { label: 'TikTok utama', time: '14.00' },
  { label: 'Facebook utama', time: '15.00' },
  { label: 'YouTube Part 2', time: '18.30' },
  { label: 'TikTok Part 2', time: '19.30' },
  { label: 'Facebook Part 2', time: '20.30' },
];
const groups = [schedule.slice(0, 3), schedule.slice(3)];
const at = (hour, minute = 0) => hour * 60 + minute;

test('pagi hari sebelum slot pertama: grup video utama expand', () => {
  assert.equal(defaultOpenGroupIndex(groups, at(9)), 0);
  assert.deepEqual(nextScheduleIndex(schedule, at(9)), { index: 0, tomorrow: false });
});

test('video utama sudah lewat, Part 2 berikutnya: grup Part 2 expand', () => {
  assert.equal(defaultOpenGroupIndex(groups, at(16, 52)), 1);
  assert.deepEqual(nextScheduleIndex(schedule, at(16, 52)), { index: 3, tomorrow: false });
});

test('di tengah Part 2 grup Part 2 tetap expand', () => {
  assert.equal(defaultOpenGroupIndex(groups, at(19)), 1);
  assert.deepEqual(nextScheduleIndex(schedule, at(19)), { index: 4, tomorrow: false });
});

test('semua slot hari ini lewat: grup slot pertama besok expand', () => {
  assert.equal(defaultOpenGroupIndex(groups, at(21)), 0);
  assert.deepEqual(nextScheduleIndex(schedule, at(21)), { index: 0, tomorrow: true });
});

test('tepat pada jam slot dianggap sudah lewat', () => {
  assert.equal(defaultOpenGroupIndex(groups, at(15)), 1);
  assert.deepEqual(nextScheduleIndex(schedule, at(15)), { index: 3, tomorrow: false });
});
