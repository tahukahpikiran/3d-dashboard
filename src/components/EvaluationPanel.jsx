import { useMemo, useState } from 'react';

const initialForm = { title: '', platform: 'YouTube', kind: 'Utama', views: 0, likes: 0, comments: 0, shares: 0 };

export default function EvaluationPanel({ metrics, onCreateMetric, onDeleteMetric }) {
  const [form, setForm] = useState(initialForm);
  const totals = useMemo(() => metrics.reduce((acc, metric) => {
    acc.views += Number(metric.views || 0);
    acc.likes += Number(metric.likes || 0);
    acc.comments += Number(metric.comments || 0);
    acc.shares += Number(metric.shares || 0);
    return acc;
  }, { views: 0, likes: 0, comments: 0, shares: 0 }), [metrics]);
  const engagement = totals.views ? ((totals.likes + totals.comments + totals.shares) / totals.views) * 100 : 0;
  const best = [...metrics].sort((a, b) => Number(b.views) - Number(a.views))[0];
  const update = (field) => (event) => setForm((current) => ({
    ...current,
    [field]: ['views', 'likes', 'comments', 'shares'].includes(field) ? Number(event.target.value) : event.target.value,
  }));

  function submit(event) {
    event.preventDefault();
    if (!form.title.trim()) return;
    onCreateMetric({ ...form, title: form.title.trim() });
    setForm(initialForm);
  }

  return (
    <section className="card evaluation-card">
      <div className="card-heading">
        <div><h2>Evaluasi performa</h2></div>
        <p className="hint">Data manual sampai API platform terhubung melalui backend.</p>
      </div>
      <div className="evaluation-grid">
        <form className="metric-form" onSubmit={submit}>
          <label>Judul video<input required placeholder="Contoh: H23 Konformitas Asch" value={form.title} onChange={update('title')} /></label>
          <label>Platform
            <select value={form.platform} onChange={update('platform')}>
              <option>YouTube</option><option>TikTok</option><option>Facebook</option>
            </select>
          </label>
          <label>Jenis
            <select value={form.kind} onChange={update('kind')}>
              <option>Utama</option><option>Part 2</option><option>Long-form</option>
            </select>
          </label>
          <label>Views<input type="number" min="0" required value={form.views} onChange={update('views')} /></label>
          <label>Likes<input type="number" min="0" required value={form.likes} onChange={update('likes')} /></label>
          <label>Komentar<input type="number" min="0" required value={form.comments} onChange={update('comments')} /></label>
          <label>Share/save<input type="number" min="0" required value={form.shares} onChange={update('shares')} /></label>
          <button className="button primary" type="submit">Simpan metrik</button>
        </form>
        <div>
          <div className="metric-summary">
            {metrics.length ? (
              <>
                <div><span>Total views</span><strong>{totals.views.toLocaleString('id-ID')}</strong></div>
                <div><span>Engagement rate</span><strong>{engagement.toFixed(2)}%</strong></div>
                <div><span>Terbaik saat ini</span><strong>{best.title}</strong><small>{best.platform} · {Number(best.views).toLocaleString('id-ID')} views</small></div>
              </>
            ) : <p className="empty-copy">Belum ada metrik. Catatan pertama akan menjadi dasar evaluasi, tanpa angka karangan.</p>}
          </div>
          <div className="metric-list">
            {metrics.slice().reverse().slice(0, 8).map((metric) => (
              <div className="metric-row" key={metric.id}>
                <div><strong>{metric.title}</strong><span>{metric.platform} · {metric.kind}</span></div>
                <div className="metric-numbers">
                  <span>{Number(metric.views).toLocaleString('id-ID')} views</span>
                  <span>{Number(metric.likes).toLocaleString('id-ID')} likes</span>
                  <span>{Number(metric.comments).toLocaleString('id-ID')} komentar</span>
                </div>
                <button type="button" className="icon-button" aria-label="Hapus metrik" onClick={() => onDeleteMetric(metric.id)}>×</button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
