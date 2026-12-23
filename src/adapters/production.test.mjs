// Test rumus kuota Flow frontend, harus sama persis dengan backend.
// Jalankan: node --test src/adapters/production.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveActivityLog, flowAccountsUsage, flowCreditOrderedToday } from './production.js';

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

test('sinyal revisi video milik animator, menunggu konfirmasi milik QC', () => {
  const entries = deriveActivityLog({
    batches: [{
      id: 'batch-h28-h32', label: 'Batch H28–H32', stages: [],
      videos: [
        { id: 'v1', code: 'H29', part: 1, status: 'revisi', updatedAt: '2026-12-23T04:50:59.306Z', revisionNote: 'Animasi terlambat' },
        { id: 'v2', code: 'H28', part: 1, status: 'menunggu_konfirmasi', updatedAt: '2026-12-23T02:01:52.722Z' },
      ],
    }],
  });
  assert.equal(entries.find((e) => e.status === 'revisi').employeeId, 'animator');
  assert.equal(entries.find((e) => e.status === 'menunggu_konfirmasi').employeeId, 'qc');
});

test('gerbang long-form revisi milik produser, menunggu konfirmasi milik user', () => {
  const episode = (status) => ({
    id: 'longform-episode-01', code: 'Episode 1', title: 'Episode 1', chapters: [],
    stages: [{
      key: 'konfirmasi_final', label: 'Konfirmasi final', status,
      employeeId: 'user', employeeIds: ['user'], updatedAt: '2026-12-23T04:54:47.181Z',
    }],
  });
  assert.equal(deriveActivityLog({ episodes: [episode('revisi')] })[0].employeeId, 'long-form');
  assert.equal(deriveActivityLog({ episodes: [episode('menunggu_konfirmasi')] })[0].employeeId, 'user');
});
