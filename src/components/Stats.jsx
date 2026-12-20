export default function Stats({ employees, tasks, metrics }) {
  const counts = { menunggu: 0, dikerjakan: 0, persetujuan: 0, selesai: 0, gagal: 0 };
  for (const task of tasks) counts[task.status] = (counts[task.status] ?? 0) + 1;
  const totalViews = metrics.reduce((sum, metric) => sum + Number(metric.views || 0), 0);
  const items = [
    ['Employee aktif', employees.length, '7 peran channel'],
    ['Tugas berjalan', counts.dikerjakan + counts.menunggu, `${counts.menunggu} menunggu`],
    ['Butuh persetujuan', counts.persetujuan, 'Keputusanmu diperlukan'],
    ['Selesai', counts.selesai, `${counts.gagal} gagal`],
    ['Views tercatat', totalViews.toLocaleString('id-ID'), `${metrics.length} catatan metrik`],
  ];
  return (
    <section className="stats" aria-label="Ringkasan dashboard">
      {items.map(([label, value, note]) => (
        <article className="stat-card" key={label}>
          <span>{label}</span><strong>{value}</strong><small>{note}</small>
        </article>
      ))}
    </section>
  );
}
