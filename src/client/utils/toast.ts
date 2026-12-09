export type ToastAppearance = 'neutral' | 'success' | 'error';

export type ToastPayload = {
  id: number;
  text: string;
  appearance: ToastAppearance;
};

type ToastListener = (toast: ToastPayload | null) => void;

let nextToastId = 1;
let hideTimer: ReturnType<typeof globalThis.setTimeout> | null = null;
const listeners = new Set<ToastListener>();

/**
 * Lightweight in-app toast dispatcher replacing the legacy host toast API.
 */
export function showToast(input: string | { text: string; appearance?: ToastAppearance | undefined }): void {
  const text = typeof input === 'string' ? input : input.text;
  const appearance: ToastAppearance =
    typeof input === 'string' ? 'neutral' : input.appearance ?? 'neutral';
  const payload: ToastPayload = {
    id: nextToastId++,
    text,
    appearance,
  };

  if (hideTimer !== null) {
    globalThis.clearTimeout(hideTimer);
  }
  for (const listener of listeners) {
    listener(payload);
  }
  hideTimer = globalThis.setTimeout(() => {
    hideTimer = null;
    for (const listener of listeners) {
      listener(null);
    }
  }, 3200);
}

export function dismissToast(): void {
  if (hideTimer !== null) {
    globalThis.clearTimeout(hideTimer);
    hideTimer = null;
  }
  for (const listener of listeners) {
    listener(null);
  }
}

export function subscribeToasts(listener: ToastListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
