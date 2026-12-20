const STORAGE_KEY = 'tahukah-pikiran-3d-dashboard:v1';

const emptyState = () => ({ tasks: [], metrics: [] });

export function loadState() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY));
    if (!parsed || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.metrics)) return emptyState();
    return parsed;
  } catch {
    return emptyState();
  }
}

export function saveState(state) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function createId(prefix) {
  const random = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return `${prefix}-${random}`;
}

