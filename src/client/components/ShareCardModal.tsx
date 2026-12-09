import { X } from 'lucide-react';
import { ResultImageActions } from './ResultImageActions';
import type { ShareImageCardSpec } from '../utils/shareImage';

type ShareCardModalProps = {
  open: boolean;
  previewUrl: string | null;
  statusMessage: string | null;
  copying?: boolean | undefined;
  imageSpec?: ShareImageCardSpec | null | undefined;
  onCopyAgain?: () => void;
  onClose: () => void;
};

export function ShareCardModal({
  open,
  previewUrl,
  statusMessage,
  imageSpec,
  onClose,
}: ShareCardModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Share Card Preview"
    >
      <div className="glass-bezel max-h-[94dvh] w-full max-w-sm overflow-y-auto overflow-x-hidden">
        <div className="glass-chamber space-y-3 p-4 text-center">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-xs font-extrabold uppercase tracking-wider text-accent">
              Result Card · 1080×1350
            </span>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-ghost btn-sm px-2"
              aria-label="Close share card preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {previewUrl ? (
            <div className="flex justify-center">
              <img
                src={previewUrl}
                alt="AtoZ 1v1 1080x1350 result card preview"
                className="aspect-[4/5] max-h-[54dvh] w-auto rounded-2xl border border-line object-contain shadow-xl"
              />
            </div>
          ) : (
            <div className="subtile mx-auto flex aspect-[4/5] max-h-[54dvh] items-center justify-center rounded-2xl p-6 text-xs font-semibold text-ink-3">
              Rendering 1080×1350 Card...
            </div>
          )}

          {imageSpec && <ResultImageActions spec={imageSpec} compact />}

          {!imageSpec && statusMessage && (
            <div className="rounded-xl bg-win/12 px-3 py-2 text-xs font-bold text-win">
              {statusMessage}
            </div>
          )}

          <button type="button" onClick={onClose} className="btn btn-secondary btn-sm w-full">
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
