import { lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Info, TriangleAlert, X, XCircle } from 'lucide-react';
import Header from './components/Header.jsx';
import OfficePanel from './components/OfficePanel.jsx';
import Modal from './components/Modal.jsx';

// Panel modal hanya tampil saat modalnya dibuka, jadi kodenya di-lazy:
// chunk panel baru diunduh saat modal pertama dibuka, bukan saat load awal.
const EmployeePanel = lazy(() => import('./components/EmployeePanel.jsx'));
const TaskBoard = lazy(() => import('./components/TaskBoard.jsx'));
const SchedulePanel = lazy(() => import('./components/SidePanels.jsx').then((module) => ({ default: module.SchedulePanel })));
const DataPanel = lazy(() => import('./components/SidePanels.jsx').then((module) => ({ default: module.DataPanel })));
const EvaluationPanel = lazy(() => import('./components/EvaluationPanel.jsx'));
import { employees, integrations, schedule } from './data/employees.js';
import { createId, loadState, saveState } from './store.js';
import { fetchChannelData } from './adapters/channelData.js';
import { fetchLiveChannel, fetchWorkSchedules, fetchYouTubeQueue, mergeLiveChannelData } from './adapters/liveChannel.js';
import { activityLabelByEmployee, deriveActivityLog, fetchActivity, fetchActivitySummary, fetchBatches, fetchLongform, isGateManagedTask, mergeActivityLog, pendingConfirmationCount, pendingLongformGateCount } from './adapters/production.js';
import { windowBatches, windowSchedules } from './batchSelection.js';
import { backendReady, decideBackendTask, fetchBackendTasks, fetchRemoteTasks, loadBackendConfig, postBackendTask, saveBackendConfig } from './adapters/taskBridge.js';

function employeeStatus(tasks, employeeId, routineStatuses = []) {
  const statuses = [
    ...tasks.filter((task) => task.employeeId === employeeId).map((task) => task.status),
    ...routineStatuses,
  ];
  for (const status of ['gagal', 'persetujuan', 'dikerjakan', 'menunggu']) {
    if (statuses.includes(status)) return status;
  }
  return 'siap';
}

/** Status pekerjaan rutin yang ikut memengaruhi perilaku 3D employee. */
function routineBehaviorStatuses(routine) {
  const statuses = [];
  for (const item of [...routine.schedules, ...routine.stages, ...(routine.longformStages || [])]) {
    if (item.status === 'bermasalah' || item.status === 'revisi') statuses.push('gagal');
    else if (item.status === 'dikerjakan') statuses.push('dikerjakan');
  }
  return statuses;
}

const TOAST_ICON = { success: CheckCircle2, error: XCircle, warn: TriangleAlert, info: Info };

/**
 * Notifikasi status. Memakai popover manual agar berada di top layer
 * yang sama dengan dialog modal; toast biasa tertutup panel employee
 * dan modal karena dialog selalu di atas z-index berapa pun.
 */
function Toast({ toast, onDismiss }) {
  const ref = useRef(null);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    try {
      if (toast && !element.matches(':popover-open')) element.showPopover();
      if (!toast && element.matches(':popover-open')) element.hidePopover();
    } catch { /* browser lama: toast tetap tampil lewat CSS */ }
  }, [toast]);
  const Icon = TOAST_ICON[toast?.tone] || Info;
  return (
    <div
      ref={ref}
      popover="manual"
      className={`toast toast-${toast?.tone || 'info'} ${toast ? 'show' : ''}`}
      role={toast?.tone === 'error' ? 'alert' : 'status'}
      aria-live={toast?.tone === 'error' ? 'assertive' : 'polite'}
    >
      {toast ? (
        <>
          <Icon className="toast-icon" aria-hidden="true" />
          <span className="toast-message">{toast.message}</span>
          <button type="button" className="toast-close" onClick={onDismiss} aria-label="Tutup notifikasi">
            <X aria-hidden="true" />
          </button>
        </>
      ) : null}
    </div>
  );
}

export default function App() {
  const [state, setState] = useState(loadState);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(employees[0].id);
  const [activeModal, setActiveModal] = useState(null);
  const [toast, setToast] = useState(null);
  const [channelData, setChannelData] = useState(null);
  const [channelDataLoading, setChannelDataLoading] = useState(true);
  const [remoteTasks, setRemoteTasks] = useState([]);
  const [liveChannel, setLiveChannel] = useState(null);
  const [youtubeQueue, setYoutubeQueue] = useState(null);
  const [queueMessage, setQueueMessage] = useState('');
  const [liveLoading, setLiveLoading] = useState(false);
  const [backendConfig, setBackendConfig] = useState(loadBackendConfig);
  const [batches, setBatches] = useState([]);
  const [longformEpisodes, setLongformEpisodes] = useState([]);
  const [longformMessage, setLongformMessage] = useState('');
  const [workSchedules, setWorkSchedules] = useState([]);
  const [activityEntries, setActivityEntries] = useState([]);
  const [activityBackendActive, setActivityBackendActive] = useState(false);
  const [activitySummary, setActivitySummary] = useState({});
  const [routineLoading, setRoutineLoading] = useState(false);
  const [routineMessage, setRoutineMessage] = useState('');
  const [motionEnabled, setMotionEnabled] = useState(() => {
    // Pilihan manual tersimpan menang; tanpa pilihan, hormati
    // prefers-reduced-motion sebagai default awal Gerak Mati.
    try {
      const saved = localStorage.getItem('tahukah-office-motion');
      if (saved === 'on' || saved === 'off') return saved === 'on';
    } catch { /* abaikan */ }
    try { return !window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return true; }
  });
  const toastTimer = useRef(null);
  const backendConnected = Boolean(import.meta.env.VITE_API_BASE_URL?.trim());

  useEffect(() => { saveState(state); }, [state]);
  // Hanya pilihan manual yang disimpan, supaya default dari
  // prefers-reduced-motion tidak membeku jadi pilihan tersimpan.
  const toggleMotion = useCallback(() => {
    setMotionEnabled((value) => {
      try { localStorage.setItem('tahukah-office-motion', value ? 'off' : 'on'); } catch { /* abaikan */ }
      return !value;
    });
  }, []);

  const loadChannelData = useCallback(async () => {
    setChannelDataLoading(true);
    try {
      setChannelData(await fetchChannelData());
    } catch (error) {
      setChannelData({ status: 'error', generatedAt: null, sources: {}, channels: [], posts: [], message: error.message });
    } finally {
      setChannelDataLoading(false);
    }
  }, []);

  useEffect(() => { loadChannelData(); }, [loadChannelData]);
  const loadLiveChannel = useCallback(async (force = false) => {
    if (!backendReady(backendConfig)) return;
    setLiveLoading(true);
    try {
      setLiveChannel(await fetchLiveChannel(backendConfig, { force }));
    } catch (error) {
      if (force) {
        showToast(error.status === 429
          ? `Data segar baru saja dimuat. Coba lagi dalam ${error.retryAfterSeconds || 120} detik.`
          : 'Data langsung belum bisa dimuat. Menampilkan data sinkronisasi terakhir.', 'warn');
      }
    } finally {
      setLiveLoading(false);
    }
  }, [backendConfig]);
  useEffect(() => {
    if (activeModal === 'evaluation') loadLiveChannel(false);
  }, [activeModal, loadLiveChannel]);
  // Antrean YouTube Studio satu sumber untuk Jadwal, Evaluasi, dan Data.
  const loadYouTubeQueue = useCallback(async (force = false) => {
    if (!backendReady(backendConfig)) { setYoutubeQueue(null); setQueueMessage(''); return; }
    try {
      setYoutubeQueue(await fetchYouTubeQueue(backendConfig, { force }));
      setQueueMessage('');
    } catch {
      setQueueMessage('Antrean YouTube belum bisa dibaca. Worker mungkin belum diperbarui.');
    }
  }, [backendConfig]);
  useEffect(() => {
    if (!backendReady(backendConfig)) { setYoutubeQueue(null); setQueueMessage(''); return; }
    if (['schedule', 'evaluation', 'data'].includes(activeModal)) loadYouTubeQueue(false);
  }, [activeModal, backendConfig, loadYouTubeQueue]);
  const mergedChannelData = useMemo(
    () => mergeLiveChannelData(channelData, liveChannel),
    [channelData, liveChannel],
  );
  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    async function refresh() {
      if (inFlight) return;
      inFlight = true;
      try {
        const tasks = backendReady(backendConfig)
          ? await fetchBackendTasks(backendConfig)
          : await fetchRemoteTasks();
        if (!cancelled) setRemoteTasks(tasks);
      } catch { /* backend belum siap, pertahankan data terakhir */ } finally {
        inFlight = false;
      }
    }
    refresh();
    const base = backendReady(backendConfig) ? 5000 : 60000;
    // Polling berhenti saat tab tersembunyi; begitu terlihat lagi,
    // data langsung disegarkan sekali.
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, base);
    const onVisible = () => {
      if (document.visibilityState === 'visible') refresh();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { cancelled = true; clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [backendConfig]);
  const routineInFlightRef = useRef(null);
  const loadRoutine = useCallback(async () => {
    if (!backendReady(backendConfig)) { setBatches([]); setWorkSchedules([]); setLongformEpisodes([]); setLongformMessage(''); setActivityEntries([]); setActivityBackendActive(false); setActivitySummary({}); return; }
    // Satu polling rutin pada satu waktu untuk sesi yang sama; sesi
    // berganti di tengah jalan menunggu giliran berikutnya selesai.
    const flightKey = `${backendConfig.url}|${backendConfig.token}`;
    if (routineInFlightRef.current) {
      if (routineInFlightRef.current.key === flightKey) return;
      await routineInFlightRef.current.promise.catch(() => {});
      if (routineInFlightRef.current?.key === flightKey) return;
    }
    let releaseFlight;
    const flight = { key: flightKey, promise: new Promise((resolve) => { releaseFlight = resolve; }) };
    routineInFlightRef.current = flight;
    try {
    setRoutineLoading(true);
    const [batchResult, scheduleResult, longformResult, summaryResult] = await Promise.allSettled([
      fetchBatches(backendConfig),
      fetchWorkSchedules(backendConfig),
      fetchLongform(backendConfig),
      // Ringkasan label karakter ikut polling rutin 30 detik yang
      // sudah ada; payload kecil, tanpa interval baru.
      fetchActivitySummary(backendConfig),
    ]);
    if (summaryResult.status === 'fulfilled') {
      setActivitySummary(summaryResult.value?.summary || {});
      setActivityBackendActive(true);
    }
    if (batchResult.status === 'fulfilled') {
      setBatches(Array.isArray(batchResult.value?.batches) ? batchResult.value.batches : []);
    }
    if (scheduleResult.status === 'fulfilled') {
      setWorkSchedules(Array.isArray(scheduleResult.value?.schedules) ? scheduleResult.value.schedules : []);
    }
    if (longformResult.status === 'fulfilled') {
      setLongformEpisodes(Array.isArray(longformResult.value?.episodes) ? longformResult.value.episodes : []);
      setLongformMessage('');
    } else {
      setLongformMessage('Papan long-form belum bisa dibaca. Worker mungkin belum diperbarui.');
    }
    setRoutineMessage(batchResult.status === 'rejected' || scheduleResult.status === 'rejected'
      ? 'Pekerjaan rutin belum bisa dibaca. Worker mungkin belum diperbarui.'
      : '');
    setRoutineLoading(false);
    } finally {
      if (routineInFlightRef.current === flight) routineInFlightRef.current = null;
      releaseFlight();
    }
  }, [backendConfig]);
  useEffect(() => {
    loadRoutine();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadRoutine();
    }, 30000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') loadRoutine();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onVisible); };
  }, [loadRoutine]);
  useEffect(() => {
    if (activeModal === 'tasks' || activeModal === 'employee' || activeModal === 'evaluation') loadRoutine();
  }, [activeModal, loadRoutine]);
  // Log backend hanya diambil saat tab Log (panel karakter) atau tab
  // Log proses (modal Tugas) terbuka, bukan polling global. Di luar itu
  // dashboard memakai log turunan dari data yang sudah ada.
  const loadActivity = useCallback(async (employeeId = '') => {
    if (!backendReady(backendConfig)) return;
    try {
      const data = await fetchActivity(backendConfig, { limit: 100, employeeId });
      const entries = Array.isArray(data?.entries) ? data.entries : [];
      setActivityEntries((current) => {
        const byId = new Map(current.map((entry) => [entry.id, entry]));
        for (const entry of entries) byId.set(entry.id, entry);
        return [...byId.values()].slice(-200);
      });
      setActivityBackendActive(true);
    } catch {
      setActivityBackendActive(false);
    }
  }, [backendConfig]);
  const allTasks = useMemo(() => {
    const remoteIds = new Set(remoteTasks.map((task) => task.id));
    return [...remoteTasks.map((task) => ({ ...task, source: 'kuro' })),
      ...state.tasks.filter((task) => !remoteIds.has(task.id))];
  }, [remoteTasks, state.tasks]);
  const mergedActivity = useMemo(
    () => mergeActivityLog(activityEntries, deriveActivityLog({
      tasks: allTasks, batches, episodes: longformEpisodes, schedules: workSchedules,
    })),
    [activityEntries, allTasks, batches, longformEpisodes, workSchedules],
  );
  const activityLabels = useMemo(
    () => activityLabelByEmployee(mergedActivity, activitySummary),
    [mergedActivity, activitySummary],
  );
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const showToast = useCallback((message, tone = 'info') => {
    setToast({ message, tone, key: Date.now() });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), tone === 'error' ? 7000 : 5000);
  }, []);
  const dismissToast = useCallback(() => {
    clearTimeout(toastTimer.current);
    setToast(null);
  }, []);

  const selectedEmployee = employees.find((employee) => employee.id === selectedEmployeeId) ?? employees[0];
  // Tahap batch dan jadwal kerja di tab Tugas employee dibatasi
  // jendela dua batch yang sama dengan sub-tab Batch (periode ini +
  // berikutnya) agar batch lama tidak menumpuk; jadwal bermasalah
  // periode lama tetap tampil. Badge dock dan status 3D mengikuti
  // hasil saringan ini. Konfirmasi final tidak disaring jendela ini.
  const routineByEmployee = useMemo(() => Object.fromEntries(employees.map((employee) => [employee.id, {
    schedules: windowSchedules(workSchedules, batches)
      .filter((item) => item.employeeId === employee.id),
    stages: windowBatches(batches).flatMap((batch) => (batch.stages || [])
      .filter((stage) => stage.employeeId === employee.id)
      .map((stage) => ({ ...stage, batchId: batch.id, batchLabel: batch.label }))),
    // Tahap long-form aktif milik employee ini (termasuk Laras sebagai
    // produser dan pekerja terkait). Tahap menunggu di masa depan dan
    // episode yang sudah selesai dievaluasi tidak menumpuk di tab Tugas.
    longformStages: longformEpisodes.flatMap((episode) => {
      const stages = episode.stages || [];
      if (stages.find((stage) => stage.key === 'evaluasi')?.status === 'selesai') return [];
      return stages
        .filter((stage) => (stage.employeeIds?.length ? stage.employeeIds : [stage.employeeId]).includes(employee.id))
        .filter((stage) => stage.status !== 'menunggu' || episode.stage === stage.key)
        .map((stage) => ({ ...stage, episodeId: episode.id, episodeTitle: episode.title }));
    }),
    loggedIn: backendReady(backendConfig),
    loading: routineLoading,
    message: routineMessage,
  }])), [workSchedules, batches, longformEpisodes, backendConfig, routineLoading, routineMessage]);
  const routineCountByEmployee = useMemo(() => Object.fromEntries(employees.map((employee) => {
    const routine = routineByEmployee[employee.id];
    const active = [...routine.schedules, ...routine.stages, ...(routine.longformStages || [])]
      .filter((item) => !['selesai', 'terjadwal', 'tayang'].includes(item.status)).length;
    return [employee.id, active];
  })), [routineByEmployee]);
  const statusByEmployee = useMemo(
    () => Object.fromEntries(employees.map((employee) => [
      employee.id,
      employeeStatus(allTasks, employee.id, routineBehaviorStatuses(routineByEmployee[employee.id])),
    ])),
    [allTasks, routineByEmployee],
  );
  const activeCount = allTasks.filter((task) => ['menunggu', 'dikerjakan'].includes(task.status)).length;
  const approvalCount = allTasks.filter(
    (task) => task.status === 'persetujuan' && !isGateManagedTask(task, longformEpisodes),
  ).length;
  const productionCount = pendingConfirmationCount(batches) + pendingLongformGateCount(longformEpisodes);

  const updateTask = useCallback((taskId, changes) => {
    setState((current) => ({
      ...current,
      tasks: current.tasks.map((task) => task.id === taskId
        ? { ...task, ...changes, updatedAt: new Date().toISOString() }
        : task),
    }));
  }, []);


  async function decideTask(task, decision) {
    const label = decision === 'approve' ? 'Setujui' : 'Tolak';
    if (!confirm(`${label} tugas "${task.title}"?`)) return;
    if ((task.source === 'kuro' || task.source === 'remote') && !backendReady(backendConfig)) {
      // Tugas backend tidak bisa diputuskan lokal; jangan tampilkan
      // sukses palsu saat sesi kedaluwarsa/belum login.
      showToast('Sesi login kedaluwarsa. Login lagi di menu Data untuk memutuskan tugas backend ini.', 'error');
      return;
    }
    if ((task.source === 'kuro' || task.source === 'remote') && backendReady(backendConfig)) {
      try {
        const data = await decideBackendTask(backendConfig, task.id, decision);
        setRemoteTasks((current) => current.map((item) => (item.id === task.id ? data.task : item)));
        showToast(decision === 'approve'
          ? 'Tugas disetujui. Kuro akan mengerjakannya.'
          : 'Tugas ditolak dari dashboard.', 'success');
      } catch {
        showToast('Keputusan belum terkirim. Worker mungkin belum diperbarui, coba lagi setelah login.', 'error');
      }
      return;
    }
    updateTask(task.id, decision === 'approve'
      ? { status: 'menunggu', result: 'Disetujui dari dashboard.' }
      : { status: 'gagal', result: 'Ditolak dari dashboard.' });
    showToast(decision === 'approve' ? 'Tugas disetujui.' : 'Tugas ditolak dari dashboard.', 'success');
  }

  function openEmployee(employeeId) {
    setSelectedEmployeeId(employeeId);
    setActiveModal('employee');
  }

  async function createTask({ title, instruction, priority }) {
    if (!backendReady(backendConfig)) {
      showToast('Login dulu di menu Data untuk memberi tugas.', 'warn');
      return false;
    }
    const task = {
      id: createId('task'),
      employeeId: selectedEmployee.id,
      title,
      instruction,
      priority,
      status: 'menunggu',
      result: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    setState((current) => ({ ...current, tasks: [...current.tasks, task] }));
    try {
      const data = await postBackendTask(backendConfig, task);
      if (data?.task?.gateManaged || data?.task?.longformEpisodeId) {
        updateTask(task.id, { gateManaged: true, longformEpisodeId: data.task.longformEpisodeId });
        showToast(`Tugas terkirim ke ${selectedEmployee.name}. Keputusannya cukup di gerbang Long-form, tidak ada persetujuan kedua.`, 'success');
      } else if (data?.task?.status === 'persetujuan' || data?.task?.sensitive) {
        updateTask(task.id, { status: 'persetujuan' });
        showToast(`Tugas terkirim ke ${selectedEmployee.name}, menunggu persetujuanmu di Papan tugas.`, 'warn');
      } else {
        showToast(`Tugas terkirim ke ${selectedEmployee.name}. Kuro akan mengerjakannya.`, 'success');
      }
      return true;
    } catch (error) {
      updateTask(task.id, { status: 'gagal', result: 'Backend tidak terjangkau. Coba lagi setelah login.' });
      showToast(`Tugas gagal terkirim ke ${selectedEmployee.name}. ${error.message || 'Backend tidak terjangkau.'}`, 'error');
      return false;
    }
  }


  const closeModal = () => setActiveModal(null);

  return (
    <div className="app-shell">
      <Header activeCount={activeCount} approvalCount={approvalCount} productionCount={productionCount} motionEnabled={motionEnabled} onToggleMotion={toggleMotion} onOpen={setActiveModal} />
      <main className="office-page">
        <OfficePanel
          employees={employees}
          selectedEmployeeId={selectedEmployeeId}
          statusByEmployee={statusByEmployee}
          activityLabelByEmployee={activityLabels}
          routineCountByEmployee={routineCountByEmployee}
          motionEnabled={motionEnabled}
          focusedEmployeeId={activeModal === 'employee' ? selectedEmployeeId : null}
          onSelect={openEmployee}
        />
      </main>

      <Modal
        open={activeModal === 'employee'}
        title={selectedEmployee.name}
        description={`${selectedEmployee.role} · ${selectedEmployee.division}`}
        onClose={closeModal}
        side="right"
      >
        <EmployeePanel
          employee={selectedEmployee}
          status={statusByEmployee[selectedEmployee.id]}
          tasks={allTasks.filter((task) => task.employeeId === selectedEmployee.id)}
          routine={routineByEmployee[selectedEmployee.id]}
          backendConfig={backendConfig}
          employees={employees}
          activityEntries={mergedActivity}
          activityBackendActive={activityBackendActive}
          onLoadActivity={loadActivity}
          onCreateTask={createTask}
        />
      </Modal>

      <Modal
        open={activeModal === 'tasks'}
        title="Tugas"
        description="Ringkasan batch, konfirmasi video final, papan long-form, log proses, dan antrean tugas."
        onClose={closeModal}
        wide
      >
        <TaskBoard
          tasks={allTasks}
          employees={employees}
          batches={batches}
          batchesLoading={routineLoading}
          batchesMessage={routineMessage}
          longformEpisodes={longformEpisodes}
          longformMessage={longformMessage}
          activityEntries={mergedActivity}
          activityBackendActive={activityBackendActive}
          onLoadActivity={loadActivity}
          backendConfig={backendConfig}
          loggedIn={backendReady(backendConfig)}
          onBatchChange={(batch) => setBatches((current) => current.map((item) => (item.id === batch.id ? batch : item)))}
          onLongformEpisodeChange={(episode) => setLongformEpisodes((current) => current.map((item) => (item.id === episode.id ? episode : item)))}
          showToast={showToast}
          onStatusChange={(taskId, status) => updateTask(taskId, { status })}
          onApprove={(task) => decideTask(task, 'approve')}
          onReject={(task) => decideTask(task, 'reject')}
          onDelete={(taskId) => {
            if (confirm('Hapus tugas ini dari dashboard?')) {
              setState((current) => ({ ...current, tasks: current.tasks.filter((task) => task.id !== taskId) }));
            }
          }}
        />
      </Modal>


      <Modal
        open={activeModal === 'schedule'}
        title="Jadwal posting"
        description="Enam slot tayang Tahukah Pikiran setiap hari."
        onClose={closeModal}
      >
        <SchedulePanel schedule={schedule} channelData={channelData} backendConfig={backendConfig} youtubeQueue={youtubeQueue} queueMessage={queueMessage} />
      </Modal>

      <Modal
        open={activeModal === 'evaluation'}
        title="Evaluasi"
        description="Data API channel dan catatan manual untuk pembanding."
        onClose={closeModal}
        wide
      >
        <EvaluationPanel
          channelData={mergedChannelData}
          channelDataLoading={channelDataLoading || liveLoading}
          liveChannel={liveChannel}
          backendLoggedIn={backendReady(backendConfig)}
          onRefreshChannelData={() => { loadChannelData(); loadLiveChannel(true); loadYouTubeQueue(true); }}
          youtubeQueue={youtubeQueue}
          queueMessage={queueMessage}
          batches={batches}
          longformEpisodes={longformEpisodes}
          longformMessage={longformMessage}
          backendConfig={backendConfig}
          showToast={showToast}
          workSchedules={workSchedules}
          employees={employees}
          routineLoading={routineLoading}
          routineMessage={routineMessage}
          metrics={state.metrics}
          onCreateMetric={(metric) => {
            setState((current) => ({
              ...current,
              metrics: [...current.metrics, { ...metric, id: createId('metric'), createdAt: new Date().toISOString() }],
            }));
            showToast('Metrik tersimpan.', 'success');
          }}
          onDeleteMetric={(metricId) => {
            if (confirm('Hapus catatan metrik ini?')) {
              setState((current) => ({ ...current, metrics: current.metrics.filter((metric) => metric.id !== metricId) }));
            }
          }}
        />
      </Modal>

      <Modal
        open={activeModal === 'data'}
        title="Data"
        description={channelData?.generatedAt ? 'Data channel dibaca dari hasil sinkronisasi API.' : 'Login untuk data channel langsung dari backend.'}
        onClose={closeModal}
        wide
      >
        <DataPanel
          channelData={channelData}
          integrations={integrations}
          backendConfig={backendConfig}
          youtubeQueue={youtubeQueue}
          setYoutubeQueue={setYoutubeQueue}
          showToast={showToast}
          onSaveBackend={(config) => { saveBackendConfig(config); setBackendConfig(config); }}
        />
      </Modal>

      <Toast toast={toast} onDismiss={dismissToast} />
    </div>
  );
}
