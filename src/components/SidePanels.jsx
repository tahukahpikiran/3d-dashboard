import { useEffect, useState } from 'react';
import { UpcomingApiPosts, integrationStatus } from './ChannelDataPanel.jsx';
import { backendReady, loginBackend, logoutBackend } from '../adapters/taskBridge.js';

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

export function SchedulePanel({ schedule, channelData }) {
  const [nextIndex, setNextIndex] = useState(() => nextScheduleIndex(schedule));
  useEffect(() => {
    const timer = setInterval(() => setNextIndex(nextScheduleIndex(schedule)), 60_000);
    return () => clearInterval(timer);
  }, [schedule]);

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
      <details className="accordion">
        <summary>Antrean dari API</summary>
        <div className="accordion-body">
          <p className="panel-note">Antrean TikTok dan Facebook dibaca dari Buffer. YouTube dijadwalkan lewat YouTube Studio, jadi antreannya tidak tampil di sini dan baru terbaca setelah videonya tayang. Data disinkronkan tiap 4 jam, metrik Buffer bisa terlambat sampai sekitar 24 jam.</p>
          <UpcomingApiPosts channelData={channelData} />
        </div>
      </details>
      <p className="panel-note">Semua jam memakai WIB. Video final tetap perlu persetujuanmu sebelum dijadwalkan.</p>
    </div>
  );
}

export function IntegrationPanel({ integrations, channelData }) {
  return (
    <details className="accordion">
      <summary>Sumber data dan integrasi</summary>
      <div className="accordion-body integration-list">
        {integrations.map((item) => (
          <div className="integration" key={item.id}>
            <div><strong>{item.name}</strong><p>{item.note}</p></div>
            <span>{integrationStatus(channelData, item.id) ?? item.status}</span>
          </div>
        ))}
      </div>
    </details>
  );
}

export function BackendSettings({ config, onSave }) {
  const [url, setUrl] = useState(config?.url || '');
  const [passphrase, setPassphrase] = useState('');
  const [message, setMessage] = useState('');
  const loggedIn = backendReady(config);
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
    <details className="accordion">
      <summary>Backend realtime (Cloudflare)</summary>
      <div className="accordion-body">
        {loggedIn ? (
          <>
            <p className="panel-note" role="status">
              Sesi aktif sampai {new Date(config.expiresAt).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}.
              Tugas terkirim langsung ke Kuro. Tugas sensitif seperti posting atau penjadwalan menunggu persetujuanmu di chat.
            </p>
            <button className="button wide" type="button" onClick={() => logout(false)}>Keluar</button>
            <button className="button wide" type="button" onClick={() => logout(true)}>Keluar dari semua perangkat</button>
          </>
        ) : (
          <>
            <p className="panel-note">Login sekali, sesi berlaku 5 hari. Kata sandi tidak disimpan di browser. Tanpa backend ini, tugas dikirim lewat GitHub Issue.</p>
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
    </details>
  );
}
