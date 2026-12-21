import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive, BadgeCheck, Check, Clapperboard, Cloud, Copy, ExternalLink, Film, Link2,
  ListChecks, RotateCcw, Upload, X,
} from 'lucide-react';
import { backendReady } from '../adapters/taskBridge.js';
import {
  FLOW_CLOUD_CREDIT_PER_SCENE, FLOW_CLOUD_DAILY_CREDIT_CAP, GOOGLE_FLOW_URL,
  LONGFORM_GATE_KEYS, cancelFlowCloudGenerate, decideFlowScene, decideLongformGate,
  fetchFlowScenes, latestCurrentWork, requestFlowCloudGenerate,
  requestFlowCloudPriorityBatch, saveFlowShareLink, uploadFlowClip,
} from '../adapters/production.js';
import { CurrentWorkLine } from './ActivityLogPanel.jsx';
import { extractFlowZip } from '../adapters/flowZip.js';
import { STATUS_LABEL, employeeName, formatDate, formatUpdated } from './ProductionPanel.jsx';
import { AttachmentButtons, AttachmentPreviewModal } from './ResultAttachment.jsx';

function stageEmployees(employees, stage) {
  const ids = stage.employeeIds?.length ? stage.employeeIds : [stage.employeeId];
  return ids.map((id) => employeeName(employees, id)).filter(Boolean).join(' + ');
}

function GateDecision({ episode, stage, backendConfig, onEpisodeChange, showToast }) {
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const gateLabel = stage.key === 'persetujuan_gaya' ? 'gaya' : 'final';


  async function decide(decision) {
    if (decision === 'revise' && !note.trim()) {
      showToast('Tulis catatan revisinya dulu supaya jelas yang harus diperbaiki.', 'warn');
      return;
    }
    if (decision === 'approve'
      && !confirm(`Setujui ${gateLabel} episode "${episode.title}"? Tahap berikutnya langsung jalan.`)) return;
    setBusy(true);
    try {
      const data = await decideLongformGate(backendConfig, episode.id, stage.key, decision, note.trim());
      onEpisodeChange(data.episode);
      showToast(decision === 'approve'
        ? `${stage.label} disetujui. Produksi lanjut ke tahap berikutnya.`
        : `Revisi ${stage.label.toLowerCase()} terkirim ke Kuro.`, 'success');
    } catch {
      showToast('Keputusan belum terkirim. Worker mungkin belum diperbarui, coba lagi setelah login.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="production-decision longform-gate-decision">
      <label>
        Catatan revisi (wajib bila minta revisi)
        <textarea
          value={note}
          onChange={(event) => setNote(event.target.value)}
          rows={2}
          placeholder={stage.key === 'persetujuan_gaya'
            ? 'Contoh: gerakan otak di hook masih kaku, perhalus tweening-nya'
            : 'Contoh: SFX di bab Ruminasi terlalu keras'}
        />
      </label>
      <div className="task-actions">
        <button className="button approve" type="button" disabled={busy} onClick={() => decide('approve')}>
          <Check aria-hidden="true" /> Setujui
        </button>
        <button className="button reject" type="button" disabled={busy} onClick={() => decide('revise')}>
          <RotateCcw aria-hidden="true" /> Minta revisi
        </button>
      </div>
    </div>
  );
}

function StageDetail({ episode, stage, employees, backendConfig, readOnly, onEpisodeChange, showToast, onOpenAttachment }) {
  const isGate = LONGFORM_GATE_KEYS.includes(stage.key);
  const waiting = isGate && stage.status === 'menunggu_konfirmasi';
  return (
    <li className={`longform-stage ${episode.stage === stage.key ? 'current' : ''} ${waiting ? 'gate-waiting' : ''}`}>
      <div className="longform-stage-head">
        <div>
          <strong>{stage.label}{isGate ? ' · gerbang keputusanmu' : ''}</strong>
          <small>
            {stageEmployees(employees, stage)}
            {stage.updatedAt ? ` · Diperbarui ${formatUpdated(stage.updatedAt)} WIB` : ''}
            {stage.approvedAt ? ` · Disetujui ${formatUpdated(stage.approvedAt)} WIB` : ''}
          </small>
        </div>
        <span className={`status status-${stage.status}`}>{STATUS_LABEL[stage.status] || stage.status}</span>
      </div>
      {stage.note ? <p className="longform-note">{stage.note}</p> : null}
      {stage.revisionNote ? <p className="task-result">Catatan revisi: {stage.revisionNote}</p> : null}
      <AttachmentButtons
        task={{ title: `${episode.title} · ${stage.label}`, resultAttachments: stage.attachments || [] }}
        label="Lihat lampiran"
        onOpen={(attachment, item) => onOpenAttachment({ attachment, task: item })}
      />
      {(stage.decisions || []).length ? (
        <ul className="longform-decisions" aria-label={`Riwayat keputusan ${stage.label}`}>
          {stage.decisions.map((decision, index) => (
            <li key={`${decision.at}-${index}`}>
              <BadgeCheck aria-hidden="true" />
              <span>
                {decision.decision === 'approve' ? 'Disetujui' : 'Minta revisi'}
                {decision.at ? ` · ${formatUpdated(decision.at)} WIB` : ''}
                {decision.note ? ` · ${decision.note}` : ''}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {waiting && !readOnly ? (
        <GateDecision
          episode={episode}
          stage={stage}
          backendConfig={backendConfig}
          onEpisodeChange={onEpisodeChange}
          showToast={showToast}
        />
      ) : null}
    </li>
  );
}


const FLOW_STATUS_LABEL = {
  menunggu_generate: 'Menunggu generate',
  diminta_cloud: 'Diminta generate via Kuro (cloud)',
  dikerjakan_cloud: 'Sedang digenerate Kuro (cloud)',
  terupload: 'Terupload, menunggu keputusanmu',
  disetujui: 'Disetujui',
  generate_ulang: 'Minta generate ulang',
};

function FlowSceneCard({ episode, scene, backendConfig, readOnly, showToast, onSceneChange, onOpenAttachment }) {
  const [note, setNote] = useState('');
  const [shareUrl, setShareUrl] = useState(scene.flowShareUrl || '');
  const [busy, setBusy] = useState('');
  const fileRef = useRef(null);

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} tersalin. Tempel di Google Flow.`, 'success');
    } catch {
      showToast('Salin otomatis gagal. Blok teks prompt-nya lalu salin manual.', 'warn');
    }
  }

  async function onFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || busy) return;
    if (!/\.mp4$/i.test(file.name)) {
      showToast('Klip adegan hanya boleh file MP4 hasil unduhan Google Flow.', 'warn');
      return;
    }
    if (file.size > 24 * 1024 * 1024) {
      showToast('Klip melewati 24 MB. Unduh versi 720p dari Flow lalu upload lagi.', 'warn');
      return;
    }
    setBusy('upload');
    try {
      const data = await uploadFlowClip(backendConfig, episode.id, scene.id, file);
      onSceneChange(data.scene);
      showToast(`Klip "${scene.title}" terupload. Kuro akan QC, lalu kamu putuskan Setujui atau generate ulang.`, 'success');
    } catch (error) {
      showToast(error?.status === 404
        ? 'Backend adegan Flow belum aktif. Tempel ulang Worker terbaru lalu Deploy, setelah itu upload lagi.'
        : (error?.message || 'Upload klip gagal. Coba lagi.'), 'error');
    } finally {
      setBusy('');
    }
  }

  async function saveShare() {
    if (busy || !shareUrl.trim()) return;
    setBusy('share');
    try {
      const data = await saveFlowShareLink(backendConfig, episode.id, scene.id, shareUrl.trim());
      onSceneChange(data.scene);
      showToast('Link Share Flow tercatat sebagai cadangan. Klip tetap perlu diupload agar bisa dirakit.', 'success');
    } catch (error) {
      showToast(error?.message || 'Link Share belum tersimpan.', 'error');
    } finally {
      setBusy('');
    }
  }

  async function requestCloud() {
    if (busy) return;
    if (!confirm(
      `Perintahkan Kuro generate adegan "${scene.title}" di Google Flow dari browser cloud?\n\n`
      + `Estimasi kredit: ${FLOW_CLOUD_CREDIT_PER_SCENE} kredit gratis (Veo 3.1 Lite, 8 detik). `
      + 'Tidak ada file yang diunduh ke perangkatmu; klip hasil langsung masuk slot adegan ini '
      + 'untuk kamu setujui.',
    )) return;
    setBusy('cloud');
    try {
      const data = await requestFlowCloudGenerate(backendConfig, episode.id, scene.id);
      onSceneChange(data.scene);
      showToast(
        `Perintah generate cloud terkirim untuk "${scene.title}". Kuro akan mengerjakannya dari browser cloud.`,
        'success',
      );
    } catch (error) {
      showToast(error?.status === 404
        ? 'Backend perintah cloud belum aktif. Tempel ulang Worker terbaru lalu Deploy, setelah itu coba lagi.'
        : (error?.message || 'Perintah generate cloud belum terkirim.'), 'error');
    } finally {
      setBusy('');
    }
  }

  async function cancelCloud() {
    if (busy) return;
    setBusy('cloud-cancel');
    try {
      const data = await cancelFlowCloudGenerate(backendConfig, episode.id, scene.id);
      onSceneChange(data.scene);
      showToast(`Perintah generate cloud "${scene.title}" dibatalkan sebelum Kuro mulai.`, 'success');
    } catch (error) {
      showToast(error?.message || 'Perintah belum bisa dibatalkan.', 'error');
    } finally {
      setBusy('');
    }
  }

  async function decide(decision) {
    if (busy) return;
    if (decision === 'regenerate' && !note.trim()) {
      showToast('Tulis catatan generate ulangnya dulu supaya jelas yang diperbaiki.', 'warn');
      return;
    }
    setBusy(decision);
    try {
      const data = await decideFlowScene(backendConfig, episode.id, scene.id, decision, note.trim());
      onSceneChange(data.scene);
      setNote('');
      showToast(decision === 'approve'
        ? `Adegan "${scene.title}" disetujui.`
        : `Generate ulang "${scene.title}" tercatat. Prompt bisa diperbaiki Kuro sebelum kamu generate lagi.`, 'success');
    } catch (error) {
      showToast(error?.message || 'Keputusan belum terkirim. Coba lagi setelah login.', 'error');
    } finally {
      setBusy('');
    }
  }

  return (
    <li className={`flow-scene flow-scene-${scene.status}`}>
      <div className="longform-chapter-head">
        <div>
          <strong>{scene.order}. {scene.title}</strong>
          <small>
            Target {scene.durationSeconds} detik
            {scene.priority ? ` · Prioritas hari pertama ke-${scene.priority}` : ''}
            {scene.uploadedAt ? ` · Terupload ${formatUpdated(scene.uploadedAt)} WIB` : ''}
          </small>
        </div>
        <span className={`status status-flow-${scene.status}`}>
          {FLOW_STATUS_LABEL[scene.status] || scene.status}
        </span>
      </div>
      {scene.consistencyNote ? <p className="longform-note">{scene.consistencyNote}</p> : null}
      {scene.qcNote ? <p className="task-result">Catatan QC Kuro: {scene.qcNote}</p> : null}
      {scene.userNote && scene.status === 'generate_ulang'
        ? <p className="task-result">Catatanmu: {scene.userNote}</p> : null}
      {scene.cloudRequest && ['diminta', 'dikerjakan'].includes(scene.cloudRequest.status) ? (
        <p className="task-result">
          Perintah cloud aktif sejak {formatUpdated(scene.cloudRequest.requestedAt)} WIB,
          estimasi {scene.cloudRequest.creditEstimate} kredit ({scene.cloudRequest.model}).
          {scene.cloudRequest.status === 'diminta'
            ? ' Menunggu Kuro mulai; masih bisa dibatalkan.'
            : ' Kuro sedang generate di browser cloud.'}
        </p>
      ) : null}
      {scene.cloudRequest?.status === 'gagal' && scene.cloudRequest.failureNote ? (
        <p className="task-result">Generate cloud terakhir gagal: {scene.cloudRequest.failureNote}</p>
      ) : null}
      <label className="flow-prompt-label">
        Prompt siap tempel di Google Flow
        <textarea readOnly rows={4} value={scene.prompt} onFocus={(event) => event.target.select()} />
      </label>
      {scene.negativePrompt ? (
        <label className="flow-prompt-label">
          Prompt negatif
          <textarea readOnly rows={2} value={scene.negativePrompt} onFocus={(event) => event.target.select()} />
        </label>
      ) : null}
      <div className="task-actions flow-scene-actions">
        <button className="button" type="button" onClick={() => copyText(scene.prompt, 'Prompt')}>
          <Copy aria-hidden="true" /> Salin prompt
        </button>
        {scene.negativePrompt ? (
          <button className="button" type="button" onClick={() => copyText(scene.negativePrompt, 'Prompt negatif')}>
            <Copy aria-hidden="true" /> Salin prompt negatif
          </button>
        ) : null}
        <a className="button" href={GOOGLE_FLOW_URL} target="_blank" rel="noreferrer">
          <ExternalLink aria-hidden="true" /> Buka Google Flow
        </a>
        {!readOnly && ['menunggu_generate', 'generate_ulang'].includes(scene.status) ? (
          <button className="button approve" type="button" disabled={Boolean(busy)} onClick={requestCloud}>
            <Cloud aria-hidden="true" />
            {busy === 'cloud' ? 'Mengirim perintah…' : `Generate via Kuro (cloud) · ${FLOW_CLOUD_CREDIT_PER_SCENE} kredit`}
          </button>
        ) : null}
        {!readOnly && scene.status === 'diminta_cloud' ? (
          <button className="button reject" type="button" disabled={Boolean(busy)} onClick={cancelCloud}>
            <X aria-hidden="true" /> {busy === 'cloud-cancel' ? 'Membatalkan…' : 'Batalkan perintah cloud'}
          </button>
        ) : null}
        {!readOnly ? (
          <>
            <input
              ref={fileRef}
              type="file"
              accept="video/mp4,.mp4"
              hidden
              onChange={onFile}
            />
            <button
              className="button"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => fileRef.current?.click()}
            >
              <Upload aria-hidden="true" />
              {busy === 'upload' ? 'Mengupload…' : (scene.clip ? 'Ganti klip' : 'Upload klip hasil Flow')}
            </button>
          </>
        ) : null}
      </div>
      {!readOnly ? (
        <div className="flow-share-row">
          <label>
            Link Share Flow (cadangan, opsional)
            <input
              type="url"
              value={shareUrl}
              onChange={(event) => setShareUrl(event.target.value)}
              placeholder="https://labs.google/fx/tools/flow/..."
            />
          </label>
          <button className="button" type="button" disabled={Boolean(busy) || !shareUrl.trim()} onClick={saveShare}>
            <Link2 aria-hidden="true" /> {busy === 'share' ? 'Menyimpan…' : 'Simpan link'}
          </button>
          {scene.flowShareUrl ? (
            <a className="button" href={scene.flowShareUrl} target="_blank" rel="noreferrer">
              <ExternalLink aria-hidden="true" /> Buka link Share
            </a>
          ) : null}
        </div>
      ) : null}
      {scene.clip ? (
        <AttachmentButtons
          task={{ title: `${episode.title} · ${scene.title}`, resultAttachments: [scene.clip] }}
          label="Preview klip"
          onOpen={(attachment, item) => onOpenAttachment({ attachment, task: item })}
        />
      ) : null}
      {!readOnly && scene.clip ? (
        <div className="production-decision flow-scene-decision">
          <label>
            Catatan bila minta generate ulang
            <textarea
              value={note}
              onChange={(event) => setNote(event.target.value)}
              rows={2}
              placeholder="Contoh: wajah karakter berubah di tengah klip, gerakan terlalu cepat"
            />
          </label>
          <div className="task-actions">
            <button
              className="button approve"
              type="button"
              disabled={Boolean(busy) || scene.status === 'disetujui'}
              onClick={() => decide('approve')}
            >
              <Check aria-hidden="true" /> {busy === 'approve' ? 'Menyimpan…' : 'Setujui adegan'}
            </button>
            <button
              className="button reject"
              type="button"
              disabled={Boolean(busy)}
              onClick={() => decide('regenerate')}
            >
              <RotateCcw aria-hidden="true" /> {busy === 'regenerate' ? 'Menyimpan…' : 'Minta generate ulang'}
            </button>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function FlowScenesSection({ episode, backendConfig, readOnly, showToast, onOpenAttachment }) {
  const [scenes, setScenes] = useState(null);
  const [state, setState] = useState('loading');
  const [zipClips, setZipClips] = useState(null);
  const [zipSkipped, setZipSkipped] = useState([]);
  const [pairing, setPairing] = useState({});
  const [zipBusy, setZipBusy] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const zipRef = useRef(null);

  useEffect(() => {
    let alive = true;
    setState('loading');
    setScenes(null);
    fetchFlowScenes(backendConfig, episode.id)
      .then((data) => {
        if (!alive) return;
        setScenes(Array.isArray(data?.scenes) ? data.scenes : []);
        setState('ready');
      })
      .catch((error) => {
        if (!alive) return;
        setState(error?.status === 404 ? 'waiting-deploy' : 'error');
      });
    return () => { alive = false; };
  }, [backendConfig, episode.id]);


  const waitingScenes = (scenes || []).filter(
    (scene) => ['menunggu_generate', 'generate_ulang'].includes(scene.status),
  );

  async function onZipFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || zipBusy) return;
    setZipBusy(true);
    try {
      const { clips, skipped } = await extractFlowZip(file);
      if (!clips.length) {
        showToast('Tidak ada MP4 valid di ZIP itu. Pastikan ZIP hasil Download project/collection Flow.', 'warn');
        return;
      }
      // Pasangan awal: klip urut nama file ke adegan menunggu urut
      // prioritas hari pertama lalu urutan adegan. User memeriksa dan
      // bisa mengubah pasangan sebelum apa pun diupload.
      const targets = [...waitingScenes].sort(
        (a, b) => ((a.priority || 999) - (b.priority || 999)) || (a.order - b.order),
      );
      const initial = {};
      clips.forEach((clip, index) => { initial[clip.name] = targets[index]?.id || ''; });
      setZipClips(clips);
      setZipSkipped(skipped);
      setPairing(initial);
      showToast(`${clips.length} klip MP4 terbaca dari ZIP. Periksa pasangannya, lalu konfirmasi upload.`, 'success');
    } catch (error) {
      showToast(error?.message || 'ZIP belum bisa dibaca.', 'error');
    } finally {
      setZipBusy(false);
    }
  }

  async function confirmZipUpload() {
    if (!zipClips || zipBusy) return;
    const chosen = zipClips.filter((clip) => pairing[clip.name]);
    if (!chosen.length) {
      showToast('Pilih dulu adegan tujuan minimal satu klip.', 'warn');
      return;
    }
    const sceneIds = chosen.map((clip) => pairing[clip.name]);
    if (new Set(sceneIds).size !== sceneIds.length) {
      showToast('Ada dua klip dipasangkan ke adegan yang sama. Perbaiki pasangannya dulu.', 'warn');
      return;
    }
    setZipBusy(true);
    let done = 0;
    try {
      for (const clip of chosen) {
        const data = await uploadFlowClip(backendConfig, episode.id, pairing[clip.name], clip.file);
        setScenes((current) => (current || [])
          .map((item) => (item.id === data.scene.id ? data.scene : item)));
        done += 1;
      }
      setZipClips(null);
      setPairing({});
      showToast(`${done} klip terupload ke slot adegannya. Kuro akan QC, lalu kamu putuskan per adegan.`, 'success');
    } catch (error) {
      showToast(`${done} dari ${chosen.length} klip terupload. Sisanya gagal: ${error?.message || 'coba lagi'}`, 'error');
    } finally {
      setZipBusy(false);
    }
  }

  const priorityWaiting = (scenes || []).filter(
    (scene) => scene.priority >= 1 && scene.priority <= 5
      && ['menunggu_generate', 'generate_ulang'].includes(scene.status) && !scene.clip,
  );
  const priorityActive = (scenes || []).filter(
    (scene) => scene.priority >= 1 && scene.priority <= 5
      && ['diminta_cloud', 'dikerjakan_cloud'].includes(scene.status),
  );
  const priorityCreditEstimate = Math.min(
    priorityWaiting.length * FLOW_CLOUD_CREDIT_PER_SCENE,
    FLOW_CLOUD_DAILY_CREDIT_CAP,
  );

  async function requestPriorityBatch() {
    if (cloudBusy || !priorityWaiting.length) return;
    if (!confirm(
      `Perintahkan Kuro generate ${priorityWaiting.length} adegan prioritas yang masih menunggu `
      + 'di Google Flow dari browser cloud?\n\n'
      + `Estimasi total: ${priorityCreditEstimate} kredit gratis `
      + `(Veo 3.1 Lite 8 detik = ${FLOW_CLOUD_CREDIT_PER_SCENE} kredit per adegan, `
      + `maksimal ${FLOW_CLOUD_DAILY_CREDIT_CAP} kredit perintah per hari). `
      + 'Adegan yang sudah diminta, terupload, atau disetujui tidak diperintah ulang. '
      + 'Tidak ada file yang diunduh ke perangkatmu.',
    )) return;
    setCloudBusy(true);
    try {
      const data = await requestFlowCloudPriorityBatch(backendConfig, episode.id);
      const updated = new Map((data.scenes || []).map((scene) => [scene.id, scene]));
      setScenes((current) => (current || []).map((scene) => updated.get(scene.id) || scene));
      showToast(
        `Perintah batch terkirim: ${data.scenes.length} adegan, estimasi ${data.creditEstimate} kredit. `
        + 'Kuro mengerjakannya dari browser cloud.',
        'success',
      );
    } catch (error) {
      showToast(error?.status === 404
        ? 'Backend perintah cloud belum aktif. Tempel ulang Worker terbaru lalu Deploy, setelah itu coba lagi.'
        : (error?.message || 'Perintah batch belum terkirim.'), 'error');
    } finally {
      setCloudBusy(false);
    }
  }

  const uploaded = (scenes || []).filter((scene) => scene.clip).length;
  const approved = (scenes || []).filter((scene) => scene.status === 'disetujui').length;
  const chapterTitle = (chapterId) => (episode.chapters || [])
    .find((chapter) => chapter.id === chapterId)?.title || chapterId;
  const grouped = useMemo(() => {
    const groups = [];
    for (const scene of scenes || []) {
      const last = groups[groups.length - 1];
      if (last && last.chapterId === scene.chapterId) last.scenes.push(scene);
      else groups.push({ chapterId: scene.chapterId, scenes: [scene] });
    }
    return groups;
  }, [scenes]);

  return (
    <section className="history-group history-group-videos longform-group" aria-label="Adegan Google Flow">
      <h4 className="history-group-heading">
        <Film aria-hidden="true" />
        <span>Adegan Google Flow</span>
        {scenes?.length ? (
          <span className="task-group-count">
            {uploaded}/{scenes.length} terupload · {approved}/{scenes.length} disetujui
          </span>
        ) : null}
      </h4>
      <p className="longform-note">
        Jalur serba cloud: tekan Generate via Kuro (cloud) per adegan, atau perintah batch
        prioritas di bawah. Kuro yang generate di Google Flow dari browser cloud dan memasang
        klipnya ke slot adegan ini, tanpa unduhan ke perangkatmu. Estimasi Veo 3.1 Lite
        8 detik = {FLOW_CLOUD_CREDIT_PER_SCENE} kredit gratis per adegan, maksimal
        {' '}{FLOW_CLOUD_DAILY_CREDIT_CAP} kredit perintah per hari. Jalur manual tetap ada:
        salin prompt, generate sendiri di Flow, lalu upload MP4 atau ZIP hasilnya. VO, teks
        kata penting, SFX, dan background sound dipasang Kuro saat perakitan.
      </p>
      {state === 'loading' ? <p className="empty-copy">Memuat daftar adegan Flow.</p> : null}
      {state === 'waiting-deploy' ? (
        <p className="panel-note" role="status">
          Backend adegan Flow versi terbaru belum aktif di Cloudflare. Tempel ulang Worker terbaru dari
          backend/cloudflare-worker.js lalu Deploy; setelah itu daftar adegan, upload klip,
          dan keputusan per adegan langsung bisa dipakai di sini.
        </p>
      ) : null}
      {state === 'error' ? (
        <p className="panel-note" role="status">
          Daftar adegan Flow belum bisa dibaca. Pastikan sudah login, lalu buka tab ini lagi.
        </p>
      ) : null}
      {state === 'ready' && !scenes.length ? (
        <p className="empty-copy">Paket adegan Flow episode ini belum dipasang Kuro.</p>
      ) : null}

      {state === 'ready' && scenes.length && !readOnly ? (
        <div className="flow-cloud-box">
          <p className="longform-note">
            Perintah batch serba cloud untuk adegan prioritas 1-5 yang masih menunggu generate.
            {priorityActive.length
              ? ` ${priorityActive.length} adegan prioritas sudah diminta/sedang dikerjakan dan tidak diperintah ulang.`
              : ''}
            {priorityWaiting.length
              ? ` Tersisa ${priorityWaiting.length} adegan, estimasi ${priorityCreditEstimate} kredit.`
              : ' Tidak ada adegan prioritas yang menunggu generate.'}
          </p>
          <div className="task-actions flow-scene-actions">
            <button
              className="button approve"
              type="button"
              disabled={cloudBusy || !priorityWaiting.length}
              onClick={requestPriorityBatch}
            >
              <Cloud aria-hidden="true" />
              {cloudBusy
                ? 'Mengirim perintah…'
                : `Generate ${priorityWaiting.length} prioritas hari ini via Kuro · ${priorityCreditEstimate} kredit`}
            </button>
          </div>
        </div>
      ) : null}
      {state === 'ready' && scenes.length && !readOnly ? (
        <div className="flow-zip-box">
          <p className="longform-note">
            Cara paling sedikit manual: di Google Flow pakai Download project/collection
            sekali setelah generate hari itu, lalu upload ZIP-nya di sini. Dashboard
            mengekstrak MP4-nya di browser dan memasangkannya ke adegan yang menunggu;
            kamu memeriksa pasangan itu sebelum upload berjalan. Flow tidak menyediakan
            simpan langsung ke Drive, jadi jalur ZIP ini pengganti upload satu per satu.
          </p>
          <input ref={zipRef} type="file" accept=".zip,application/zip" hidden onChange={onZipFile} />
          <div className="task-actions flow-scene-actions">
            <button className="button" type="button" disabled={zipBusy} onClick={() => zipRef.current?.click()}>
              <Archive aria-hidden="true" /> {zipBusy ? 'Memproses…' : 'Upload ZIP hasil Flow'}
            </button>
          </div>
          {zipClips ? (
            <div className="flow-zip-pairing">
              <strong>Periksa pasangan klip ke adegan</strong>
              {zipSkipped.length ? (
                <p className="panel-note">Dilewati dari ZIP: {zipSkipped.join(', ')}</p>
              ) : null}
              <ul>
                {zipClips.map((clip) => (
                  <li key={clip.name}>
                    <span>{clip.name} · {(clip.size / (1024 * 1024)).toFixed(1).replace('.', ',')} MB</span>
                    <select
                      value={pairing[clip.name] || ''}
                      onChange={(event) => setPairing((current) => ({
                        ...current, [clip.name]: event.target.value,
                      }))}
                      aria-label={`Adegan tujuan ${clip.name}`}
                    >
                      <option value="">Jangan upload klip ini</option>
                      {(scenes || []).map((scene) => (
                        <option key={scene.id} value={scene.id}>
                          {scene.order}. {scene.title} ({FLOW_STATUS_LABEL[scene.status] || scene.status})
                        </option>
                      ))}
                    </select>
                  </li>
                ))}
              </ul>
              <div className="task-actions">
                <button className="button approve" type="button" disabled={zipBusy} onClick={confirmZipUpload}>
                  <Upload aria-hidden="true" /> {zipBusy ? 'Mengupload…' : 'Konfirmasi upload pasangan ini'}
                </button>
                <button
                  className="button reject"
                  type="button"
                  disabled={zipBusy}
                  onClick={() => { setZipClips(null); setPairing({}); }}
                >
                  Batal
                </button>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      {grouped.map((group) => (
        <div key={group.chapterId} className="flow-chapter-group">
          <h5>{chapterTitle(group.chapterId)}</h5>
          <ul className="flow-scenes">
            {group.scenes.map((scene) => (
              <FlowSceneCard
                key={scene.id}
                episode={episode}
                scene={scene}
                backendConfig={backendConfig}
                readOnly={readOnly}
                showToast={showToast}
                onOpenAttachment={onOpenAttachment}
                onSceneChange={(updated) => setScenes((current) => (current || [])
                  .map((item) => (item.id === updated.id ? updated : item)))}
              />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/**
 * Papan produksi long-form: daftar semua episode (termasuk yang selesai,
 * log tidak dihapus), stepper 9 tahap, bab, lampiran tiap tahap/bab, dan
 * gerbang persetujuan gaya + konfirmasi final milik user.
 */
export default function LongFormPanel({
  episodes, loading, message, employees, backendConfig, loggedIn,
  onEpisodeChange, showToast, readOnly = false, activityEntries = [],
}) {
  const [pickedEpisodeId, setPickedEpisodeId] = useState(null);
  const [attachmentSelection, setAttachmentSelection] = useState(null);
  const sorted = useMemo(
    () => (episodes || []).filter(Boolean).slice()
      .sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)),
    [episodes],
  );
  const selected = sorted.find((episode) => episode.id === pickedEpisodeId) || sorted[0] || null;

  if (!loggedIn || !backendReady(backendConfig)) {
    return (
      <p className="panel-note" role="status">
        Login di menu Data untuk melihat papan produksi long-form dan memberi keputusan gerbang.
      </p>
    );
  }
  if (loading && !sorted.length) return <p className="empty-copy">Memuat papan long-form.</p>;
  if (!sorted.length) {
    return (
      <p className="panel-note" role="status">
        {message || 'Belum ada episode long-form yang disinkronkan Kuro.'}
      </p>
    );
  }

  return (
    <div className="longform-board">
      {message ? <p className="panel-note">{message}</p> : null}
      {sorted.length > 1 ? (
        <div className="tab-list batch-subtab-list" role="tablist" aria-label="Pilih episode long-form">
          {sorted.map((episode) => {
            const waiting = (episode.stages || []).some(
              (stage) => LONGFORM_GATE_KEYS.includes(stage.key) && stage.status === 'menunggu_konfirmasi',
            );
            return (
              <button
                key={episode.id}
                type="button"
                role="tab"
                aria-selected={selected?.id === episode.id}
                className={`tab-button queue-tab-button ${selected?.id === episode.id ? 'active' : ''}`}
                onClick={() => setPickedEpisodeId(episode.id)}
              >
                <span className="queue-tab-label">{episode.code || episode.title}</span>
                {waiting ? <span className="queue-count-badge" aria-label="menunggu keputusanmu">!</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}

      {selected ? (
        <section className="batch-summary-item longform-episode" aria-label={`Episode ${selected.title}`}>
          <header className="batch-summary-head">
            <div>
              <h3>{selected.code ? `${selected.code} · ` : ''}{selected.title}</h3>
              <p>
                {selected.targetDuration ? `Target ${selected.targetDuration}` : ''}
                {selected.airDate ? ` · Tayang ${formatDate(selected.airDate)}` : ' · Tanggal tayang belum ditentukan'}
                {selected.updatedAt ? ` · Diperbarui ${formatUpdated(selected.updatedAt)} WIB` : ''}
              </p>
            </div>
            {(selected.stages || []).some(
              (stage) => LONGFORM_GATE_KEYS.includes(stage.key) && stage.status === 'menunggu_konfirmasi',
            ) ? <span className="status status-menunggu_konfirmasi">Menunggu keputusanmu</span> : null}
          </header>
          {selected.note ? <p className="longform-episode-note">{selected.note}</p> : null}
          <CurrentWorkLine entry={latestCurrentWork(activityEntries, 'longform', selected.id)} employees={employees} />

          <ol className="batch-stepper longform-stepper">
            {(selected.stages || []).map((stage) => (
              <li key={stage.key} className={selected.stage === stage.key ? 'current' : ''}>
                <strong>{stage.label}</strong>
                <small>{stageEmployees(employees, stage)}</small>
                <span className={`status status-${stage.status}`}>{STATUS_LABEL[stage.status] || stage.status}</span>
              </li>
            ))}
          </ol>

          <section className="history-group history-group-videos longform-group" aria-label="Tahap episode">
            <h4 className="history-group-heading">
              <Clapperboard aria-hidden="true" />
              <span>Tahap episode</span>
              <span className="task-group-count" aria-label={`${(selected.stages || []).length} tahap`}>
                {(selected.stages || []).length}
              </span>
            </h4>
            <ul className="longform-stages">
              {(selected.stages || []).map((stage) => (
                <StageDetail
                  key={stage.key}
                  episode={selected}
                  stage={stage}
                  employees={employees}
                  backendConfig={backendConfig}
                  readOnly={readOnly}
                  onEpisodeChange={onEpisodeChange}
                  showToast={showToast}
                  onOpenAttachment={setAttachmentSelection}
                />
              ))}
            </ul>
          </section>

          <section className="history-group history-group-checks longform-group" aria-label="Bab episode">
            <h4 className="history-group-heading">
              <ListChecks aria-hidden="true" />
              <span>Bab episode</span>
              <span className="task-group-count" aria-label={`${(selected.chapters || []).length} bab`}>
                {(selected.chapters || []).length}
              </span>
            </h4>
            {(selected.chapters || []).length ? (
              <ul className="longform-chapters">
                {selected.chapters.map((chapter) => (
                  <li key={chapter.id}>
                    <div className="longform-chapter-head">
                      <div>
                        <strong>{chapter.title}</strong>
                        <small>
                          {chapter.timeRange || ''}
                          {chapter.keyword ? ` · Kata kunci: ${chapter.keyword}` : ''}
                        </small>
                        {chapter.note ? <small>{chapter.note}</small> : null}
                      </div>
                      <span className={`status status-${chapter.status}`}>
                        {STATUS_LABEL[chapter.status] || chapter.status}
                      </span>
                    </div>
                    <AttachmentButtons
                      task={{ title: `${selected.title} · ${chapter.title}`, resultAttachments: chapter.attachments || [] }}
                      label="Lihat lampiran"
                      onOpen={(attachment, item) => setAttachmentSelection({ attachment, task: item })}
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="empty-copy">Bab episode belum disinkronkan.</p>
            )}
          </section>

          <FlowScenesSection
            episode={selected}
            backendConfig={backendConfig}
            readOnly={readOnly}
            showToast={showToast}
            onOpenAttachment={setAttachmentSelection}
          />
        </section>
      ) : null}
      <AttachmentPreviewModal
        selection={attachmentSelection}
        backendConfig={backendConfig}
        onClose={() => setAttachmentSelection(null)}
      />
    </div>
  );
}
