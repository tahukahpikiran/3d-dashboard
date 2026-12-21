/**
 * Status tab Integrasi diturunkan dari keadaan nyata, bukan teks statis:
 * data langsung backend saat login (YouTube/TikTok/Facebook), antrean
 * OAuth YouTube Studio, dan sinkronisasi Buffer 4 jam. Sinkronisasi
 * publik tidak lagi memuat TikTok/Facebook langsung (tokennya di
 * backend), jadi status sinkronisasi saja akan selalu terbaca
 * "menunggu kredensial" walau sudah terhubung.
 */

function syncStatus(channelData, id) {
  return channelData?.sources?.[id]?.status || null;
}

function channelSynced(channelData, platform) {
  return (channelData?.channels || []).some((channel) => channel.platform === platform);
}

function liveLabel(liveEntry, { connectedFlag = false, bufferFallback = false } = {}) {
  if (!liveEntry && !connectedFlag) return null;
  // Token tersimpan tidak menutupi izin yang kedaluwarsa/dicabut.
  if (liveEntry?.status === 'reconnect') return { label: 'Perlu hubungkan ulang', tone: 'warn' };
  if (liveEntry?.status === 'error') return { label: 'Gagal dibaca', tone: 'error' };
  if (liveEntry?.status === 'partial') return { label: 'Sebagian terhubung', tone: 'warn' };
  if (liveEntry?.status === 'ok' || connectedFlag) return { label: 'Terhubung', tone: 'ok' };
  if (liveEntry?.status === 'not_configured') {
    return bufferFallback
      ? { label: 'Lewat Buffer', tone: 'info' }
      : { label: 'Belum terhubung', tone: 'warn' };
  }
  return null;
}

/**
 * @returns {{label: string, tone: 'ok'|'warn'|'error'|'info'} | null}
 * null berarti pakai teks cadangan dari daftar integrasi.
 */
export function integrationStatus(channelData, integrationId, { live = null, youtubeQueue = null, loggedIn = false } = {}) {
  if (integrationId === 'muse') {
    return loggedIn
      ? { label: 'Terhubung via backend', tone: 'ok' }
      : { label: 'Login untuk status langsung', tone: 'info' };
  }
  if (integrationId === 'external-ai') return null;

  if (integrationId === 'buffer') {
    const status = syncStatus(channelData, 'buffer');
    if (status === 'connected') return { label: 'Terhubung', tone: 'ok' };
    if (status === 'partial') return { label: 'Sebagian terhubung', tone: 'warn' };
    if (status === 'error') return { label: 'Gagal sinkronisasi', tone: 'error' };
    if (status === 'not_configured') return { label: 'Menunggu API key', tone: 'warn' };
    return { label: 'Belum terbaca', tone: 'info' };
  }

  if (integrationId === 'youtube') {
    if (loggedIn) {
      if (youtubeQueue?.connected || live?.youtube?.status === 'ok') {
        return { label: 'Terhubung', tone: 'ok' };
      }
      if (youtubeQueue?.status === 'reconnect') return { label: 'Perlu hubungkan ulang', tone: 'warn' };
      const fromLive = liveLabel(live?.youtube);
      if (fromLive) return fromLive;
      if (youtubeQueue) return { label: 'Belum terhubung', tone: 'warn' };
      return { label: 'Memeriksa…', tone: 'info' };
    }
    return syncStatus(channelData, 'youtube') === 'connected'
      ? { label: 'Terhubung (sinkronisasi)', tone: 'ok' }
      : { label: 'Login untuk status langsung', tone: 'info' };
  }

  if (integrationId === 'tiktok' || integrationId === 'facebook') {
    if (loggedIn) {
      const fromLive = liveLabel(live?.[integrationId], {
        connectedFlag: integrationId === 'tiktok' ? live?.tiktokConnected : live?.facebookConnected,
        bufferFallback: integrationId === 'facebook' && channelSynced(channelData, 'facebook'),
      });
      if (fromLive) return fromLive;
      return { label: 'Memeriksa…', tone: 'info' };
    }
    if (integrationId === 'facebook' && channelSynced(channelData, 'facebook')) {
      return { label: 'Lewat Buffer', tone: 'info' };
    }
    if (syncStatus(channelData, integrationId) === 'connected') {
      return { label: 'Terhubung (sinkronisasi)', tone: 'ok' };
    }
    return { label: 'Login untuk status langsung', tone: 'info' };
  }

  return null;
}
