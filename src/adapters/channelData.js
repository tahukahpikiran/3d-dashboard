/**
 * Data channel dibaca dari file JSON hasil sinkronisasi server/GitHub Actions.
 * Kredensial API tidak pernah masuk ke frontend; script sinkronisasi berjalan
 * di luar browser dan hanya menerbitkan angka yang memang boleh ditampilkan.
 */
export async function fetchChannelData() {
  const configured = import.meta.env.VITE_CHANNEL_DATA_URL?.trim();
  const url = configured || `${import.meta.env.BASE_URL}channel-data.json`;
  const response = await fetch(url, { cache: 'no-store' });
  if (!response.ok) {
    return {
      schemaVersion: 1,
      status: 'unavailable',
      generatedAt: null,
      sources: {},
      channels: [],
      posts: [],
      message: `Data channel belum tersedia (${response.status}).`,
    };
  }
  const data = await response.json();
  if (!data || !Array.isArray(data.channels) || !Array.isArray(data.posts)) {
    throw new Error('Format channel-data.json tidak valid.');
  }
  return data;
}

export function channelTotals(channelData) {
  const posts = channelData?.posts ?? [];
  const sent = posts.filter((post) => post.status === 'sent' || post.status === 'published');
  return sent.reduce((acc, post) => {
    acc.views += Number(post.metrics?.views || 0);
    acc.likes += Number(post.metrics?.likes || post.metrics?.reactions || 0);
    acc.comments += Number(post.metrics?.comments || 0);
    acc.shares += Number(post.metrics?.shares || 0);
    return acc;
  }, { views: 0, likes: 0, comments: 0, shares: 0, posts: sent.length });
}
