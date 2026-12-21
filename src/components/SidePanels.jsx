import { useEffect, useState } from 'react';
import { Cable, ChevronDown, Plug, RefreshCw } from 'lucide-react';
import { ChannelQueueList, PlatformIcon, formatWib, queueByChannel } from './ChannelDataPanel.jsx';
import { integrationStatus } from '../integrationStatus.js';
import { backendReady, loginBackend, logoutBackend } from '../adapters/taskBridge.js';
import { connectFacebook, connectTikTok, connectYouTube, liveChannelStore, useLiveChannelStore } from '../adapters/liveChannel.js';

function nextScheduleIndex(schedule) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date());
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? 0);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value ?? 0);
  const now = hour * 60 + minute;
  const index = schedule.findIndex((item) => {
    const [itemHour, itemMinute] = item.time.split('.').map(Number);
    return itemHour * 60 + itemMinute > now;
  });
  // Lewat slot terakhir hari ini: slot berikutnya adalah besok.
  return index === -1 ? { index: 0, tomorrow: true } : { index, tomorrow: false };
}

export function SchedulePanel({ schedule, channelData, backendConfig, youtubeQueue, queueMessage }) {
  const [nextSlot, setNextSlot] = useState(() => nextScheduleIndex(schedule));
  const nextIndex = nextSlot.index;
  const loggedIn = backendReady(backendConfig);
  const [queueTab, setQueueTab] = useState(() => (loggedIn ? 'youtube' : 'tiktok'));
  useEffect(() => {
    const timer = setInterval(() => setNextSlot(nextScheduleIndex(schedule)), 60_000);
    return () => clearInterval(timer);
  }, [schedule]);


  const groups = [
    ['Video utama', schedule.slice(0, 3)],
    ['Part 2', schedule.slice(3)],
  ];
  const queues = queueByChannel(channelData, youtubeQueue);
  // Badge antrean jujur: belum login/belum terbaca tampil strip,
  // bukan 0 yang terbaca seolah antrean memang kosong.
  const youtubeKnown = loggedIn && !queueMessage && Boolean(youtubeQueue?.connected);
  const bufferKnown = channelData?.sources?.buffer?.status === 'connected';
  const queueTabs = [
    { id: 'youtube', label: 'YouTube', count: youtubeKnown ? queues.youtube.length : null },
    { id: 'tiktok', label: 'TikTok', count: bufferKnown ? queues.tiktok.length : null },
    { id: 'facebook', label: 'Facebook', count: bufferKnown ? queues.facebook.length : null },
  ];
  const onQueueTabKeyDown = (event) => {
    if (!['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = queueTabs.findIndex((tab) => tab.id === queueTab);
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? queueTabs.length - 1
        : (current + (event.key === 'ArrowRight' ? 1 : -1) + queueTabs.length) % queueTabs.length;
    setQueueTab(queueTabs[next].id);
    event.currentTarget.parentElement?.children[next]?.focus();
  };
  return (
    <div className="accordion-stack">
      {groups.map(([label, items], groupIndex) => (
        <details className="accordion" key={label} open={groupIndex === 0}>
          <summary>{label}</summary>
          <div className="accordion-body schedule-list">
            {items.map((item, itemIndex) => {
              const index = groupIndex * 3 + itemIndex;
              return (
                <div className={`schedule-item ${index === nextIndex ? 'next' : ''}`} key={`${item.time}-${item.label}`}>
                  <time>{item.time}</time>
                  <div><strong>{item.label}</strong><span>{item.route}</span></div>
                  {index === nextIndex ? <em>{nextSlot.tomorrow ? 'Berikutnya besok' : 'Berikutnya'}</em> : null}
                </div>
              );
            })}
          </div>
        </details>
      ))}
      <details className="accordion" open>
        <summary>Antrean dari API</summary>
        <div className="accordion-body queue-tabs">
          <div className="tab-list queue-tab-list" role="tablist" aria-label="Antrean per channel">
            {queueTabs.map(({ id, label, count }) => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`queue-tab-${id}`}
                aria-selected={queueTab === id}
                aria-controls={`queue-panel-${id}`}
                tabIndex={queueTab === id ? 0 : -1}
                className={`tab-button queue-tab-button ${queueTab === id ? 'active' : ''}`}
                onClick={() => setQueueTab(id)}
                onKeyDown={onQueueTabKeyDown}
              >
                <PlatformIcon platform={id} />
                <span className="queue-tab-label">{label}</span>
                <span className="queue-count-badge" aria-label={count == null ? 'antrean belum diketahui' : `${count} antrean`}>{count ?? '—'}</span>
              </button>
            ))}
          </div>

          {queueTab === 'youtube' ? (
            <div className="tab-panel" role="tabpanel" id="queue-panel-youtube" aria-labelledby="queue-tab-youtube">
              <p className="panel-note">Dibaca langsung dari YouTube Studio lewat OAuth, hanya tampil setelah login. Publik tidak melihat antrean ini.</p>
              {!loggedIn ? <p className="panel-note" role="status">Belum login. Login di menu Data untuk melihat antrean terjadwal YouTube Studio.</p> : null}
              {loggedIn && !youtubeQueue && !queueMessage ? <p className="panel-note" role="status">Memuat antrean YouTube Studio…</p> : null}
              {loggedIn && youtubeQueue && !youtubeQueue.connected ? <p className="panel-note" role="status">{youtubeQueue.message || 'YouTube belum terhubung. Hubungkan lewat menu Data.'}</p> : null}
              {queueMessage ? <p className="panel-note" role="status">{queueMessage}</p> : null}
              {loggedIn && youtubeQueue?.connected ? (
                <ChannelQueueList
                  platform="youtube"
                  posts={queues.youtube}
                  drafts={queues.youtubeDrafts}
                  emptyCopy="Belum ada antrean YouTube yang terbaca. Jadwal tetap di atas adalah jadwal baku channel."
                />
              ) : null}
            </div>
          ) : null}

          {queueTab === 'tiktok' ? (
            <div className="tab-panel" role="tabpanel" id="queue-panel-tiktok" aria-labelledby="queue-tab-tiktok">
              <p className="panel-note">Dibaca dari Buffer, sinkronisasi 4 jam sekali. Posting yang baru dijadwalkan bisa belum muncul sampai sinkronisasi berikutnya, dan metrik bisa terlambat sampai sekitar 24 jam.</p>
              <ChannelQueueList
                platform="tiktok"
                posts={queues.tiktok}
                emptyCopy="Belum ada antrean TikTok yang terbaca dari Buffer. Jadwal tetap di atas adalah jadwal baku channel."
              />
            </div>
          ) : null}

          {queueTab === 'facebook' ? (
            <div className="tab-panel" role="tabpanel" id="queue-panel-facebook" aria-labelledby="queue-tab-facebook">
              <p className="panel-note">Dibaca dari Buffer, sinkronisasi 4 jam sekali. Posting yang baru dijadwalkan bisa belum muncul sampai sinkronisasi berikutnya, dan metrik bisa terlambat sampai sekitar 24 jam.</p>
              <ChannelQueueList
                platform="facebook"
                posts={queues.facebook}
                emptyCopy="Belum ada antrean Facebook yang terbaca dari Buffer. Jadwal tetap di atas adalah jadwal baku channel."
              />
            </div>
          ) : null}
        </div>
      </details>

      <p className="panel-note">Semua jam memakai WIB. Video final tetap perlu persetujuanmu sebelum dijadwalkan.</p>
    </div>
  );
}

function IntegrationPanel({ integrations, channelData, live, youtubeQueue, loggedIn }) {
  return (
      <div className="integration-list">
        {integrations.map((item) => {
          const status = integrationStatus(channelData, item.id, { live, youtubeQueue, loggedIn });
          return (
            <div className="integration" key={item.id}>
              <div><strong>{item.name}</strong><p>{item.note}</p></div>
              <span className={`integration-status ${status?.tone || 'info'}`}>{status?.label ?? item.status}</span>
            </div>
          );
        })}
      </div>
  );
}

function ChannelAccordion({ id, platform, name, badge, badgeTone, open, onToggle, children }) {
  const panelId = `channel-panel-${id}`;
  return (
    <section className={`channel-accordion ${open ? 'open' : ''}`}>
      <h3 className="channel-accordion-heading">
        <button
          type="button"
          className="channel-accordion-button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={onToggle}
        >
          <span className="channel-accordion-title">
            <PlatformIcon platform={platform} />
            <span>{name}</span>
          </span>
          <span className={`channel-badge ${badgeTone}`}>{badge}</span>
          <ChevronDown className="channel-chevron" aria-hidden="true" />
        </button>
      </h3>
      {open ? (
        <div className="channel-accordion-region" id={panelId} role="region" aria-label={`Koneksi ${name}`}>
          <div className="channel-accordion-body">{children}</div>
        </div>
      ) : null}
    </section>
  );
}

function numberOrDash(value) {
  return value == null ? '—' : Number(value).toLocaleString('id-ID');
}

function BackendSettings({ config, onSave, channelData, liveState, showToast }) {
  // Data langsung + antrean dari store bersama yang sama dengan
  // Evaluasi/Jadwal; refresh di sini memperbarui tempat lain.
  const live = liveState.live;
  const youtubeQueue = liveState.queue;
  const refreshingAny = liveState.refreshing.live || liveState.refreshing.queue || liveState.refreshing.synced;
  const [url, setUrl] = useState(config?.url || '');
  const [passphrase, setPassphrase] = useState('');
  const [message, setMessage] = useState('');
  const [tiktokMessage, setTiktokMessage] = useState('');
  const [tiktokCode, setTiktokCode] = useState('');
  const [youtubeCode, setYoutubeCode] = useState('');
  const [youtubeMessage, setYoutubeMessage] = useState('');
  const [facebookCode, setFacebookCode] = useState('');
  const [facebookMessage, setFacebookMessage] = useState('');
  const [openChannel, setOpenChannel] = useState(undefined);
  const loggedIn = backendReady(config);

  const youtubeConnected = Boolean(youtubeQueue?.connected || live?.youtube?.status === 'ok');
  const tiktokConnected = Boolean(live?.tiktok?.status === 'ok' || live?.tiktokConnected);
  const facebookChannel = channelData?.channels?.find((channel) => channel.platform === 'facebook');
  const facebookConnected = Boolean(['ok', 'partial'].includes(live?.facebook?.status) || live?.facebookConnected);

  const liveChecked = Boolean(live) || liveState.liveStatus === 'error';
  const queueChecked = Boolean(youtubeQueue) || liveState.queueStatus === 'error';
  useEffect(() => {
    if (openChannel !== undefined) return;
    if (!loggedIn) { setOpenChannel(null); return; }
    if (queueChecked && !youtubeConnected) setOpenChannel('youtube');
    else if (liveChecked && !tiktokConnected) setOpenChannel('tiktok');
    else if (liveChecked && !facebookConnected) setOpenChannel('facebook');
    else if (liveChecked && queueChecked) setOpenChannel(null);
  }, [loggedIn, liveChecked, queueChecked, youtubeConnected, tiktokConnected, facebookConnected, openChannel]);

  const toggleChannel = (id) => setOpenChannel((current) => (current === id ? null : id));

  async function saveTikTokCode(event) {
    event.preventDefault();
    try {
      await connectTikTok(config, tiktokCode);
      setTiktokCode('');
      showToast?.('Kode TikTok tersimpan. TikTok terhubung ke backend.', 'success');
      liveChannelStore.refreshLive({
        force: true, announce: true,
        successMessage: 'TikTok terhubung ke backend. Data segar dimuat dari YouTube, TikTok, dan Facebook.',
      });
    } catch (error) {
      setTiktokMessage(error.message);
      showToast?.(`Kode TikTok gagal disimpan. ${error.message}`, 'error');
    }
  }
  async function saveYouTubeCode(event) {
    event.preventDefault();
    try {
      await connectYouTube(config, youtubeCode);
      setYoutubeCode('');
      showToast?.('Kode YouTube tersimpan. YouTube terhubung ke backend.', 'success');
      liveChannelStore.refreshAll({ force: true });
    } catch (error) {
      setYoutubeMessage(error.message);
      showToast?.(`Kode YouTube gagal disimpan. ${error.message}`, 'error');
    }
  }
  async function saveFacebookCode(event) {
    event.preventDefault();
    try {
      await connectFacebook(config, facebookCode);
      setFacebookCode('');
      showToast?.('Kode Facebook tersimpan. Facebook terhubung ke backend.', 'success');
      liveChannelStore.refreshLive({
        force: true, announce: true,
        successMessage: 'Facebook terhubung ke backend. Data segar dimuat dari YouTube, TikTok, dan Facebook.',
      });
    } catch (error) {
      setFacebookMessage(error.message);
      showToast?.(`Kode Facebook gagal disimpan. ${error.message}`, 'error');
    }
  }
  // Refresh per kebutuhan yang jelas: antrean YouTube saja, beda
  // dari tombol bersama Muat data segar di atas accordion.
  function loadFreshQueue() {
    liveChannelStore.refreshQueue({
      force: true, announce: true,
      successMessage: 'Antrean YouTube segar dimuat dari YouTube Studio.',
    });
  }
  async function login(event) {
    event.preventDefault();
    try {
      const next = await loginBackend(url, passphrase);
      onSave(next);
      setPassphrase('');
      setMessage('Backend terhubung. Sesi login berlaku 5 hari, tugas terkirim langsung ke Kuro.');
    } catch (error) {
      setMessage(error.message);
    }
  }
  async function logout(all) {
    onSave(await logoutBackend(config, all));
    setMessage(all ? 'Keluar dari semua perangkat. Login lagi untuk memakai backend.' : 'Sudah keluar. Login lagi untuk memakai backend.');
  }

  const youtubeBadge = !loggedIn ? 'Belum login' : youtubeConnected ? 'Terhubung' : queueChecked || liveChecked ? 'Belum terhubung' : 'Memeriksa…';
  const tiktokBadge = !loggedIn ? 'Belum login' : tiktokConnected ? 'Terhubung' : liveChecked ? 'Belum terhubung' : 'Memeriksa…';
  const facebookBadge = !loggedIn ? 'Lewat Buffer' : live?.facebook?.status === 'partial' ? 'Sebagian terhubung' : live?.facebook?.status === 'error' ? 'Gagal dibaca' : live?.facebook?.status === 'reconnect' ? 'Perlu hubungkan ulang' : facebookConnected ? 'Terhubung' : liveChecked ? 'Belum terhubung' : 'Memeriksa…';

  return (
      <div className="data-panel-body">
        {loggedIn ? (
          <p className="panel-note" role="status">
            Sesi aktif sampai {new Date(config.expiresAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}.
            Tugas terkirim langsung ke Kuro. Tugas sensitif seperti posting atau penjadwalan menunggu persetujuanmu di chat.
          </p>
        ) : (
          <>
            <p className="panel-note">Login sekali, sesi berlaku 5 hari. Kata sandi tidak disimpan di browser. Tanpa login, tugas tidak bisa dikirim dan data channel mengikuti sinkronisasi 4 jam.</p>
            <form className="task-form" onSubmit={login}>
              <label>URL Worker
                <input placeholder="https://dashboard.xxx.workers.dev" value={url} onChange={(e) => setUrl(e.target.value)} />
              </label>
              <label>Kata sandi dashboard
                <input type="password" autoComplete="current-password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} />
              </label>
              <button className="button primary wide" type="submit">Login</button>
            </form>
          </>
        )}
        {message ? <p className="panel-note" role="status">{message}</p> : null}

        {loggedIn ? (
          <div className="live-refresh-bar">
            <div>
              <strong>Data channel langsung</strong>
              <span>
                {live?.fetchedAt
                  ? `YouTube, TikTok, dan Facebook terakhir diperbarui ${formatWib(live.fetchedAt)}${live.cached ? ' (cache backend, maks 10 menit)' : ''}.`
                  : 'Satu tombol untuk YouTube, TikTok, Facebook, dan antrean YouTube Studio. Hasilnya sama di menu Evaluasi dan Jadwal.'}
              </span>
              {liveState.refreshMessage ? <span role="status">{liveState.refreshMessage}</span> : null}
            </div>
            <button
              className="button"
              type="button"
              disabled={refreshingAny}
              onClick={() => liveChannelStore.refreshAll({ force: true })}
            >
              <RefreshCw aria-hidden="true" /> {refreshingAny ? 'Memuat…' : 'Muat data segar'}
            </button>
          </div>
        ) : null}

        <div className="channel-accordions">
          <ChannelAccordion
            id="youtube" platform="youtube" name="YouTube"
            badge={youtubeBadge} badgeTone={youtubeConnected ? 'ok' : 'warn'}
            open={openChannel === 'youtube'} onToggle={() => toggleChannel('youtube')}
          >
            {loggedIn ? (
              <>
                <p className="panel-note" role="status">
                  {youtubeQueue?.connected
                    ? `Terhubung${youtubeQueue.channelTitle ? ` (${youtubeQueue.channelTitle})` : ''}, ${youtubeQueue.scheduled?.length ?? 0} video terjadwal, ${youtubeQueue.drafts?.length ?? 0} draft.`
                    : youtubeQueue?.message || live?.youtube?.message || (liveState.queueStatus === 'error' ? 'Antrean YouTube belum bisa dibaca.' : 'Memeriksa status YouTube…')}
                  {live?.youtube?.status === 'ok'
                    ? ` Subscriber ${numberOrDash(live.youtube.subscriberCount)}, ${numberOrDash(live.youtube.videoCount)} video.`
                    : ''}
                </p>
                <p className="panel-note">
                  Izin hanya membaca (youtube.readonly). Antrean terjadwal tampil di menu Jadwal
                  setelah login dan tidak masuk data publik. Hubungkan: buka halaman otorisasi,
                  masukkan Client ID OAuth Google, login akun pemilik channel, salin kode dari
                  halaman callback, lalu tempel di sini. Kode hanya berlaku sekali dan cepat kedaluwarsa.
                </p>
                <button className="button wide" type="button" onClick={loadFreshQueue} disabled={liveState.refreshing.queue}>{liveState.refreshing.queue ? 'Memuat antrean…' : 'Muat antrean YouTube segar'}</button>
                <a className="button wide" href={`${import.meta.env.BASE_URL}youtube-auth.html`} target="_blank" rel="noreferrer">
                  {youtubeConnected ? 'Hubungkan ulang YouTube' : 'Hubungkan YouTube'}
                </a>
                <form className="task-form" onSubmit={saveYouTubeCode}>
                  <label>Kode otorisasi YouTube
                    <input autoComplete="off" value={youtubeCode} onChange={(e) => setYoutubeCode(e.target.value)} />
                  </label>
                  <button className="button primary wide" type="submit" disabled={!youtubeCode.trim()}>Simpan kode</button>
                </form>
                {liveState.queueMessage ? <p className="panel-note" role="status">{liveState.queueMessage}</p> : null}
                {youtubeMessage ? <p className="panel-note" role="status">{youtubeMessage}</p> : null}
              </>
            ) : (
              <p className="panel-note">Login dulu untuk melihat antrean YouTube Studio dan menghubungkan akun channel.</p>
            )}
          </ChannelAccordion>

          <ChannelAccordion
            id="tiktok" platform="tiktok" name="TikTok"
            badge={tiktokBadge} badgeTone={tiktokConnected ? 'ok' : 'warn'}
            open={openChannel === 'tiktok'} onToggle={() => toggleChannel('tiktok')}
          >
            {loggedIn ? (
              <>
                <p className="panel-note" role="status">
                  {live?.tiktok?.status === 'ok'
                    ? `Terhubung${live.tiktok.name ? ` (${live.tiktok.name})` : ''}, follower ${numberOrDash(live.tiktok.followerCount)}, ${numberOrDash(live.tiktok.videoCount)} video, ${numberOrDash(live.tiktok.likesCount)} likes.`
                    : live?.tiktok?.message || (liveState.liveStatus === 'error' ? 'Status TikTok langsung belum bisa dibaca.' : 'Memeriksa status TikTok…')}
                </p>
                <p className="panel-note">
                  Data langsung ditarik saat diminta dan di-cache backend 10 menit.
                  Hubungkan TikTok: buka halaman otorisasi, login sebagai @tahukahpikiran,
                  salin kode otorisasi dari halaman callback, lalu tempel di sini.
                  Kode hanya berlaku sekali dan cepat kedaluwarsa.
                </p>
                <a className="button wide" href={`${import.meta.env.BASE_URL}tiktok-auth.html`} target="_blank" rel="noreferrer">
                  {tiktokConnected ? 'Hubungkan ulang TikTok' : 'Hubungkan TikTok'}
                </a>
                <form className="task-form" onSubmit={saveTikTokCode}>
                  <label>Kode otorisasi TikTok
                    <input autoComplete="off" value={tiktokCode} onChange={(e) => setTiktokCode(e.target.value)} />
                  </label>
                  <button className="button primary wide" type="submit" disabled={!tiktokCode.trim()}>Simpan kode</button>
                </form>
                {tiktokMessage ? <p className="panel-note" role="status">{tiktokMessage}</p> : null}
              </>
            ) : (
              <p className="panel-note">Login dulu untuk melihat data TikTok langsung dan menghubungkan akun channel.</p>
            )}
          </ChannelAccordion>

          <ChannelAccordion
            id="facebook" platform="facebook" name="Facebook"
            badge={facebookBadge} badgeTone={live?.facebook?.status === 'ok' ? 'ok' : loggedIn ? 'warn' : 'info'}
            open={openChannel === 'facebook'} onToggle={() => toggleChannel('facebook')}
          >
            <p className="panel-note" role="status">
              {loggedIn && ['ok', 'partial'].includes(live?.facebook?.status)
                ? `Terhubung langsung (${live.facebook.name || 'Page Tahukah Pikiran'}), follower ${numberOrDash(live.facebook.followerCount)}.${live.facebook.message ? ` ${live.facebook.message}` : ''}`
                : loggedIn && live?.facebook?.message
                  ? live.facebook.message
                  : loggedIn && liveState.liveStatus === 'error'
                    ? 'Status Facebook langsung belum bisa dibaca.'
                  : facebookChannel
                    ? `${facebookChannel.name || 'Page Tahukah Pikiran'}, ${numberOrDash(facebookChannel.postCount)} posting, ${numberOrDash(facebookChannel.scheduledCount)} antrean Buffer.`
                    : 'Data Facebook belum terbaca dari sinkronisasi Buffer.'}
              {' '}Antrean Facebook tetap lewat Buffer, sinkronisasi terakhir: {formatWib(channelData?.generatedAt)}.
            </p>
            {loggedIn ? (
              <>
                <p className="panel-note">
                  Izin hanya membaca Page dan insights, tanpa izin posting.
                  Hubungkan: buka halaman otorisasi, login profil pengelola Page
                  Tahukah Pikiran, izinkan, salin kode dari halaman callback,
                  lalu tempel di sini. Kode hanya berlaku sekali dan cepat kedaluwarsa.
                </p>
                <a className="button wide" href={`${import.meta.env.BASE_URL}facebook-auth.html`} target="_blank" rel="noreferrer">
                  {facebookConnected ? 'Hubungkan ulang Facebook' : 'Hubungkan Facebook'}
                </a>
                <form className="task-form" onSubmit={saveFacebookCode}>
                  <label>Kode otorisasi Facebook
                    <input autoComplete="off" value={facebookCode} onChange={(e) => setFacebookCode(e.target.value)} />
                  </label>
                  <button className="button primary wide" type="submit" disabled={!facebookCode.trim()}>Simpan kode</button>
                </form>
                {facebookMessage ? <p className="panel-note" role="status">{facebookMessage}</p> : null}
              </>
            ) : (
              <p className="panel-note">
                Login dulu untuk menghubungkan Page Facebook langsung. Tanpa login,
                antrean dan metrik Facebook masuk lewat Buffer dengan sinkronisasi
                4 jam, dan metrik bisa terlambat sampai sekitar 24 jam.
              </p>
            )}
          </ChannelAccordion>
        </div>

        {loggedIn ? (
          <>
            <button className="button wide" type="button" onClick={() => logout(false)}>Keluar</button>
            <button className="button wide" type="button" onClick={() => logout(true)}>Keluar dari semua perangkat</button>
          </>
        ) : null}
      </div>
  );
}

export function DataPanel({ integrations, backendConfig, onSaveBackend, showToast }) {
  const [tab, setTab] = useState('connection');
  // Sumber yang sama dengan Evaluasi/Jadwal; pemuatan awal dan
  // cache diatur App + store, bukan fetch salinan di panel ini.
  const liveState = useLiveChannelStore();
  const channelData = liveState.channelData;
  const live = liveState.live;
  const youtubeQueue = liveState.queue;
  const loggedIn = backendReady(backendConfig);

  const displayLive = live ?? (liveState.liveStatus === 'error'
    ? { youtube: { status: 'error' }, tiktok: { status: 'error' }, facebook: { status: 'error' } }
    : null);
  const syncedPlatforms = new Set((channelData?.channels ?? []).map((channel) => channel.platform));
  const connectedCount = loggedIn
    ? Number(Boolean(youtubeQueue?.connected || live?.youtube?.status === 'ok'))
      + Number(Boolean(live?.tiktok?.status === 'ok' || live?.tiktokConnected))
      + Number(Boolean(live?.facebook?.status === 'ok' || live?.facebookConnected || syncedPlatforms.has('facebook')))
    : ['youtube', 'tiktok', 'facebook'].filter((platform) => syncedPlatforms.has(platform)).length;

  const tabs = [
    { id: 'connection', label: 'Koneksi', Icon: Cable },
    { id: 'integrations', label: 'Integrasi', Icon: Plug },
  ];
  return (
    <div className="tabs">
      <dl className="data-status-strip" aria-label="Status data">
        <div>
          <dt>Backend</dt>
          <dd>{loggedIn
            ? `Sesi aktif sampai ${new Date(backendConfig.expiresAt).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).replace(':', '.')} WIB`
            : 'Belum login'}</dd>
        </div>
        <div>
          <dt>Channel terhubung</dt>
          <dd>{connectedCount} dari 3</dd>
        </div>
        <div>
          <dt>Sinkronisasi terakhir</dt>
          <dd>{formatWib(channelData?.generatedAt)}</dd>
        </div>
      </dl>
      <div className="tab-list" role="tablist" aria-label="Data">
        {tabs.map(({ id, label, Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab-button ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
            <Icon aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      {tab === 'connection' ? <div className="tab-panel" role="tabpanel">
        <BackendSettings
          config={backendConfig}
          onSave={onSaveBackend}
          channelData={channelData}
          liveState={liveState}
          showToast={showToast}
        />
      </div> : null}
      {tab === 'integrations' ? <div className="tab-panel" role="tabpanel">
        <IntegrationPanel integrations={integrations} channelData={channelData} live={displayLive} youtubeQueue={youtubeQueue} loggedIn={loggedIn} />
      </div> : null}
    </div>
  );
}
