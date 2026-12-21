import { Clapperboard, Eye, ListOrdered, RefreshCw, Users } from 'lucide-react';
const SOURCE_LABEL = {
  connected: 'Terhubung',
  partial: 'Sebagian terhubung',
  not_configured: 'Menunggu kredensial',
  error: 'Gagal sinkronisasi',
  unavailable: 'Belum tersedia',
  loading: 'Memuat',
};


export function PlatformIcon({ platform }) {
  if (platform === 'youtube' || platform === 'YouTube') return (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><rect x="2.5" y="5" width="19" height="14" rx="4"/><path d="m10 9 5 3-5 3z" fill="currentColor" stroke="none"/></svg>);
  if (platform === 'facebook' || platform === 'Facebook') return (<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M14 8h2.5V4.5H14A4.5 4.5 0 0 0 9.5 9v2H7v3.5h2.5V21H13v-6.5h2.6l.4-3.5h-3V9c0-.6.4-1 1-1Z"/></svg>);
  return (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M9 18V5l10-2v12"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="15" r="3"/></svg>);
}
const PLATFORM_LABEL = {
  youtube: 'YouTube',
  tiktok: 'TikTok',
  facebook: 'Facebook',
};

export function formatWib(value) {
  if (!value) return 'belum pernah';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'waktu tidak valid';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date).replace(':', '.') + ' WIB';
}

function number(value) {
  return Number(value || 0).toLocaleString('id-ID');
}

function metricLine(post) {
  const metrics = post.metrics ?? {};
  const parts = [];
  if (metrics.views != null) parts.push(`${number(metrics.views)} views`);
  const likes = metrics.likes ?? metrics.reactions;
  if (likes != null) parts.push(`${number(likes)} likes/reaksi`);
  if (metrics.comments != null) parts.push(`${number(metrics.comments)} komentar`);
  if (metrics.shares != null) parts.push(`${number(metrics.shares)} share`);
  return parts.join(' · ') || 'Metrik belum masuk';
}

const TIKTOK_SCOPES = 'user.info.basic,user.info.profile,user.info.stats,video.list';
const TIKTOK_REDIRECT_URI =
  'https://tahukahpikiran.github.io/3d-dashboard/tiktok-callback.html';

function tiktokAuthorizeUrl() {
  // Client key adalah pengenal publik app TikTok, aman di frontend.
  // Client secret dan token tidak pernah boleh masuk ke sini.
  const clientKey = import.meta.env.VITE_TIKTOK_CLIENT_KEY;
  if (!clientKey) return null;
  const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
  const params = new URLSearchParams({
    client_key: clientKey,
    scope: TIKTOK_SCOPES,
    response_type: 'code',
    redirect_uri: TIKTOK_REDIRECT_URI,
    state,
  });
  return `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`;
}

/**
 * Angka antrean kartu channel. YouTube dijadwalkan lewat Studio, bukan
 * Buffer, jadi scheduledCount sinkronisasi selalu 0 dan menyesatkan.
 * Sumber yang benar sama dengan menu Jadwal: antrean OAuth backend.
 * Belum login/gagal: strip, bukan 0.
 */
export function queueDisplay(channel, youtubeQueue, backendLoggedIn, queueMessage = '') {
  if (channel.platform !== 'youtube') {
    return { value: channel.scheduledCount == null ? '—' : number(channel.scheduledCount), note: '' };
  }
  if (!backendLoggedIn) {
    return { value: '—', note: 'Login di menu Data untuk antrean YouTube Studio.' };
  }
  if (queueMessage) return { value: '—', note: queueMessage };
  if (!youtubeQueue) return { value: '—', note: 'Memuat antrean YouTube Studio…' };
  if (!youtubeQueue.connected) {
    return { value: '—', note: youtubeQueue.message || 'YouTube belum terhubung. Hubungkan lewat menu Data.' };
  }
  const scheduled = youtubeQueue.scheduled?.length ?? 0;
  const drafts = youtubeQueue.drafts?.length ?? 0;
  return {
    value: number(scheduled),
    note: drafts ? `Terjadwal di Studio, plus ${number(drafts)} draft belum terjadwal.` : 'Terjadwal di YouTube Studio.',
  };
}

export function ChannelDataSummary({ channelData, loading, liveChannel, backendLoggedIn, onRefresh, youtubeQueue, queueMessage }) {
  const channels = channelData?.channels ?? [];
  const posts = [...(channelData?.posts ?? [])]
    .filter((post) => post.status === 'sent' || post.status === 'published')
    .sort((a, b) => new Date(b.publishedAt || b.dueAt || 0) - new Date(a.publishedAt || a.dueAt || 0))
    .slice(0, 12);
  const status = loading ? 'loading' : (channelData?.status ?? 'unavailable');
  const tiktokUrl = tiktokAuthorizeUrl();

  return (
    <div className="channel-data">
      <div className="channel-data-head">
        <div>
          <strong>{SOURCE_LABEL[status] ?? status}</strong>
          <span>Sinkronisasi terakhir: {formatWib(channelData?.generatedAt)}</span>
          {liveChannel?.fetchedAt ? (
            <span>Data langsung YouTube, TikTok, dan Facebook diperbarui {formatWib(liveChannel.fetchedAt)}{liveChannel.cached ? ' (cache backend, maks 10 menit)' : ''}. Antrean Buffer mengikuti sinkronisasi 4 jam.</span>
          ) : (
            <span>{backendLoggedIn
              ? 'Data langsung belum termuat. Tekan Muat ulang data untuk menarik YouTube, TikTok, dan Facebook sekarang.'
              : 'Login di menu Data untuk data YouTube, TikTok, dan Facebook yang segar. Tanpa login, angka mengikuti sinkronisasi 4 jam.'}</span>
          )}
          {liveChannel?.youtube?.status !== 'ok' && liveChannel?.youtube?.message ? <span>{liveChannel.youtube.message}</span> : null}
          {liveChannel?.tiktok?.status !== 'ok' && liveChannel?.tiktok?.message ? <span>{liveChannel.tiktok.message}</span> : null}
          {liveChannel?.facebook?.status !== 'ok' && liveChannel?.facebook?.message ? <span>{liveChannel.facebook.message}</span> : null}
        </div>
        <button className="button" type="button" onClick={onRefresh} disabled={loading}>
          <RefreshCw aria-hidden="true" /> {loading ? 'Memuat…' : 'Muat ulang data'}
        </button>
      </div>

      {tiktokUrl ? (
        <p className="empty-copy">
          Data TikTok langsung memakai izin akun pemilik channel.{' '}
          <a href={tiktokUrl}>Hubungkan TikTok</a> untuk memberi izin
          membaca profil, statistik, dan video publik.
        </p>
      ) : null}

      {channels.length ? (
        <div className="channel-grid">
          {channels.map((channel) => {
            const queue = queueDisplay(channel, youtubeQueue, backendLoggedIn, queueMessage);
            return (
            <article className="channel-card" key={`${channel.source}-${channel.id}`}>
              <header>
                <strong className="channel-title"><PlatformIcon platform={channel.platform} />{PLATFORM_LABEL[channel.platform] ?? channel.platform}</strong>
                <span>{channel.live ? 'Langsung' : channel.source === 'buffer' ? 'Buffer' : 'API langsung'}</span>
              </header>
              <p>{channel.name}</p>
              <dl>
                <div><dt className="channel-metric-label"><Users aria-hidden="true" />{channel.platform === 'youtube' ? 'Subscriber' : 'Follower'}</dt><dd>{channel.followers == null ? '—' : number(channel.followers)}</dd></div>
                <div><dt className="channel-metric-label"><Clapperboard aria-hidden="true" />Video/posting</dt><dd>{channel.postCount == null ? '—' : number(channel.postCount)}</dd></div>
                <div><dt className="channel-metric-label"><Eye aria-hidden="true" />Views 30 hari</dt><dd>{channel.metrics30d?.views == null ? '—' : number(channel.metrics30d.views)}</dd></div>
                <div><dt className="channel-metric-label"><ListOrdered aria-hidden="true" />Antrean</dt><dd>{queue.value}</dd></div>
              </dl>
              {queue.note ? <p className="channel-queue-note">{queue.note}</p> : null}
              {channel.error ? <p className="channel-error">{channel.error}</p> : null}
            </article>
            );
          })}
        </div>
      ) : (
        <p className="empty-copy">
          Belum ada angka API yang diterbitkan ke dashboard. Script sinkronisasi dan tampilan datanya sudah siap;
          kredensial channel masih perlu dipasang sebagai secret di luar frontend.
        </p>
      )}

      {posts.length ? (
        <div className="channel-posts">
          <h3>Posting terakhir dari API</h3>
          {posts.map((post) => (
            <div className="channel-post" key={`${post.source}-${post.id}`}>
              <div>
                {post.url ? (
                  <a href={post.url} target="_blank" rel="noreferrer">{post.title || 'Tanpa judul'}</a>
                ) : <strong>{post.title || 'Tanpa judul'}</strong>}
                <span className="channel-post-meta">
                  <PlatformIcon platform={post.platform} />{PLATFORM_LABEL[post.platform] ?? post.platform} · {formatWib(post.publishedAt || post.dueAt)}
                  {post.metricsUpdatedAt ? ` · metrik ${formatWib(post.metricsUpdatedAt)}` : ''}
                </span>
              </div>
              <span>{metricLine(post)}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function queueByChannel(channelData, youtubeQueue) {
  const bufferPosts = (platform) => [...(channelData?.posts ?? [])]
    .filter((post) => ['scheduled', 'draft'].includes(post.status) && post.platform === platform)
    .map((post) => ({ ...post, queueLabel: post.status === 'draft' ? 'Draft Buffer' : 'Terjadwal · Buffer' }))
    .sort((a, b) => new Date(a.dueAt || 0) - new Date(b.dueAt || 0));
  const youtubePosts = (youtubeQueue?.scheduled ?? []).map((video) => ({
    id: video.id,
    source: 'youtube-studio',
    platform: 'youtube',
    status: 'scheduled',
    title: video.title,
    url: video.url,
    dueAt: video.publishAt,
    queueLabel: 'Terjadwal · YouTube Studio',
  })).sort((a, b) => new Date(a.dueAt || 0) - new Date(b.dueAt || 0));
  return {
    youtube: youtubePosts,
    tiktok: bufferPosts('tiktok'),
    facebook: bufferPosts('facebook'),
    youtubeDrafts: youtubeQueue?.drafts ?? [],
  };
}

export function ChannelQueueList({ platform, posts, drafts = [], emptyCopy }) {
  if (!posts.length && !drafts.length) {
    return <p className="empty-copy">{emptyCopy}</p>;
  }
  return (
    <div className="channel-posts">
      {posts.map((post) => (
        <div className="channel-post" key={`${post.source}-${post.id}`}>
          <div>
            {post.url ? (
              <a href={post.url} target="_blank" rel="noreferrer">{post.title || 'Tanpa judul'}</a>
            ) : <strong>{post.title || 'Tanpa judul'}</strong>}
            <span className="channel-post-meta"><PlatformIcon platform={post.platform} />{PLATFORM_LABEL[post.platform] ?? post.platform} · {post.queueLabel}</span>
          </div>
          <span>{formatWib(post.dueAt)}</span>
        </div>
      ))}
      {drafts.length ? (
        <>
          <h3>Draft YouTube Studio</h3>
          {drafts.map((video) => (
            <div className="channel-post" key={`yt-draft-${video.id}`}>
              <div>
                <a href={video.url} target="_blank" rel="noreferrer">{video.title || 'Tanpa judul'}</a>
                <span className="channel-post-meta"><PlatformIcon platform="youtube" />YouTube · Draft {video.privacyStatus === 'unlisted' ? 'tidak publik' : 'privat'}</span>
              </div>
              <span>Belum terjadwal</span>
            </div>
          ))}
        </>
      ) : null}
      {platform === 'youtube' && !posts.length && drafts.length ? (
        <p className="empty-copy">Belum ada video YouTube yang terjadwal. Draft di atas belum dipasang jam tayangnya.</p>
      ) : null}
    </div>
  );
}

export function integrationStatus(channelData, integrationId) {
  const source = channelData?.sources?.[integrationId];
  if (!source) return null;
  return SOURCE_LABEL[source.status] ?? source.status;
}
