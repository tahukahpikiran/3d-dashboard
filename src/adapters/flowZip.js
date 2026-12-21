/**
 * Ekstraksi ZIP hasil Download project/collection Google Flow, sepenuhnya
 * di browser dashboard. Worker gratis tidak dipakai mengekstrak ZIP besar;
 * yang diupload ke backend hanya MP4 hasil ekstrak per slot adegan.
 *
 * Keamanan: batas ukuran ZIP, jumlah entri, dan ukuran tiap MP4; nama
 * entri hanya diambil basename-nya (anti path traversal); hanya entri
 * .mp4 yang diekstrak; signature MP4 (kotak ftyp) dicek sebelum upload.
 */
export const FLOW_ZIP_MAX_BYTES = 150 * 1024 * 1024;
export const FLOW_ZIP_MAX_ENTRIES = 60;
export const FLOW_CLIP_MAX_BYTES = 24 * 1024 * 1024;

function findEndOfCentralDirectory(view) {
  const min = Math.max(0, view.byteLength - 22 - 65536);
  for (let i = view.byteLength - 22; i >= min; i -= 1) {
    if (view.getUint32(i, true) === 0x06054b50) return i;
  }
  return -1;
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Browser ini belum mendukung ekstraksi ZIP. Upload MP4 satu per satu, atau pakai Chrome/Edge terbaru.');
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function looksLikeMp4(bytes) {
  return bytes.length > 8
    && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70;
}

/**
 * Baca ZIP dan kembalikan daftar klip MP4 valid:
 * [{ name, size, file }] urut nama file. Entri non-MP4 dilewati dan
 * dilaporkan di `skipped`. Melempar Error berbahasa Indonesia bila ZIP
 * tidak valid atau melewati batas.
 */
export async function extractFlowZip(zipFile) {
  if (!/\.zip$/i.test(zipFile.name)) throw new Error('File batch harus ZIP hasil Download project/collection Google Flow.');
  if (zipFile.size > FLOW_ZIP_MAX_BYTES) {
    throw new Error('ZIP melewati 150 MB. Download per collection yang lebih kecil, atau upload MP4 satu per satu.');
  }
  const buffer = await zipFile.arrayBuffer();
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const eocd = findEndOfCentralDirectory(view);
  if (eocd < 0) throw new Error('File ini bukan ZIP yang valid.');
  const totalEntries = view.getUint16(eocd + 10, true);
  if (totalEntries > FLOW_ZIP_MAX_ENTRIES) {
    throw new Error(`ZIP berisi ${totalEntries} entri, melewati batas ${FLOW_ZIP_MAX_ENTRIES}. Pecah per hari generate.`);
  }
  let offset = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const clips = [];
  const skipped = [];
  for (let i = 0; i < totalEntries; i += 1) {
    if (view.getUint32(offset, true) !== 0x02014b50) throw new Error('Struktur ZIP tidak terbaca.');
    const method = view.getUint16(offset + 10, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const rawName = decoder.decode(bytes.subarray(offset + 46, offset + 46 + nameLength));
    // Anti path traversal: hanya basename, entri folder dilewati.
    const name = rawName.split(/[\\/]/).pop().trim();
    offset += 46 + nameLength + extraLength + commentLength;
    if (!name || rawName.endsWith('/')) continue;
    if (!/\.mp4$/i.test(name)) { skipped.push(name); continue; }
    if (uncompressedSize > FLOW_CLIP_MAX_BYTES) {
      skipped.push(`${name} (melewati 24 MB)`);
      continue;
    }
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error('Struktur ZIP tidak terbaca.');
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    let data;
    if (method === 0) data = compressed.slice();
    else if (method === 8) data = await inflateRaw(compressed);
    else { skipped.push(`${name} (kompresi tidak didukung)`); continue; }
    if (data.length > FLOW_CLIP_MAX_BYTES || !looksLikeMp4(data)) {
      skipped.push(`${name} (bukan MP4 valid)`);
      continue;
    }
    clips.push({
      name,
      size: data.length,
      file: new File([data], name, { type: 'video/mp4' }),
    });
  }
  clips.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  return { clips, skipped };
}
