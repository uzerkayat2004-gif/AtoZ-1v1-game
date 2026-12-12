import { useEffect, useMemo, useState } from 'react';
import { showToast } from '../utils/toast';
import { Check, Copy, Download, Share2, X } from 'lucide-react';
import {
  detectShareImageCapabilities,
  getOrderedResultImageActions,
  runShareImageAction,
  type ShareImageActionId,
  type ShareImageCardSpec,
} from '../utils/shareImage';

type ResultImageActionsProps = {
  spec: ShareImageCardSpec;
  compact?: boolean | undefined;
};

export function ResultImageActions({ spec, compact = false }: ResultImageActionsProps) {
  const [caps, setCaps] = useState(() => detectShareImageCapabilities());
  const [copyImageBlocked, setCopyImageBlocked] = useState(false);
  const [busyAction, setBusyAction] = useState<ShareImageActionId | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);

  useEffect(() => {
    const onResize = () => setCaps(detectShareImageCapabilities());
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const orderedActions = useMemo(
    () => getOrderedResultImageActions(caps, { runtimeCopyImageBlocked: copyImageBlocked }),
    [caps, copyImageBlocked]
  );

  const handleAction = async (action: ShareImageActionId) => {
    if (busyAction) return;
    setBusyAction(action);
    try {
      const outcome = await runShareImageAction(action, spec, caps);
      if (outcome.markCopyUnsupported) {
        setCopyImageBlocked(true);
      }
      if (outcome.openPreviewFallback && outcome.previewDataUrl) {
        setPreviewDataUrl(outcome.previewDataUrl);
      }
      setStatusNotice(outcome.toast);
      try {
        showToast(outcome.toast);
      } catch {
        // ignore toast failures outside interactive shells
      }
      window.setTimeout(() => {
        setStatusNotice((prev) => (prev === outcome.toast ? null : prev));
      }, 3200);
    } catch {
      const msg = 'Image action failed — try Download or Share instead.';
      setStatusNotice(msg);
      try {
        showToast(msg);
      } catch {
        // ignore
      }
    } finally {
      setBusyAction(null);
    }
  };

  const labelFor = (action: ShareImageActionId): string => {
    if (action === 'share') return 'Share';
    if (action === 'download') return 'Download';
    return 'Copy image';
  };

  const iconFor = (action: ShareImageActionId) => {
    if (action === 'share') return <Share2 className="h-3.5 w-3.5 shrink-0" />;
    if (action === 'download') return <Download className="h-3.5 w-3.5 shrink-0" />;
    return <Copy className="h-3.5 w-3.5 shrink-0" />;
  };

  return (
    <div className="space-y-1.5" data-testid="result-image-actions">
      <div
        className={
          orderedActions.length >= 3
            ? 'grid grid-cols-3 gap-1.5'
            : orderedActions.length === 2
              ? 'grid grid-cols-2 gap-1.5'
              : 'grid grid-cols-1 gap-1.5'
        }
      >
        {orderedActions.map((action) => {
          const isBusy = busyAction === action;
          return (
            <button
              key={action}
              type="button"
              disabled={Boolean(busyAction)}
              onClick={() => void handleAction(action)}
              data-action-id={action}
              className={`btn btn-secondary h-auto min-w-0 flex-col justify-center gap-1 whitespace-nowrap px-1.5 ${
                compact ? 'py-1.5 text-[11px] leading-tight' : 'min-h-[46px] py-2 text-[11px] leading-tight'
              }`}
            >
              {iconFor(action)}
              <span>{isBusy ? 'Working…' : labelFor(action)}</span>
            </button>
          );
        })}
      </div>

      {statusNotice && (
        <p
          role="status"
          className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-500"
        >
          <Check className="h-3.5 w-3.5 shrink-0" />
          <span>{statusNotice}</span>
        </p>
      )}

      {previewDataUrl && (
        <div
          className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/90 p-4"
          role="dialog"
          aria-modal="true"
          data-testid="share-image-longpress-modal"
        >
          <div className="mb-3 flex w-full max-w-sm items-center justify-between text-white">
            <p className="text-sm font-black">Long-press the image to save it</p>
            <button
              type="button"
              onClick={() => setPreviewDataUrl(null)}
              className="rounded-lg bg-white/15 p-1.5 text-white hover:bg-white/25"
              aria-label="Close image preview"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <img
            src={previewDataUrl}
            alt="AtoZ Result Card"
            className="max-h-[75vh] w-auto max-w-full rounded-2xl border border-white/20 shadow-2xl"
          />
          <p className="mt-3 text-center text-xs text-slate-300">
            Long-press the image above to save or share it to WhatsApp, Instagram, or X.
          </p>
        </div>
      )}
    </div>
  );
}
