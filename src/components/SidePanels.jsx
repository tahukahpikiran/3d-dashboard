import { useEffect, useState } from 'react';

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

export default function SidePanels({ schedule, integrations }) {
  const [nextIndex, setNextIndex] = useState(() => nextScheduleIndex(schedule));
  useEffect(() => {
    const timer = setInterval(() => setNextIndex(nextScheduleIndex(schedule)), 60_000);
    return () => clearInterval(timer);
  }, [schedule]);

  return (
    <div className="side-stack">
      <article className="card">
        <div className="card-heading"><div><h2>Jadwal posting WIB</h2></div></div>
        <div className="schedule-list">
          {schedule.map((item, index) => (
            <div className={`schedule-item ${index === nextIndex ? 'next' : ''}`} key={`${item.time}-${item.label}`}>
              <time>{item.time}</time>
              <div><strong>{item.label}</strong><span>{item.route}</span></div>
              {index === nextIndex ? <em>Berikutnya</em> : null}
            </div>
          ))}
        </div>
      </article>

      <article className="card">
        <div className="card-heading"><div><h2>Sumber data dan integrasi</h2></div></div>
        <div className="integration-list">
          {integrations.map((item) => (
            <div className="integration" key={item.id}>
              <div><strong>{item.name}</strong><p>{item.note}</p></div>
              <span>{item.status}</span>
            </div>
          ))}
        </div>
      </article>
    </div>
  );
}
