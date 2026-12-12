import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  BarChart3,
  Bot,
  Loader2,
  Shield,
  Swords,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import type { FeatureExplainerDefinition, FeatureExplainerId } from '../../shared/featureExplainers';
import type { ExplainerPlaybackState } from '../engine/soundEngine';

type FeatureExplainerCardProps = {
  feature: FeatureExplainerDefinition | null;
  announcerName: string;
  soundMuted: boolean;
  audioStatus?: ExplainerPlaybackState | undefined;
  onDismiss: () => void;
};

function FeatureIcon({ featureId }: { featureId: FeatureExplainerId }) {
  switch (featureId) {
    case 'ranked':
      return <Swords className="h-5 w-5 text-accent" />;
    case 'invite':
      return <Users className="h-5 w-5 text-accent" />;
    case 'challenges':
      return <Swords className="h-5 w-5 text-purple-500" />;
    case 'dojo':
      return <Bot className="h-5 w-5 text-win" />;
    case 'sprint':
      return <Zap className="h-5 w-5 text-amber-500" />;
    case 'cup':
      return <Trophy className="h-5 w-5 text-amber-500" />;
    case 'rankings':
      return <BarChart3 className="h-5 w-5 text-accent" />;
    case 'career':
      return <Shield className="h-5 w-5 text-accent" />;
  }
}

export function FeatureExplainerCard({
  feature,
  announcerName,
  soundMuted,
  audioStatus,
  onDismiss,
}: FeatureExplainerCardProps) {
  useEffect(() => {
    if (!feature) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        onDismiss();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [feature, onDismiss]);

  if (!feature) return null;

  const modalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="feature-explainer-title"
      data-testid="feature-explainer-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onDismiss();
        }
      }}
    >
      <div
        className="card max-h-[92dvh] w-full max-w-sm space-y-4 overflow-y-auto overflow-x-hidden rounded-2xl border border-accent/35 p-5 shadow-2xl"
        data-testid="feature-explainer-card"
        data-feature-id={feature.featureId}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="subtile flex h-10 w-10 shrink-0 items-center justify-center rounded-xl">
              <FeatureIcon featureId={feature.featureId} />
            </span>
            <div>
              <h2
                id="feature-explainer-title"
                className="text-base font-extrabold leading-tight text-ink"
                data-testid="feature-explainer-title"
              >
                {feature.name}
              </h2>
              <div
                className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold text-ink-3"
                data-testid="feature-explainer-audio-status"
                data-audio-status={soundMuted ? 'fallback' : (audioStatus ?? 'playing')}
              >
                {soundMuted || audioStatus === 'fallback' ? (
                  <>
                    <VolumeX className="h-3.5 w-3.5" />
                    <span>{soundMuted ? 'Muted · Text only' : 'Captions only'}</span>
                  </>
                ) : audioStatus === 'loading' ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                    <span>Loading rules...</span>
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5 animate-pulse text-accent" />
                    <span>{announcerName}</span>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>

        <p
          className="text-sm font-medium leading-relaxed text-ink-2"
          data-testid="feature-explainer-caption"
        >
          {feature.explainerScript}
        </p>

        <button
          type="button"
          onClick={onDismiss}
          className="btn btn-primary w-full"
          data-testid="feature-explainer-got-it"
          autoFocus
        >
          Got it
        </button>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
