const SOURCE_LABEL = {
  connected: 'Terhubung',
  partial: 'Sebagian terhubung',
  not_configured: 'Menunggu kredensial',
  error: 'Gagal sinkronisasi',
  unavailable: 'Belum tersedia',
  loading: 'Memuat',
};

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

export function ChannelDataSummary({ channelData, loading, onRefresh }) {
  const channels = channelData?.channels ?? [];
  const posts = [...(channelData?.posts ?? [])]
    .filter((post) => post.status === 'sent' || post.status === 'published')
    .sort((a, b) => new Date(b.publishedAt || b.dueAt || 0) - new Date(a.publishedAt || a.dueAt || 0))
    .slice(0, 12);
  const status = loading ? 'loading' : (channelData?.status ?? 'unavailable');

  return (
    <div className="channel-data">
      <div className="channel-data-head">
        <div>
          <strong>{SOURCE_LABEL[status] ?? status}</strong>
          <span>Sinkronisasi terakhir: {formatWib(channelData?.generatedAt)}</span>
        </div>
        <button className="button" type="button" onClick={onRefresh} disabled={loading}>
          {loading ? 'Memuat…' : 'Muat ulang data'}
        </button>
      </div>

      {channels.length ? (
        <div className="channel-grid">
          {channels.map((channel) => (
            <article className="channel-card" key={`${channel.source}-${channel.id}`}>
              <header>
                <strong>{PLATFORM_LABEL[channel.platform] ?? channel.platform}</strong>
                <span>{channel.source === 'buffer' ? 'Buffer' : 'API langsung'}</span>
              </header>
              <p>{channel.name}</p>
              <dl>
                <div><dt>{channel.platform === 'youtube' ? 'Subscriber' : 'Follower'}</dt><dd>{channel.followers == null ? '—' : number(channel.followers)}</dd></div>
                <div><dt>Video/posting</dt><dd>{channel.postCount == null ? '—' : number(channel.postCount)}</dd></div>
                <div><dt>Views 30 hari</dt><dd>{channel.metrics30d?.views == null ? '—' : number(channel.metrics30d.views)}</dd></div>
                <div><dt>Antrean</dt><dd>{number(channel.scheduledCount)}</dd></div>
              </dl>
              {channel.error ? <p className="channel-error">{channel.error}</p> : null}
            </article>
          ))}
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
                <span>
                  {PLATFORM_LABEL[post.platform] ?? post.platform} · {formatWib(post.publishedAt || post.dueAt)}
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

export function UpcomingApiPosts({ channelData }) {
  const posts = [...(channelData?.posts ?? [])]
    .filter((post) => ['scheduled', 'draft'].includes(post.status))
    .sort((a, b) => new Date(a.dueAt || 0) - new Date(b.dueAt || 0))
    .slice(0, 18);

  if (!posts.length) {
    return <p className="empty-copy">Belum ada antrean API yang terbaca. Jadwal tetap di atas adalah jadwal baku channel.</p>;
  }

  return (
    <div className="channel-posts">
      {posts.map((post) => (
        <div className="channel-post" key={`${post.source}-${post.id}`}>
          <div>
            <strong>{post.title || 'Tanpa judul'}</strong>
            <span>{PLATFORM_LABEL[post.platform] ?? post.platform} · {post.status === 'draft' ? 'Draft' : 'Terjadwal'}</span>
          </div>
          <span>{formatWib(post.dueAt)}</span>
        </div>
      ))}
    </div>
  );
}

export function integrationStatus(channelData, integrationId) {
  const source = channelData?.sources?.[integrationId];
  if (!source) return null;
  return SOURCE_LABEL[source.status] ?? source.status;
}
