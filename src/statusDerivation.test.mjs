import assert from 'node:assert/strict';
import test from 'node:test';
import {
  activityLabelByEmployee,
  currentWorkCount,
  deriveCurrentWork,
  deriveEmployeeState,
  employeeActivityEntries,
  latestCurrentWork,
  normalizeEmployeeStatus,
} from './statusDerivation.js';

const T = (day, hour = 9) => `2026-12-${String(day).padStart(2, '0')}T${String(hour).padStart(2, '0')}:00:00+07:00`;
const entry = (id, employeeId, status, at, extra = {}) => ({
  id, employeeId, status, at, scope: 'task', refId: id, title: `Pekerjaan ${id}`, ...extra,
});

test('menunggu_konfirmasi terpetakan ke persetujuan di semua sumber', () => {
  assert.equal(normalizeEmployeeStatus('menunggu_konfirmasi'), 'persetujuan');
  assert.equal(normalizeEmployeeStatus('bermasalah'), 'gagal');
  const fromTask = deriveEmployeeState({
    employeeId: 'qc',
    tasks: [{ id: 't1', employeeId: 'qc', status: 'menunggu_konfirmasi', title: 'Cek final', updatedAt: T(20) }],
  });
  assert.equal(fromTask.status, 'persetujuan');
  const fromRoutine = deriveEmployeeState({
    employeeId: 'qc',
    routine: {
      schedules: [],
      stages: [{ key: 'qc', batchId: 'b1', batchLabel: 'H28', label: 'QC', status: 'menunggu_konfirmasi', updatedAt: T(20) }],
      longformStages: [],
    },
  });
  assert.equal(fromRoutine.status, 'persetujuan');
  assert.equal(fromRoutine.routineActiveCount, 1);
});

test('tugas gagal lama tidak mewarnai selamanya bila ada selesai lebih baru', () => {
  const state = deriveEmployeeState({
    employeeId: 'animator',
    tasks: [{ id: 't1', employeeId: 'animator', status: 'gagal', title: 'Render lama', updatedAt: T(18) }],
    activityEntries: [entry('a1', 'animator', 'selesai', T(20), { title: 'Produksi H28' })],
  });
  assert.equal(state.status, 'siap');
  assert.equal(state.label, '');
});

test('kegagalan lebih baru dari penyelesaian terakhir tetap gagal', () => {
  const state = deriveEmployeeState({
    employeeId: 'animator',
    tasks: [{ id: 't1', employeeId: 'animator', status: 'gagal', title: 'Render baru', updatedAt: T(21) }],
    activityEntries: [entry('a1', 'animator', 'selesai', T(20), { title: 'Produksi H28' })],
  });
  assert.equal(state.status, 'gagal');
});

test('pekerjaan aktif lebih baru menggugurkan kegagalan lama', () => {
  const state = deriveEmployeeState({
    employeeId: 'animator',
    tasks: [
      { id: 't1', employeeId: 'animator', status: 'gagal', title: 'Render lama', updatedAt: T(18) },
      { id: 't2', employeeId: 'animator', status: 'dikerjakan', title: 'Render H29', updatedAt: T(21) },
    ],
  });
  assert.equal(state.status, 'dikerjakan');
});

test('entri selesai lebih baru menutup entri dikerjakan pekerjaan yang sama', () => {
  const entries = [
    entry('a2', 'qc', 'selesai', T(21), { refId: 't1', title: 'QC H28' }),
    entry('a1', 'qc', 'dikerjakan', T(20), { refId: 't1', title: 'QC H28' }),
  ];
  assert.deepEqual(deriveCurrentWork(entries), []);
  assert.equal(currentWorkCount(entries), 0);
  assert.equal(latestCurrentWork(entries, 'task', 't1'), null);
  const state = deriveEmployeeState({ employeeId: 'qc', activityEntries: entries });
  assert.equal(state.status, 'siap');
  assert.equal(state.currentWork, null);
  assert.equal(state.label, '');
});

test('selesai pekerjaan lain tidak menutup pekerjaan paralel', () => {
  const entries = [
    entry('a2', 'qc', 'selesai', T(21), { refId: 't2', title: 'QC H29' }),
    entry('a1', 'qc', 'dikerjakan', T(20), { refId: 't1', title: 'QC H28' }),
    entry('a3', 'animator', 'dikerjakan', T(20), { refId: 't3', title: 'Render' }),
  ];
  const open = deriveCurrentWork(entries);
  assert.equal(open.length, 2);
  assert.equal(deriveEmployeeState({ employeeId: 'qc', activityEntries: entries }).status, 'dikerjakan');
});

test('entri dikerjakan dobel untuk pekerjaan sama terhitung sekali', () => {
  const entries = [
    entry('backend-1', 'qc', 'dikerjakan', T(21, 10), { scope: 'batch', refId: 'b1', title: 'H28 · QC final' }),
    entry('derived-1', 'qc', 'dikerjakan', T(21, 9), { scope: 'batch', refId: 'b1', title: 'H28-H32 · QC' }),
    entry('backend-2', 'qc', 'dikerjakan', T(21, 8), { scope: 'task', refId: 't9', title: 'Tugas lain' }),
  ];
  assert.equal(currentWorkCount(entries), 2);
  assert.equal(deriveCurrentWork(entries)[0].id, 'backend-1');
});

test('ringkasan backend basi tidak menghidupkan label pekerjaan selesai', () => {
  const entries = [
    entry('a2', 'qc', 'selesai', T(21), { refId: 't1', title: 'QC H28' }),
    entry('a1', 'qc', 'dikerjakan', T(20), { refId: 't1', title: 'QC H28' }),
  ];
  assert.deepEqual(activityLabelByEmployee(entries, { qc: { title: 'QC H28' } }), {});
  const state = deriveEmployeeState({
    employeeId: 'qc',
    activityEntries: entries,
    summaryItem: { title: 'QC H28' },
  });
  assert.equal(state.status, 'siap');
  assert.equal(state.label, '');
});

test('ringkasan backend tanpa log tetap memberi status dan label dikerjakan', () => {
  const state = deriveEmployeeState({
    employeeId: 'monitor',
    summaryItem: { title: 'Cek pra-tayang', at: T(21) },
  });
  assert.equal(state.status, 'dikerjakan');
  assert.equal(state.label, 'Cek pra-tayang');
  assert.equal(state.currentWorkCount, 1);
});

test('persetujuan snapshot tidak gugur oleh selesai pekerjaan lain', () => {
  const state = deriveEmployeeState({
    employeeId: 'long-form',
    routine: {
      schedules: [],
      stages: [],
      longformStages: [{
        key: 'persetujuan_gaya', episodeId: 'ep1', episodeTitle: 'Episode 1',
        label: 'Persetujuan gaya', status: 'menunggu_konfirmasi', updatedAt: T(20),
      }],
    },
    activityEntries: [entry('a1', 'long-form', 'selesai', T(21), { scope: 'task', refId: 'lain', title: 'Hal lain' })],
  });
  assert.equal(state.status, 'persetujuan');
});

test('snapshot dikerjakan basi tertutup entri selesai se-ref lebih baru', () => {
  const state = deriveEmployeeState({
    employeeId: 'animator',
    tasks: [{ id: 't1', employeeId: 'animator', status: 'dikerjakan', title: 'Render H28', updatedAt: T(20) }],
    activityEntries: [entry('a1', 'animator', 'selesai', T(21), { refId: 't1', title: 'Render H28' })],
  });
  assert.equal(state.status, 'siap');
});

test('rutin menunggu masa depan tidak mewarnai, tetapi terhitung aktif sekali', () => {
  const stage = {
    key: 'produksi', batchId: 'b2', batchLabel: 'H33', label: 'Produksi',
    status: 'menunggu', updatedAt: T(21),
  };
  const state = deriveEmployeeState({
    employeeId: 'animator',
    routine: { schedules: [], stages: [stage, { ...stage }], longformStages: [] },
  });
  assert.equal(state.status, 'siap');
  assert.equal(state.routineActiveCount, 1);
});

test('tahap bermasalah lama gugur oleh tahap selesai lebih baru', () => {
  const state = deriveEmployeeState({
    employeeId: 'scheduler',
    routine: {
      schedules: [],
      stages: [
        { key: 'jadwal', batchId: 'b1', batchLabel: 'H28', label: 'Penjadwalan', status: 'bermasalah', updatedAt: T(18) },
        { key: 'jadwal', batchId: 'b2', batchLabel: 'H33', label: 'Penjadwalan', status: 'selesai', updatedAt: T(21) },
      ],
      longformStages: [],
    },
  });
  assert.equal(state.status, 'siap');
  assert.equal(state.routineActiveCount, 0);
});

test('entri scope system tidak mewarnai status atau label employee', () => {
  // Kasus log Laras 21 Des 2026: pekerjaan sistem menunggu deploy
  // Worker salah tercatat ke employee konten.
  const entries = [
    entry('a1', 'long-form', 'menunggu_konfirmasi', T(21), {
      scope: 'system', refId: '', title: 'Perbaikan risiko sedang terverifikasi, menunggu deploy Worker',
    }),
    entry('a2', 'long-form', 'dikerjakan', T(21, 10), {
      scope: 'system', refId: '', title: 'Memperbaiki dashboard',
    }),
  ];
  const state = deriveEmployeeState({
    employeeId: 'long-form',
    tasks: [{ id: 't1', employeeId: 'long-form', status: 'dikerjakan', title: 'Produksi Episode 1', updatedAt: T(21, 8) }],
    activityEntries: entries,
    summaryItem: { title: 'Memperbaiki dashboard', at: T(21, 10), scope: 'system' },
  });
  assert.equal(state.status, 'dikerjakan');
  assert.equal(state.currentWorkCount, 0);
  assert.deepEqual(activityLabelByEmployee(entries, {
    'long-form': { title: 'Memperbaiki dashboard', at: T(21, 10), scope: 'system' },
  }), {});
  assert.deepEqual(deriveCurrentWork(entries, { employeeId: 'long-form' }), []);
  // Di Log proses global pekerjaan sistem tetap terlihat berjalan.
  assert.equal(currentWorkCount(entries), 1);
  // Tab Log per karakter tidak menampilkan entri sistem sama sekali,
  // termasuk data lama yang salah atribusi ke Laras.
  const mixed = [
    ...entries,
    entry('a3', 'long-form', 'selesai', T(21, 11), { scope: 'longform', title: 'Produksi Episode 1' }),
    entry('a4', 'animator', 'selesai', T(21, 12), { scope: 'longform' }),
  ];
  assert.deepEqual(
    employeeActivityEntries(mixed, 'long-form').map((item) => item.id),
    ['a3'],
  );
});
