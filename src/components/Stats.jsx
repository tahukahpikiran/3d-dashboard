import { channelTotals } from '../adapters/channelData.js';

export default function Stats({ employees, tasks, metrics, channelData }) {
  const counts = { menunggu: 0, dikerjakan: 0, persetujuan: 0, selesai: 0, gagal: 0 };
  for (const task of tasks) counts[task.status] = (counts[task.status] ?? 0) + 1;
  const manualViews = metrics.reduce((sum, metric) => sum + Number(metric.views || 0), 0);
  const apiViews = channelTotals(channelData).views;
  const totalViews = apiViews || manualViews;
  const items = [
    ['Employee', employees.length],
    ['Tugas berjalan', counts.dikerjakan + counts.menunggu],
    ['Perlu keputusan', counts.persetujuan],
    ['Selesai', counts.selesai],
    [apiViews ? 'Views API' : 'Views tercatat', totalViews.toLocaleString('id-ID')],
  ];
  return (
    <dl className="stats" aria-label="Ringkasan dashboard">
      {items.map(([label, value]) => (
        <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
      ))}
    </dl>
  );
}
