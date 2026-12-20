import { useEffect, useState } from 'react';
import { UpcomingApiPosts, integrationStatus } from './ChannelDataPanel.jsx';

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
