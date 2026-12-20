/**
 * Uji logika sub-tab batch otomatis: node scripts/test-batch-selection.mjs
 * Tanpa framework, cukup assert bawaan Node.
 */
import assert from 'node:assert/strict';
import {
  autoBatchId, resolveSelectedBatchId, windowBatches, windowSchedules,
} from '../src/batchSelection.js';

const STAGES = ['naskah', 'produksi', 'qc', 'konfirmasi', 'penjadwalan', 'tayang', 'evaluasi'];

function batch(id, airStart, airEnd, stage, stageStatus, extra = {}) {
  return {
    id,
    label: id,
    airStart,
    airEnd,
    stage,
    notify: false,
    stages: STAGES.map((key) => ({
      key,
      status: key === stage ? stageStatus : 'menunggu',
    })),
    videos: [],
    ...extra,
  };
}

// H23 tayang 21-25 Des, H28 tayang 26-30 Des (jam UTC = WIB dikurangi 7).
const h23 = (stage = 'tayang', status = 'dikerjakan', extra) => batch(
  'batch-h23-h27', '2026-12-21T05:30:00.000Z', '2026-12-25T13:30:00.000Z', stage, status, extra,
);
const h28 = (stage = 'naskah', status = 'menunggu', extra) => batch(
  'batch-h28-h32', '2026-12-26T05:30:00.000Z', '2026-12-30T13:30:00.000Z', stage, status, extra,
);
// H33 tayang 31 Des-4 Jan, H38 tayang 5-9 Jan.
const h33 = (stage = 'naskah', status = 'menunggu', extra) => batch(
  'batch-h33-h37', '2026-12-31T05:30:00.000Z', '2027-01-04T13:30:00.000Z', stage, status, extra,
);
const h38 = (stage = 'naskah', status = 'menunggu', extra) => batch(
  'batch-h38-h42', '2027-01-05T05:30:00.000Z', '2027-01-09T13:30:00.000Z', stage, status, extra,
);
const at = (iso) => new Date(iso);
const ids = (list) => list.map((item) => item.id);

// 21 Des: H23 sedang tayang, H28 masih menunggu -> H23.
assert.equal(autoBatchId([h23(), h28()], at('2026-12-21T03:00:00Z')), 'batch-h23-h27');
// 22 Des sama, walau tahap tayang belum ditandai dikerjakan: rentang tayang hari ini.
assert.equal(autoBatchId([h23('tayang', 'menunggu'), h28()], at('2026-12-22T03:00:00Z')), 'batch-h23-h27');
// 23 Des: produksi H28 dikerjakan menang atas tayang H23 yang juga dikerjakan.
assert.equal(autoBatchId([h23(), h28('produksi', 'dikerjakan')], at('2026-12-23T03:00:00Z')), 'batch-h28-h32');
// 24 Des: final H28 menunggu konfirmasi -> H28.
assert.equal(
  autoBatchId([h23(), h28('konfirmasi', 'menunggu_konfirmasi', {
    notify: true,
    videos: [{ status: 'menunggu_konfirmasi' }],
  })], at('2026-12-24T03:00:00Z')),
  'batch-h28-h32',
);
// Revisi juga butuh perhatian, menang atas produksi batch lain.
assert.equal(
  autoBatchId([h23('produksi', 'dikerjakan'), h28('qc', 'revisi', { videos: [{ status: 'revisi' }] })], at('2026-12-24T03:00:00Z')),
  'batch-h28-h32',
);
// 25 Des malam: penjadwalan H28 dikerjakan -> H28.
assert.equal(autoBatchId([h23(), h28('penjadwalan', 'dikerjakan')], at('2026-12-25T14:00:00Z')), 'batch-h28-h32');
// 26 Des: H28 tayang -> H28.
assert.equal(autoBatchId([h23('evaluasi', 'menunggu'), h28('tayang', 'dikerjakan')], at('2026-12-26T03:00:00Z')), 'batch-h28-h32');
// Sebelum semua tayang: batch berikutnya yang paling dekat.
assert.equal(autoBatchId([h23('penjadwalan', 'menunggu'), h28()], at('2026-12-20T03:00:00Z')), 'batch-h23-h27');
// Semua selesai dan lewat rentang tayang: batch terakhir.
assert.equal(
  autoBatchId([h23('evaluasi', 'selesai'), h28('evaluasi', 'selesai')], at('2026-12-31T03:00:00Z')),
  'batch-h28-h32',
);
// Kosong -> null.
assert.equal(autoBatchId([], at('2026-12-21T03:00:00Z')), null);

// Pilihan manual dihormati walau otomatis menunjuk batch lain.
assert.equal(
  resolveSelectedBatchId([h23(), h28('produksi', 'dikerjakan')], 'batch-h23-h27', at('2026-12-23T03:00:00Z')),
  'batch-h23-h27',
);
// Pilihan manual yang hilang dari data jatuh ke otomatis.
assert.equal(
  resolveSelectedBatchId([h23(), h28()], 'batch-sudah-hilang', at('2026-12-21T03:00:00Z')),
  'batch-h23-h27',
);

// --- Jendela bergeser dua batch: periode ini + berikutnya ---

const all = () => [h23(), h28(), h33(), h38()];
// 21 Des (periode H23): tampil H23 + H28, H33/H38 belum tampil.
assert.deepEqual(ids(windowBatches(all(), at('2026-12-21T03:00:00Z'))), ['batch-h23-h27', 'batch-h28-h32']);
// 25 Des hari terakhir H23: jendela belum bergeser.
assert.deepEqual(ids(windowBatches(all(), at('2026-12-25T03:00:00Z'))), ['batch-h23-h27', 'batch-h28-h32']);
// 26 Des masuk periode H28: H23 hilang, tampil H28 + H33.
assert.deepEqual(ids(windowBatches(all(), at('2026-12-26T03:00:00Z'))), ['batch-h28-h32', 'batch-h33-h37']);
// 31 Des masuk periode H33: tampil H33 + H38.
assert.deepEqual(ids(windowBatches(all(), at('2026-12-31T03:00:00Z'))), ['batch-h33-h37', 'batch-h38-h42']);
// Urutan data acak tetap kronologis.
assert.deepEqual(
  ids(windowBatches([h38(), h23(), h33(), h28()], at('2026-12-26T03:00:00Z'))),
  ['batch-h28-h32', 'batch-h33-h37'],
);
// Data hanya 2 batch: keduanya tampil selama periode pertama berjalan.
assert.deepEqual(ids(windowBatches([h23(), h28()], at('2026-12-21T03:00:00Z'))), ['batch-h23-h27', 'batch-h28-h32']);
// Data hanya 2 batch dan masuk periode kedua: tinggal batch kedua.
assert.deepEqual(ids(windowBatches([h23(), h28()], at('2026-12-26T03:00:00Z'))), ['batch-h28-h32']);
// Sebelum batch pertama tayang (sela produksi): dua terdekat.
assert.deepEqual(ids(windowBatches(all(), at('2026-12-20T03:00:00Z'))), ['batch-h23-h27', 'batch-h28-h32']);
// Batch lama saja, semua periode lewat: batch terakhir saja.
assert.deepEqual(
  ids(windowBatches([h23('evaluasi', 'selesai'), h28('evaluasi', 'selesai')], at('2027-01-20T03:00:00Z'))),
  ['batch-h28-h32'],
);
// Kosong -> kosong.
assert.deepEqual(windowBatches([], at('2026-12-21T03:00:00Z')), []);

// Pilihan manual yang keluar jendela gugur ke otomatis di dalam jendela:
// user memilih H23, lalu periode bergeser ke H28+H33.
assert.equal(
  resolveSelectedBatchId(windowBatches(all(), at('2026-12-26T03:00:00Z')), 'batch-h23-h27', at('2026-12-26T03:00:00Z')),
  'batch-h28-h32',
);
// Pilihan manual di dalam jendela tetap dihormati.
assert.equal(
  resolveSelectedBatchId(windowBatches(all(), at('2026-12-21T03:00:00Z')), 'batch-h28-h32', at('2026-12-21T03:00:00Z')),
  'batch-h28-h32',
);

// --- Jadwal kerja mengikuti jendela dua batch yang sama ---

// Cek pra 11.00 WIB (04.00Z) dan pasca 21.00 WIB (14.00Z) per batch.
const check = (id, runAt, status = 'menunggu') => ({ id, runAt, status, employeeId: 'monitor' });
const checks = () => [
  check('check-h23-pre', '2026-12-21T04:00:00.000Z', 'selesai'),
  check('check-h23-post', '2026-12-25T14:00:00.000Z', 'selesai'),
  check('check-h28-pre', '2026-12-26T04:00:00.000Z'),
  check('check-h28-post', '2026-12-30T14:00:00.000Z'),
  check('check-h33-pre', '2026-12-31T04:00:00.000Z'),
  check('check-h38-pre', '2027-01-05T04:00:00.000Z'),
];
// 21 Des (jendela H23+H28): cek H23 dan H28 tampil, termasuk pra hari
// pertama yang mendahului jam tayang utama; cek H33/H38 belum tampil.
assert.deepEqual(
  ids(windowSchedules(checks(), all(), at('2026-12-21T03:00:00Z'))),
  ['check-h23-pre', 'check-h23-post', 'check-h28-pre', 'check-h28-post'],
);
// 26 Des (jendela H28+H33): cek H23 yang selesai hilang, cek H28 dan
// H33 tampil, cek H38 periode jauh belum tampil.
assert.deepEqual(
  ids(windowSchedules(checks(), all(), at('2026-12-26T03:00:00Z'))),
  ['check-h28-pre', 'check-h28-post', 'check-h33-pre'],
);
// Cek lama berstatus bermasalah tetap tampil walau jendela sudah bergeser.
assert.deepEqual(
  ids(windowSchedules(
    [...checks(), check('check-h23-trouble', '2026-12-22T14:00:00.000Z', 'bermasalah')],
    all(),
    at('2026-12-26T03:00:00Z'),
  )),
  ['check-h23-trouble', 'check-h28-pre', 'check-h28-post', 'check-h33-pre'],
);
// Cek lama menunggu/dikerjakan yang periodenya lewat ikut hilang
// (hanya bermasalah yang dipertahankan).
assert.deepEqual(
  ids(windowSchedules(
    [check('check-h23-late', '2026-12-23T14:00:00.000Z', 'menunggu'), ...checks()],
    all(),
    at('2026-12-26T03:00:00Z'),
  )),
  ['check-h28-pre', 'check-h28-post', 'check-h33-pre'],
);
// Belum ada batch: jadwal mendatang terdekat saja (maks 10) + bermasalah.
assert.deepEqual(
  ids(windowSchedules(checks(), [], at('2026-12-21T03:00:00Z'))),
  ['check-h23-pre', 'check-h23-post', 'check-h28-pre', 'check-h28-post', 'check-h33-pre', 'check-h38-pre'],
);
const many = Array.from({ length: 15 }, (_, i) => check(
  `check-${i}`,
  `2026-12-${String(21 + i).padStart(2, '0')}T04:00:00.000Z`,
));
assert.equal(windowSchedules(many, [], at('2026-12-21T03:00:00Z')).length, 10);
// Belum ada batch dan tidak ada jadwal mendatang: 10 terakhir + bermasalah lama.
assert.deepEqual(
  ids(windowSchedules(
    [check('check-old-trouble', '2026-12-01T04:00:00.000Z', 'bermasalah'), ...checks()],
    [],
    at('2027-02-01T03:00:00Z'),
  )),
  ['check-old-trouble', 'check-h23-pre', 'check-h23-post', 'check-h28-pre', 'check-h28-post', 'check-h33-pre', 'check-h38-pre'],
);
// Kosong -> kosong.
assert.deepEqual(windowSchedules([], all(), at('2026-12-21T03:00:00Z')), []);

console.log('test-batch-selection: semua kasus lolos');
