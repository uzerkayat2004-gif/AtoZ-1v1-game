export const MATCH_FOUND_TAB_TITLE = 'Match found! AtoZ 1v1';

export type TabTitleHost = {
  get title(): string;
  set title(next: string);
  hidden?: boolean;
  visibilityState?: string;
  addEventListener?: (type: 'visibilitychange', listener: () => void) => void;
  removeEventListener?: (type: 'visibilitychange', listener: () => void) => void;
};

export function isTabHidden(): boolean {
  if (typeof document === 'undefined') return false;
  return document.hidden === true || document.visibilityState === 'hidden';
}

export function createTabMatchAlertController(opts?: {
  doc?: TabTitleHost | null;
  setIntervalFn?: (fn: () => void, ms: number) => ReturnType<typeof setInterval>;
  clearIntervalFn?: (id: ReturnType<typeof setInterval>) => void;
  intervalMs?: number;
}) {
  const doc = opts && 'doc' in opts ? opts.doc : typeof document !== 'undefined' ? document : null;
  const setIntervalFn = opts?.setIntervalFn ?? globalThis.setInterval.bind(globalThis);
  const clearIntervalFn = opts?.clearIntervalFn ?? globalThis.clearInterval.bind(globalThis);
  const intervalMs = opts?.intervalMs ?? 650;

  let timer: ReturnType<typeof setInterval> | null = null;
  let savedTitle: string | null = null;
  let showAlert = false;
  let visListener: (() => void) | null = null;

  const stopFlashing = () => {
    if (timer !== null) {
      clearIntervalFn(timer);
      timer = null;
    }
    if (visListener && doc?.removeEventListener) {
      doc.removeEventListener('visibilitychange', visListener);
      visListener = null;
    }
    if (doc && savedTitle !== null) {
      doc.title = savedTitle;
    }
    savedTitle = null;
    showAlert = false;
  };

  const startFlashing = () => {
    if (!doc) return;
    if (doc.hidden !== true && doc.visibilityState !== 'hidden') {
      stopFlashing();
      return;
    }
    if (timer !== null) return;

    const currentTitle = doc.title || 'AtoZ 1v1';
    savedTitle = currentTitle === MATCH_FOUND_TAB_TITLE ? 'AtoZ 1v1' : currentTitle;
    showAlert = true;
    doc.title = MATCH_FOUND_TAB_TITLE;

    timer = setIntervalFn(() => {
      if (!doc) return;
      if (doc.hidden !== true && doc.visibilityState !== 'hidden') {
        stopFlashing();
        return;
      }
      showAlert = !showAlert;
      doc.title = showAlert ? MATCH_FOUND_TAB_TITLE : (savedTitle ?? 'AtoZ 1v1');
    }, intervalMs);

    if (doc.addEventListener && !visListener) {
      visListener = () => {
        if (doc.hidden !== true && doc.visibilityState !== 'hidden') {
          stopFlashing();
        }
      };
      doc.addEventListener('visibilitychange', visListener);
    }
  };

  const isFlashing = () => timer !== null;

  return {
    startFlashing,
    stopFlashing,
    isFlashing,
  };
}

const defaultTabMatchAlert = createTabMatchAlertController();

export function startMatchFoundTitleFlash(): void {
  defaultTabMatchAlert.startFlashing();
}

export function stopMatchFoundTitleFlash(): void {
  defaultTabMatchAlert.stopFlashing();
}
