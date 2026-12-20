/**
 * Sub-tab Batch adalah jendela bergeser dua batch: batch periode ini
 * (rentang tayangnya mencakup hari ini WIB, atau periode terdekat yang
 * belum lewat bila sedang di sela produksi) + batch periode berikutnya.
 * Batch lama yang periodenya lewat hilang dari tab, batch yang lebih
 * jauh dari berikutnya belum tampil. Contoh: 21-25 Des tampil
 * H23-H27 + H28-H32; masuk 26 Des tampil H28-H32 + H33-H37.
 *
 * Di dalam jendela itu, batch yang terpilih otomatis mengikuti
 * waktu/proses dengan urutan prioritas:
 *
 * Urutan prioritas:
 * 1. Batch yang butuh keputusan user: final menunggu konfirmasi, revisi,
 *    atau notify menyala.
 * 2. Batch yang tahap aktifnya sedang dikerjakan. Tahap produksi
 *    (naskah sampai penjadwalan) menang atas tayang/evaluasi, supaya saat
 *    batch berikutnya diproduksi di tengah batch berjalan yang sedang
 *    tayang, yang tampil adalah batch yang sedang diproduksi.
 * 3. Batch yang rentang tayangnya mencakup hari ini (WIB).
 * 4. Batch berikutnya yang belum tayang.
 * 5. Batch terakhir.
 */

const STAGE_RANK = {
  naskah: 0,
  produksi: 1,
  qc: 2,
  konfirmasi: 3,
  penjadwalan: 4,
  tayang: 5,
  evaluasi: 6,
};

function wibDate(value) {
  if (!value) return '';
  // en-CA menghasilkan YYYY-MM-DD, enak dibandingkan sebagai string.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(value));
}

function byAirStart(a, b) {
  return String(a.airStart || '').localeCompare(String(b.airStart || ''));
}

function needsDecision(batch) {
  if (batch.notify) return true;
  return (batch.videos || []).some(
    (video) => video.status === 'menunggu_konfirmasi' || video.status === 'revisi',
  );
}

function activeStage(batch) {
  const stages = batch.stages || [];
  return stages.find((stage) => stage.key === batch.stage)
    || stages.find((stage) => stage.status === 'dikerjakan')
    || null;
}

/**
 * Dua batch yang tampil di sub-tab: periode berjalan + berikutnya,
 * urut kronologis airStart. Bila semua periode sudah lewat, yang
 * tampil batch terakhir saja; bila belum ada yang tayang, dua batch
 * terdekat yang akan tayang.
 */
export function windowBatches(batches, now = new Date()) {
  const list = (batches || []).filter(Boolean).slice().sort(byAirStart);
  if (!list.length) return [];
  const today = wibDate(now);
  const anchor = list.findIndex(
    (batch) => !batch.airEnd || wibDate(batch.airEnd) >= today,
  );
  if (anchor === -1) return [list.at(-1)];
  return list.slice(anchor, anchor + 2);
}

/**
 * Jadwal kerja (/schedules, mis. cek pra/pasca-tayang Mona) disaring
 * mengikuti jendela dua batch yang sama: hanya jadwal yang tanggal
 * WIB-nya berada dalam rentang tayang dua batch jendela (hari pertama
 * batch pertama s.d. hari terakhir batch terakhir; perbandingan per
 * tanggal WIB supaya cek pra-tayang pukul 11.00 hari pertama, yang
 * mendahului jam tayang utama 12.30, tetap tampil). Jadwal berstatus
 * bermasalah selalu tampil walau dari periode lama, supaya masalah
 * yang belum selesai tidak hilang saat jendela bergeser. Jadwal
 * selesai periode lama dan jadwal periode yang lebih jauh dari
 * berikutnya tidak tampil.
 *
 * Bila belum ada batch, tampilkan jadwal mendatang terdekat (maks 10,
 * setara satu batch cek) ditambah yang bermasalah; bila tidak ada
 * yang mendatang, 10 jadwal terakhir.
 */
export function windowSchedules(schedules, batches, now = new Date()) {
  const list = (schedules || []).filter(Boolean);
  const byRunAt = (a, b) => String(a.runAt || '').localeCompare(String(b.runAt || ''));
  const troubled = list.filter((item) => item.status === 'bermasalah');
  const windowed = windowBatches(batches, now);

  if (!windowed.length) {
    const upcoming = list
      .filter((item) => item.runAt && new Date(item.runAt) >= now)
      .sort(byRunAt)
      .slice(0, 10);
    const fallback = upcoming.length ? upcoming : list.slice().sort(byRunAt).slice(-10);
    return [...new Map([...fallback, ...troubled].map((item) => [item.id, item])).values()]
      .sort(byRunAt);
  }

  const startDate = wibDate(windowed[0].airStart);
  const endDate = wibDate(windowed.at(-1).airEnd);
  return list
    .filter((item) => {
      if (item.status === 'bermasalah') return true;
      if (!item.runAt) return false;
      const date = wibDate(item.runAt);
      return (!startDate || date >= startDate) && (!endDate || date <= endDate);
    })
    .sort(byRunAt);
}

export function autoBatchId(batches, now = new Date()) {
  const list = (batches || []).filter(Boolean);
  if (!list.length) return null;

  const decision = list.filter(needsDecision).sort(byAirStart);
  if (decision.length) return decision[0].id;

  const working = list
    .map((batch) => ({ batch, stage: activeStage(batch) }))
    .filter(({ stage }) => stage && stage.status === 'dikerjakan')
    .sort((a, b) => {
      const rank = (STAGE_RANK[a.stage.key] ?? 99) - (STAGE_RANK[b.stage.key] ?? 99);
      return rank !== 0 ? rank : byAirStart(a.batch, b.batch);
    });
  if (working.length) return working[0].batch.id;

  const today = wibDate(now);
  const airing = list
    .filter((batch) => batch.airStart && batch.airEnd
      && wibDate(batch.airStart) <= today && today <= wibDate(batch.airEnd))
    .sort(byAirStart);
  if (airing.length) return airing[0].id;

  const upcoming = list
    .filter((batch) => batch.airStart && wibDate(batch.airStart) > today)
    .sort(byAirStart);
  if (upcoming.length) return upcoming[0].id;

  return [...list].sort(byAirStart).at(-1).id;
}

/**
 * Pilihan manual user dihormati selama batchnya masih ada di daftar
 * yang diberikan (jendela dua batch); bila jendela bergeser dan
 * pilihan manual keluar jendela, jatuh kembali ke pilihan otomatis.
 */
export function resolveSelectedBatchId(batches, pickedBatchId, now = new Date()) {
  const list = batches || [];
  if (pickedBatchId && list.some((batch) => batch.id === pickedBatchId)) {
    return pickedBatchId;
  }
  return autoBatchId(list, now);
}
