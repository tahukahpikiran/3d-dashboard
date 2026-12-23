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
  assert.equal(normalizeEmployeeStatus('revisi'), 'revisi');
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

test('revisi tampil Revisi, bukan Gagal, walau sedang dikerjakan ulang', () => {
  // Kasus H29/H30 Part 2 23 Des 2026: video diminta revisi user,
  // Nino/Qila mengerjakan ulang, panel karakter tampil Gagal.
  const state = deriveEmployeeState({
    employeeId: 'animator',
    routine: {
      schedules: [],
      stages: [{ key: 'produksi', batchId: 'b1', batchLabel: 'H28-H32', label: 'Produksi', status: 'revisi', updatedAt: T(23, 10) }],
      longformStages: [],
    },
    activityEntries: [entry('a1', 'animator', 'dikerjakan', T(23, 11), { scope: 'batch', refId: 'b1', title: 'Revisi H29 Part 2' })],
  });
  assert.equal(state.status, 'revisi');
});

test('prioritas status: gagal > revisi > persetujuan > dikerjakan > menunggu', () => {
  const base = (statuses) => deriveEmployeeState({
    employeeId: 'qc',
    tasks: statuses.map((status, index) => ({
      id: `t${index}`, employeeId: 'qc', status, title: `Tugas ${status}`, updatedAt: T(23, 10),
    })),
  }).status;
  assert.equal(base(['menunggu', 'dikerjakan']), 'dikerjakan');
  assert.equal(base(['dikerjakan', 'persetujuan']), 'persetujuan');
  assert.equal(base(['persetujuan', 'revisi']), 'revisi');
  assert.equal(base(['revisi', 'gagal']), 'gagal');
  assert.equal(base(['revisi', 'bermasalah']), 'gagal');
});

test('revisi gugur oleh selesai atau persetujuan yang lebih baru', () => {
  const routine = {
    schedules: [],
    stages: [{ key: 'qc', batchId: 'b1', batchLabel: 'H28-H32', label: 'QC', status: 'revisi', updatedAt: T(23, 10) }],
    longformStages: [],
  };
  const done = deriveEmployeeState({
    employeeId: 'qc',
    routine,
    activityEntries: [entry('a1', 'qc', 'selesai', T(23, 12), { scope: 'batch', refId: 'b1', title: 'QC revisi selesai' })],
  });
  assert.equal(done.status, 'siap');
  const backToApproval = deriveEmployeeState({
    employeeId: 'qc',
    routine,
    activityEntries: [entry('a2', 'qc', 'menunggu_konfirmasi', T(23, 12), { scope: 'batch', refId: 'b1', title: 'Final revisi siap ditinjau' })],
  });
  assert.equal(backToApproval.status, 'persetujuan');
});

test('audit tujuh karakter 23 Des 2026: tidak ada label menyesatkan', () => {
  // Sinyal backend saat user melihat Nino/Qila tampil Gagal:
  // naskah H28-H32 selesai, revisi H29/H30 dikerjakan Nino, final
  // menunggu konfirmasi di Qila, revisi v3 long-form dikerjakan
  // Laras, tayang H23-H27 dikerjakan Mona, penjadwalan H28-H32 dan
  // evaluasi menunggu masa depan (Saka/Arka tidak mewarnai status).
  const routine = (stages = [], longformStages = [], schedules = []) => ({ stages, longformStages, schedules });
  const stage = (key, status, updatedAt) => ({
    key, batchId: 'batch-h28-h32', batchLabel: 'Batch H28–H32', label: key, status, updatedAt,
  });
  const cases = [
    ['riset-naskah', {
      routine: routine([stage('naskah', 'selesai', T(23, 8))]),
    }, 'siap'],
    ['animator', {
      routine: routine([stage('produksi', 'selesai', T(23, 8))]),
      activityEntries: [
        entry('r1', 'animator', 'revisi', T(23, 11), { scope: 'batch', refId: 'batch-h28-h32', title: 'Batch H28–H32 · Video H29' }),
        entry('r2', 'animator', 'dikerjakan', T(23, 13), { scope: 'batch', refId: 'batch-h28-h32', title: 'Revisi H29 dan H30 Part 2' }),
      ],
    }, 'revisi'],
    ['qc', {
      routine: routine([stage('qc', 'selesai', T(23, 9))]),
      activityEntries: [
        entry('q1', 'qc', 'menunggu_konfirmasi', T(23, 9), { scope: 'batch', refId: 'batch-h28-h32', title: 'Final batch H28-H32 siap dikonfirmasi' }),
      ],
    }, 'persetujuan'],
    ['scheduler', {
      routine: routine([stage('penjadwalan', 'menunggu', T(23, 8))]),
    }, 'siap'],
    ['monitor', {
      routine: routine([stage('tayang', 'dikerjakan', T(23, 8))]),
      activityEntries: [
        entry('m1', 'monitor', 'selesai', T(23, 7), { scope: 'schedule', refId: 'check-h24-post', title: 'Cek pasca-tayang H24' }),
      ],
    }, 'dikerjakan'],
    ['analis', {
      routine: routine([stage('evaluasi', 'menunggu', T(23, 8))]),
    }, 'siap'],
    ['long-form', {
      tasks: [{ id: 't1', employeeId: 'long-form', status: 'dikerjakan', title: 'Produksi Episode 1 sampai selesai.', updatedAt: T(23, 12) }],
      activityEntries: [
        entry('l1', 'long-form', 'revisi', T(23, 11), { scope: 'longform', refId: 'longform-episode-01', title: 'Episode 1 · Konfirmasi final' }),
        entry('l2', 'long-form', 'dikerjakan', T(23, 13), { scope: 'longform', refId: 'longform-episode-01', title: 'Revisi v3 Episode 1 dilanjutkan' }),
      ],
    }, 'revisi'],
  ];
  for (const [employeeId, input, expected] of cases) {
    assert.equal(deriveEmployeeState({ employeeId, ...input }).status, expected, employeeId);
  }
});
