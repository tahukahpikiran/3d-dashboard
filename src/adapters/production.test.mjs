// Test rumus kuota Flow frontend, harus sama persis dengan backend.
// Jalankan: node --test src/adapters/production.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { flowAccountsUsage, flowCreditOrderedToday } from './production.js';

const scene = (id, requestedAt, startedAt, finishedAt, status = 'selesai') => ({
  id,
  cloudRequest: {
    status, requestedAt, requestedBy: 'dashboard', creditEstimate: 10,
    accountId: 'channel', creditSource: 'harian', startedAt, finishedAt,
  },
  decisions: [{
    decision: 'cloud_request', at: requestedAt, creditEstimate: 10,
    accountId: 'channel', creditSource: 'harian',
  }],
});

test('perintah kemarin yang dieksekusi hari ini tetap terhitung hari ini setelah selesai', () => {
  // Kasus nyata 22 Des 2026: adegan 4 diminta 21 Des, digenerate 22 Des;
  // adegan 5-8 diminta dan digenerate 22 Des. Total 50, sisa channel 0.
  const now = new Date('2026-12-22T10:00:00.000Z'); // 17.00 WIB
  const scenes = [
    scene('s4', '2026-12-21T09:37:33.841Z', '2026-12-22T07:57:54.419Z', '2026-12-22T09:26:58.254Z'),
    scene('s5', '2026-12-22T06:04:24.296Z', '2026-12-22T09:25:17.222Z', '2026-12-22T09:25:31.691Z'),
    scene('s6', '2026-12-22T06:04:27.118Z', '2026-12-22T09:25:19.867Z', '2026-12-22T09:25:35.756Z'),
    scene('s7', '2026-12-22T06:04:30.232Z', '2026-12-22T09:27:12.224Z', '2026-12-22T09:27:22.666Z'),
    scene('s8', '2026-12-22T06:04:35.481Z', null, '2026-12-22T09:25:43.279Z'),
  ];
  assert.equal(flowCreditOrderedToday(scenes, now, 'channel'), 50);
  const channel = flowAccountsUsage(scenes, null, now).find((a) => a.id === 'channel');
  assert.equal(channel.creditsUsedToday, 50);
  assert.equal(channel.remainingToday, 0);
});

test('perintah kemarin yang selesai kemarin tidak terhitung hari ini', () => {
  const now = new Date('2026-12-22T10:00:00.000Z');
  const scenes = [
    scene('s3', '2026-12-21T08:55:02.144Z', '2026-12-21T08:59:33.140Z', '2026-12-21T09:02:17.946Z'),
  ];
  assert.equal(flowCreditOrderedToday(scenes, now, 'channel'), 0);
});
