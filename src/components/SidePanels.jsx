import { useEffect, useState } from 'react';
import { LayoutDashboard, Plug, Server } from 'lucide-react';
import Stats from './Stats.jsx';
import { UpcomingApiPosts, integrationStatus } from './ChannelDataPanel.jsx';
import { backendReady, loginBackend, logoutBackend } from '../adapters/taskBridge.js';
import { connectTikTok, connectYouTube, fetchLiveChannel, fetchYouTubeQueue } from '../adapters/liveChannel.js';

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
  return index === -1 ? 0 : index;
}

export function SchedulePanel({ schedule, channelData, backendConfig }) {
  const [nextIndex, setNextIndex] = useState(() => nextScheduleIndex(schedule));
  const [youtubeQueue, setYoutubeQueue] = useState(null);
  const [queueMessage, setQueueMessage] = useState('');
  const loggedIn = backendReady(backendConfig);
  useEffect(() => {
    const timer = setInterval(() => setNextIndex(nextScheduleIndex(schedule)), 60_000);
    return () => clearInterval(timer);
  }, [schedule]);
  useEffect(() => {
    if (!loggedIn) return;
    let cancelled = false;
    fetchYouTubeQueue(backendConfig)
      .then((data) => { if (!cancelled) setYoutubeQueue(data); })
      .catch(() => { if (!cancelled) setQueueMessage('Antrean YouTube belum bisa dibaca. Worker mungkin belum diperbarui.'); });
    return () => { cancelled = true; };
  }, [backendConfig, loggedIn]);

  const groups = [
    ['Video utama', schedule.slice(0, 3)],
    ['Part 2', schedule.slice(3)],
  ];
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
                  {index === nextIndex ? <em>Berikutnya</em> : null}
                </div>
              );
            })}
          </div>
        </details>
      ))}
      <details className="accordion" open>
        <summary>Antrean dari API</summary>
        <div className="accordion-body">
          <p className="panel-note">Antrean TikTok dan Facebook dibaca dari Buffer (sinkronisasi 4 jam, metrik bisa terlambat sampai sekitar 24 jam). Antrean YouTube dibaca langsung dari YouTube Studio lewat OAuth dan hanya tampil setelah login; tanpa login, publik tidak melihatnya.</p>
          {!loggedIn ? <p className="panel-note" role="status">Login di menu Data untuk melihat antrean terjadwal YouTube Studio. Antrean Buffer tetap tampil di bawah.</p> : null}
          {loggedIn && youtubeQueue && !youtubeQueue.connected ? <p className="panel-note" role="status">{youtubeQueue.message || 'YouTube belum terhubung. Hubungkan lewat menu Data.'}</p> : null}
          {queueMessage ? <p className="panel-note" role="status">{queueMessage}</p> : null}
          <UpcomingApiPosts channelData={channelData} youtubeQueue={youtubeQueue} />
        </div>
      </details>
      <p className="panel-note">Semua jam memakai WIB. Video final tetap perlu persetujuanmu sebelum dijadwalkan.</p>
    </div>
  );
}

function IntegrationPanel({ integrations, channelData }) {
  return (
      <div className="integration-list">
        {integrations.map((item) => (
          <div className="integration" key={item.id}>
            <div><strong>{item.name}</strong><p>{item.note}</p></div>
            <span>{integrationStatus(channelData, item.id) ?? item.status}</span>
          </div>
        ))}
      </div>
  );
}

function BackendSettings({ config, onSave }) {
  const [url, setUrl] = useState(config?.url || '');
  const [passphrase, setPassphrase] = useState('');
  const [message, setMessage] = useState('');
  const [live, setLive] = useState(null);
  const [liveMessage, setLiveMessage] = useState('');
  const [tiktokCode, setTiktokCode] = useState('');
  const [youtubeCode, setYoutubeCode] = useState('');
  const [youtubeQueue, setYoutubeQueue] = useState(null);
  const [youtubeMessage, setYoutubeMessage] = useState('');
  const loggedIn = backendReady(config);
  useEffect(() => {
    if (!loggedIn) return;
    let cancelled = false;
    fetchLiveChannel(config)
      .then((data) => { if (!cancelled) setLive(data); })
      .catch(() => { if (!cancelled) setLiveMessage('Status data langsung belum bisa dibaca. Worker mungkin belum diperbarui.'); });
    fetchYouTubeQueue(config)
      .then((data) => { if (!cancelled) setYoutubeQueue(data); })
      .catch(() => { if (!cancelled) setYoutubeMessage('Status antrean YouTube belum bisa dibaca. Worker mungkin belum diperbarui.'); });
    return () => { cancelled = true; };
  }, [config, loggedIn]);
  async function loadFresh() {
    try {
      setLive(await fetchLiveChannel(config, { force: true }));
      setLiveMessage('Data segar dimuat dari YouTube dan TikTok.');
    } catch (error) {
      setLiveMessage(error.status === 429
        ? `Baru saja dimuat. Coba lagi dalam ${error.retryAfterSeconds || 120} detik.`
        : error.message);
    }
  }
  async function saveTikTokCode(event) {
    event.preventDefault();
    try {
      await connectTikTok(config, tiktokCode);
      setTiktokCode('');
      setLiveMessage('TikTok terhubung ke backend. Memuat data segar…');
      setLive(await fetchLiveChannel(config, { force: true }).catch(() => null));
    } catch (error) {
      setLiveMessage(error.message);
    }
  }
  async function saveYouTubeCode(event) {
    event.preventDefault();
    try {
      await connectYouTube(config, youtubeCode);
      setYoutubeCode('');
      setYoutubeMessage('YouTube terhubung ke backend. Memuat antrean terjadwal…');
      setYoutubeQueue(await fetchYouTubeQueue(config, { force: true }).catch(() => null));
    } catch (error) {
      setYoutubeMessage(error.message);
    }
  }
  async function loadFreshQueue() {
    try {
      setYoutubeQueue(await fetchYouTubeQueue(config, { force: true }));
      setYoutubeMessage('Antrean YouTube segar dimuat dari YouTube Studio.');
    } catch (error) {
      setYoutubeMessage(error.status === 429
        ? `Baru saja dimuat. Coba lagi dalam ${error.retryAfterSeconds || 120} detik.`
        : error.message);
    }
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
  return (
      <div className="data-panel-body">
        {loggedIn ? (
          <>
            <p className="panel-note" role="status">
              Sesi aktif sampai {new Date(config.expiresAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}.
              Tugas terkirim langsung ke Kuro. Tugas sensitif seperti posting atau penjadwalan menunggu persetujuanmu di chat.
            </p>
            <h3>Data channel langsung</h3>
            <p className="panel-note" role="status">
              YouTube: {live?.youtube?.status === 'ok' ? 'terhubung' : live?.youtube?.message || 'memeriksa…'}<br />
              TikTok: {live?.tiktok?.status === 'ok' ? 'terhubung' : live?.tiktok?.message || 'memeriksa…'}
            </p>
            <p className="panel-note">
              Data langsung ditarik saat diminta dan di-cache backend 10 menit.
              Buffer dan Facebook tetap sinkronisasi 4 jam karena kuota Buffer Free.
            </p>
            <button className="button wide" type="button" onClick={loadFresh}>Muat data segar</button>
            <p className="panel-note">
              Hubungkan TikTok: buka halaman otorisasi, login sebagai @tahukahpikiran,
              salin kode otorisasi dari halaman callback, lalu tempel di sini.
              Kode hanya berlaku sekali dan cepat kedaluwarsa.
            </p>
            <a className="button wide" href={`${import.meta.env.BASE_URL}tiktok-auth.html`} target="_blank" rel="noreferrer">Hubungkan TikTok</a>
            <form className="task-form" onSubmit={saveTikTokCode}>
              <label>Kode otorisasi TikTok
                <input autoComplete="off" value={tiktokCode} onChange={(e) => setTiktokCode(e.target.value)} />
              </label>
              <button className="button primary wide" type="submit" disabled={!tiktokCode.trim()}>Simpan kode</button>
            </form>
            {liveMessage ? <p className="panel-note" role="status">{liveMessage}</p> : null}
            <h3>Antrean YouTube Studio</h3>
            <p className="panel-note" role="status">
              YouTube OAuth: {youtubeQueue?.connected
                ? `terhubung${youtubeQueue.channelTitle ? ` (${youtubeQueue.channelTitle})` : ''}, ${youtubeQueue.scheduled?.length ?? 0} video terjadwal, ${youtubeQueue.drafts?.length ?? 0} draft.`
                : youtubeQueue?.message || 'memeriksa…'}
            </p>
            <p className="panel-note">
              Izin hanya membaca (youtube.readonly). Antrean terjadwal tampil di menu Jadwal
              setelah login dan tidak masuk data publik. Hubungkan: buka halaman otorisasi,
              masukkan Client ID OAuth Google, login akun pemilik channel, salin kode dari
              halaman callback, lalu tempel di sini. Kode hanya berlaku sekali dan cepat kedaluwarsa.
            </p>
            <a className="button wide" href={`${import.meta.env.BASE_URL}youtube-auth.html`} target="_blank" rel="noreferrer">Hubungkan YouTube</a>
            <form className="task-form" onSubmit={saveYouTubeCode}>
              <label>Kode otorisasi YouTube
                <input autoComplete="off" value={youtubeCode} onChange={(e) => setYoutubeCode(e.target.value)} />
              </label>
              <button className="button primary wide" type="submit" disabled={!youtubeCode.trim()}>Simpan kode</button>
            </form>
            <button className="button wide" type="button" onClick={loadFreshQueue}>Muat antrean segar</button>
            {youtubeMessage ? <p className="panel-note" role="status">{youtubeMessage}</p> : null}
            <button className="button wide" type="button" onClick={() => logout(false)}>Keluar</button>
            <button className="button wide" type="button" onClick={() => logout(true)}>Keluar dari semua perangkat</button>
          </>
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
      </div>
  );
}

export function DataPanel({ employees, tasks, metrics, channelData, integrations, backendConfig, onSaveBackend }) {
  const [tab, setTab] = useState('backend');
  const tabs = [
    { id: 'backend', label: 'Backend realtime', Icon: Server },
    { id: 'summary', label: 'Ringkasan', Icon: LayoutDashboard },
    { id: 'integrations', label: 'Integrasi', Icon: Plug },
  ];
  return (
    <div className="tabs">
      <div className="tab-list" role="tablist" aria-label="Data">
        {tabs.map(({ id, label, Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab-button ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
            <Icon aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      {tab === 'backend' ? <div className="tab-panel" role="tabpanel">
        <BackendSettings config={backendConfig} onSave={onSaveBackend} />
      </div> : null}
      {tab === 'summary' ? <div className="tab-panel" role="tabpanel">
        <Stats employees={employees} tasks={tasks} metrics={metrics} channelData={channelData} />
      </div> : null}
      {tab === 'integrations' ? <div className="tab-panel" role="tabpanel">
        <IntegrationPanel integrations={integrations} channelData={channelData} />
      </div> : null}
    </div>
  );
}
