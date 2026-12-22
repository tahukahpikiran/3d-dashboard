// Logika slot jadwal berikutnya dan grup yang expand secara default
// di menu Jadwal. Semua jam WIB (Asia/Jakarta), dihitung dari menit
// dalam sehari agar bisa diuji tanpa bergantung jam sistem.

export function wibMinutes(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  return hour * 60 + minute;
}

export function scheduleMinutes(item) {
  const [hour, minute] = String(item?.time ?? '').split('.').map(Number);
  return Number.isFinite(hour) && Number.isFinite(minute) ? hour * 60 + minute : null;
}

// Indeks slot berikutnya hari ini; bila semua slot hari ini sudah
// lewat, slot berikutnya adalah slot pertama besok.
export function nextScheduleIndex(schedule, nowMinutes = wibMinutes()) {
  const index = (schedule || []).findIndex((item) => {
    const minutes = scheduleMinutes(item);
    return minutes !== null && minutes > nowMinutes;
  });
  return index === -1 ? { index: 0, tomorrow: true } : { index, tomorrow: false };
}

// Grup yang expand secara default: grup yang berisi slot mendatang
// terdekat. Grup yang isinya sudah lewat semua collapse. Bila semua
// grup sudah lewat hari ini, grup slot pertama besok yang expand,
// konsisten dengan label "Berikutnya besok".
export function defaultOpenGroupIndex(groups, nowMinutes = wibMinutes()) {
  let best = null;
  (groups || []).forEach((items, groupIndex) => {
    (items || []).forEach((item) => {
      const minutes = scheduleMinutes(item);
      if (minutes === null) return;
      const wait = minutes > nowMinutes ? minutes - nowMinutes : minutes + 1440 - nowMinutes;
      if (!best || wait < best.wait) best = { groupIndex, wait };
    });
  });
  return best ? best.groupIndex : 0;
}
