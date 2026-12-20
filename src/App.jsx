import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Header from './components/Header.jsx';
import OfficePanel from './components/OfficePanel.jsx';
import EmployeePanel from './components/EmployeePanel.jsx';
import TaskBoard from './components/TaskBoard.jsx';
import { DataPanel, SchedulePanel } from './components/SidePanels.jsx';
import EvaluationPanel from './components/EvaluationPanel.jsx';
import ProductionPanel from './components/ProductionPanel.jsx';
import Modal from './components/Modal.jsx';
import { employees, integrations, schedule } from './data/employees.js';
import { createId, loadState, saveState } from './store.js';
import { fetchChannelData } from './adapters/channelData.js';
import { fetchLiveChannel, mergeLiveChannelData } from './adapters/liveChannel.js';
import { fetchBatches, pendingConfirmationCount } from './adapters/production.js';
import { backendReady, decideBackendTask, fetchBackendTasks, fetchRemoteTasks, loadBackendConfig, postBackendTask, saveBackendConfig } from './adapters/taskBridge.js';

function employeeStatus(tasks, employeeId) {
  const statuses = tasks.filter((task) => task.employeeId === employeeId).map((task) => task.status);
  for (const status of ['gagal', 'persetujuan', 'dikerjakan', 'menunggu']) {
    if (statuses.includes(status)) return status;
  }
  return 'siap';
}

export default function App() {
  const [state, setState] = useState(loadState);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState(employees[0].id);
  const [activeModal, setActiveModal] = useState(null);
  const [toast, setToast] = useState('');
  const [channelData, setChannelData] = useState(null);
  const [channelDataLoading, setChannelDataLoading] = useState(true);
  const [remoteTasks, setRemoteTasks] = useState([]);
  const [liveChannel, setLiveChannel] = useState(null);
  const [liveLoading, setLiveLoading] = useState(false);
  const [backendConfig, setBackendConfig] = useState(loadBackendConfig);
  const [batches, setBatches] = useState([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [batchesMessage, setBatchesMessage] = useState('');
  const [motionEnabled, setMotionEnabled] = useState(() => {
    try { return localStorage.getItem('tahukah-office-motion') !== 'off'; } catch { return true; }
  });
  const toastTimer = useRef(null);
  const backendConnected = Boolean(import.meta.env.VITE_API_BASE_URL?.trim());

  useEffect(() => { saveState(state); }, [state]);
  useEffect(() => {
    try { localStorage.setItem('tahukah-office-motion', motionEnabled ? 'on' : 'off'); } catch { /* abaikan */ }
  }, [motionEnabled]);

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
          : 'Data langsung belum bisa dimuat. Menampilkan data sinkronisasi terakhir.');
      }
    } finally {
      setLiveLoading(false);
    }
  }, [backendConfig]);
  useEffect(() => {
    if (activeModal === 'evaluation') loadLiveChannel(false);
  }, [activeModal, loadLiveChannel]);
  const mergedChannelData = useMemo(
    () => mergeLiveChannelData(channelData, liveChannel),
    [channelData, liveChannel],
  );
  useEffect(() => {
    let cancelled = false;
    async function refresh() {
      try {
        const tasks = backendReady(backendConfig)
          ? await fetchBackendTasks(backendConfig)
          : await fetchRemoteTasks();
        if (!cancelled) setRemoteTasks(tasks);
      } catch { /* backend belum siap, pertahankan data terakhir */ }
    }
    refresh();
    let timer;
    function schedule() {
      clearInterval(timer);
      const base = backendReady(backendConfig) ? 5000 : 60000;
      timer = setInterval(refresh, document.visibilityState === 'hidden' ? Math.max(base, 30000) : base);
    }
    schedule();
    document.addEventListener('visibilitychange', schedule);
    return () => { cancelled = true; clearInterval(timer); document.removeEventListener('visibilitychange', schedule); };
  }, [backendConfig]);
  const loadBatches = useCallback(async () => {
    if (!backendReady(backendConfig)) { setBatches([]); return; }
    setBatchesLoading(true);
    try {
      const data = await fetchBatches(backendConfig);
      setBatches(Array.isArray(data?.batches) ? data.batches : []);
      setBatchesMessage('');
    } catch {
      setBatchesMessage('Papan produksi belum bisa dibaca. Worker mungkin belum diperbarui.');
    } finally {
      setBatchesLoading(false);
    }
  }, [backendConfig]);
  useEffect(() => {
    loadBatches();
    const timer = setInterval(loadBatches, 30000);
    return () => clearInterval(timer);
  }, [loadBatches]);
  useEffect(() => {
    if (activeModal === 'production') loadBatches();
  }, [activeModal, loadBatches]);
  const allTasks = useMemo(() => {
    const remoteIds = new Set(remoteTasks.map((task) => task.id));
    return [...remoteTasks.map((task) => ({ ...task, source: 'kuro' })),
      ...state.tasks.filter((task) => !remoteIds.has(task.id))];
  }, [remoteTasks, state.tasks]);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const showToast = useCallback((message) => {
    setToast(message);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(''), 3200);
  }, []);

  const selectedEmployee = employees.find((employee) => employee.id === selectedEmployeeId) ?? employees[0];
  const statusByEmployee = useMemo(
    () => Object.fromEntries(employees.map((employee) => [employee.id, employeeStatus(allTasks, employee.id)])),
    [allTasks],
  );
  const activeCount = allTasks.filter((task) => ['menunggu', 'dikerjakan'].includes(task.status)).length;
  const approvalCount = allTasks.filter((task) => task.status === 'persetujuan').length;
  const productionCount = pendingConfirmationCount(batches);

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
    if (task.source === 'kuro' && backendReady(backendConfig)) {
      try {
        const data = await decideBackendTask(backendConfig, task.id, decision);
        setRemoteTasks((current) => current.map((item) => (item.id === task.id ? data.task : item)));
        showToast(decision === 'approve'
          ? 'Tugas disetujui. Kuro akan mengerjakannya.'
          : 'Tugas ditolak dari dashboard.');
      } catch {
        showToast('Keputusan belum terkirim. Worker mungkin belum diperbarui, coba lagi setelah login.');
      }
      return;
    }
    updateTask(task.id, decision === 'approve'
      ? { status: 'menunggu', result: 'Disetujui dari dashboard.' }
      : { status: 'gagal', result: 'Ditolak dari dashboard.' });
    showToast(decision === 'approve' ? 'Tugas disetujui.' : 'Tugas ditolak dari dashboard.');
  }

  function openEmployee(employeeId) {
    setSelectedEmployeeId(employeeId);
    setActiveModal('employee');
  }

  async function createTask({ title, instruction, priority }) {
    if (!backendReady(backendConfig)) {
      showToast('Login dulu di menu Data untuk memberi tugas.');
      return;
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
      await postBackendTask(backendConfig, task);
      showToast(`Tugas terkirim ke Kuro untuk ${selectedEmployee.name}.`);
    } catch {
      updateTask(task.id, { status: 'gagal', result: 'Backend tidak terjangkau. Coba lagi setelah login.' });
      showToast('Backend tidak terjangkau. Tugas ditandai gagal, coba lagi setelah login.');
    }
  }


  const closeModal = () => setActiveModal(null);

  return (
    <div className="app-shell">
      <Header activeCount={activeCount} approvalCount={approvalCount} productionCount={productionCount} motionEnabled={motionEnabled} onToggleMotion={() => setMotionEnabled((value) => !value)} onOpen={setActiveModal} />
      <main className="office-page">
        <OfficePanel
          employees={employees}
          selectedEmployeeId={selectedEmployeeId}
          statusByEmployee={statusByEmployee}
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
          onCreateTask={createTask}
        />
      </Modal>

      <Modal
        open={activeModal === 'tasks'}
        title="Tugas"
        description="Antrean produksi dan keputusan persetujuan."
        onClose={closeModal}
        wide
      >
        <TaskBoard
          tasks={allTasks}
          employees={employees}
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
        open={activeModal === 'production'}
        title="Produksi"
        description="Papan proses batch 5 hari, dari naskah sampai evaluasi. Konfirmasi akhir video final di sini."
        onClose={closeModal}
        wide
      >
        <ProductionPanel
          batches={batches}
          loading={batchesLoading}
          message={batchesMessage}
          backendConfig={backendConfig}
          employees={employees}
          onBatchChange={(batch) => setBatches((current) => current.map((item) => (item.id === batch.id ? batch : item)))}
          showToast={showToast}
        />
      </Modal>

      <Modal
        open={activeModal === 'schedule'}
        title="Jadwal posting"
        description="Enam slot tayang Tahukah Pikiran setiap hari."
        onClose={closeModal}
      >
        <SchedulePanel schedule={schedule} channelData={channelData} backendConfig={backendConfig} employees={employees} />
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
          onRefreshChannelData={() => { loadChannelData(); loadLiveChannel(true); }}
          metrics={state.metrics}
          onCreateMetric={(metric) => {
            setState((current) => ({
              ...current,
              metrics: [...current.metrics, { ...metric, id: createId('metric'), createdAt: new Date().toISOString() }],
            }));
            showToast('Metrik tersimpan.');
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
        description={channelData?.generatedAt ? 'Data channel dibaca dari hasil sinkronisasi API.' : 'Tugas tersimpan lokal. Data channel menunggu kredensial API.'}
        onClose={closeModal}
        wide
      >
        <DataPanel
          channelData={channelData}
          integrations={integrations}
          backendConfig={backendConfig}
          onSaveBackend={(config) => { saveBackendConfig(config); setBackendConfig(config); }}
        />
      </Modal>

      <div className={`toast ${toast ? 'show' : ''}`} role="status" aria-live="polite">{toast}</div>
    </div>
  );
}
