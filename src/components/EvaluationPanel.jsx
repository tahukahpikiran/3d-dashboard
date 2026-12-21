import { BarChart3, Clapperboard, Eye, Heart, History, MessageCircle, NotebookPen, Save, Trash2, TrendingUp, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ChannelDataSummary, PlatformIcon } from './ChannelDataPanel.jsx';
import ProcessHistory from './ProcessHistory.jsx';
import LongFormPanel from './LongFormPanel.jsx';

const initialForm = { title: '', platform: 'YouTube', kind: 'Utama', views: 0, likes: 0, comments: 0, shares: 0 };

export default function EvaluationPanel({ channelData, channelDataLoading, liveChannel, backendLoggedIn, refreshMessage, onRefreshChannelData, youtubeQueue, queueMessage, metrics, onCreateMetric, onDeleteMetric, batches, longformEpisodes, longformMessage, backendConfig, showToast, workSchedules, employees, routineLoading, routineMessage }) {
  const [form, setForm] = useState(initialForm);
  const [tab, setTab] = useState('api');
  const [historyTab, setHistoryTab] = useState('batch');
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

  const tabs = [
    { id: 'api', label: 'Data channel API', Icon: BarChart3 },
    { id: 'summary', label: 'Ringkasan manual', Icon: TrendingUp },
    { id: 'record', label: 'Catat metrik', Icon: NotebookPen },
    { id: 'history', label: 'Riwayat', Icon: History },
  ];
  return (
    <div className="tabs">
      <div className="tab-list" role="tablist" aria-label="Evaluasi">
        {tabs.map(({ id, label, Icon }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={`tab-button ${tab === id ? 'active' : ''}`} onClick={() => setTab(id)}>
            <Icon aria-hidden="true" />{label}
          </button>
        ))}
      </div>
      {tab === 'api' ? <div className="tab-panel" role="tabpanel">
          <ChannelDataSummary channelData={channelData} loading={channelDataLoading} liveChannel={liveChannel} backendLoggedIn={backendLoggedIn} refreshMessage={refreshMessage} onRefresh={onRefreshChannelData} youtubeQueue={youtubeQueue} queueMessage={queueMessage} />
      </div> : null}
      {tab === 'summary' ? <div className="tab-panel" role="tabpanel">
          {metrics.length ? (
            <dl className="metric-summary">
              <div><dt className="metric-label"><Eye aria-hidden="true" />Total views</dt><dd>{totals.views.toLocaleString('id-ID')}</dd></div>
              <div><dt className="metric-label"><TrendingUp aria-hidden="true" />Engagement rate</dt><dd>{engagement.toFixed(2)}%</dd></div>
              <div><dt className="metric-label"><Trophy aria-hidden="true" />Views terbanyak</dt><dd>{best.title}<small>{best.platform} · {Number(best.views).toLocaleString('id-ID')} views</small></dd></div>
            </dl>
          ) : <p className="empty-copy">Belum ada metrik. Isi catatan pertama dari angka yang kamu lihat di platform.</p>}
      </div> : null}
      {tab === 'record' ? <div className="tab-panel" role="tabpanel">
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
            <button className="button primary" type="submit"><Save aria-hidden="true" />Simpan metrik</button>
          </form>
      </div> : null}
      {tab === 'history' ? <div className="tab-panel" role="tabpanel">
          <div className="tab-list history-subtab-list" role="tablist" aria-label="Riwayat">
            <button type="button" role="tab" aria-selected={historyTab === 'batch'} className={`tab-button queue-tab-button ${historyTab === 'batch' ? 'active' : ''}`} onClick={() => setHistoryTab('batch')}>
              <Clapperboard aria-hidden="true" /><span className="queue-tab-label">Riwayat batch</span>
            </button>
            <button type="button" role="tab" aria-selected={historyTab === 'longform'} className={`tab-button queue-tab-button ${historyTab === 'longform' ? 'active' : ''}`} onClick={() => setHistoryTab('longform')}>
              <Clapperboard aria-hidden="true" /><span className="queue-tab-label">Riwayat long-form</span>
            </button>
            <button type="button" role="tab" aria-selected={historyTab === 'metric'} className={`tab-button queue-tab-button ${historyTab === 'metric' ? 'active' : ''}`} onClick={() => setHistoryTab('metric')}>
              <History aria-hidden="true" /><span className="queue-tab-label">Riwayat metrik ({metrics.length})</span>
            </button>
          </div>
          {historyTab === 'longform' ? (
            <LongFormPanel
              episodes={longformEpisodes}
              loading={routineLoading}
              message={longformMessage}
              employees={employees}
              backendConfig={backendConfig}
              loggedIn={backendLoggedIn}
              onEpisodeChange={() => {}}
              showToast={showToast}
              readOnly
            />
          ) : historyTab === 'batch' ? (
            <ProcessHistory
              batches={batches}
              schedules={workSchedules}
              employees={employees}
              loggedIn={backendLoggedIn}
              loading={routineLoading}
              message={routineMessage}
            />
          ) : (
          <div className="metric-list">
          {metrics.length ? metrics.slice().reverse().slice(0, 12).map((metric) => (
            <div className="metric-row" key={metric.id}>
              <div><strong>{metric.title}</strong><span className="channel-post-meta"><PlatformIcon platform={metric.platform} />{metric.platform} · {metric.kind}</span></div>
              <div className="metric-numbers">
                <span className="metric-number"><Eye aria-hidden="true" />{Number(metric.views).toLocaleString('id-ID')} views</span>
                <span className="metric-number"><Heart aria-hidden="true" />{Number(metric.likes).toLocaleString('id-ID')} likes</span>
                <span className="metric-number"><MessageCircle aria-hidden="true" />{Number(metric.comments).toLocaleString('id-ID')} komentar</span>
              </div>
              <button type="button" className="icon-button" aria-label={`Hapus metrik ${metric.title}`} onClick={() => onDeleteMetric(metric.id)}><Trash2 aria-hidden="true" /></button>
            </div>
          )) : <p className="empty-copy">Riwayat metrik masih kosong.</p>}
          </div>
          )}
      </div> : null}
    </div>
  );
}
