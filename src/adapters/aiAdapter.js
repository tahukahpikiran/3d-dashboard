/**
 * Kontrak adapter untuk backend AI.
 *
 * Frontend hanya mengirim tugas ke backend milikmu sendiri. Backend yang
 * menyimpan API key, memilih provider/model, memberi konteks seperlunya,
 * lalu mengembalikan hasil. Jangan memanggil provider AI langsung dari
 * browser dengan API key pribadi.
 */
export async function dispatchTaskToBackend(task) {
  const baseUrl = import.meta.env.VITE_API_BASE_URL?.trim();
  if (!baseUrl) {
    return { mode: 'local', message: 'Tugas tersimpan di antrean lokal.' };
  }

  const response = await fetch(`${baseUrl.replace(/\/$/, '')}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(task),
  });

  if (!response.ok) {
    throw new Error(`Backend menolak tugas (${response.status}).`);
  }

  return response.json();
}
