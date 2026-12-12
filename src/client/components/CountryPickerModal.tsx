import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, Check, Home, Search, X } from 'lucide-react';
import { COUNTRY_CONFIG } from '../../shared/config';
import {
  COUNTRIES,
  detectDefaultCountryCode,
  getCountryByCode,
  searchCountries,
} from '../../shared/countries';
import type { PlayerProfile, RankedStanding } from '../../shared/types';
import { apiClient } from '../engine/apiClient';
import { CountryFlag } from './CountryFlag';

type CountryPickerModalProps = {
  open: boolean;
  profile: PlayerProfile;
  title?: string | undefined;
  subtitle?: string | undefined;
  onSaved: (profile: PlayerProfile, standing: RankedStanding) => void;
  onClose: () => void;
  onHome?: (() => void) | undefined;
};

export function CountryPickerModal({
  open,
  profile,
  title = 'Rep your country',
  subtitle = 'Pick your flag for Regional & Country leaderboards. You can change it once every 30 days.',
  onSaved,
  onClose,
  onHome,
}: CountryPickerModalProps) {
  const guessed = useMemo(
    () => (profile.countryChosen ? profile.countryCode : detectDefaultCountryCode()),
    [profile.countryChosen, profile.countryCode]
  );
  const [selected, setSelected] = useState(guessed);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [mountNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const cooldownRemainingMs =
    profile.countryChosen && profile.countryUpdatedAt > 0
      ? Math.max(0, COUNTRY_CONFIG.changeCooldownMs - (mountNowMs - profile.countryUpdatedAt))
      : 0;
  const daysLocked = Math.ceil(cooldownRemainingMs / 86_400_000);
  const filtered = searchCountries(query);
  const chosenCountry = getCountryByCode(selected);

  const handleConfirm = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await apiClient.updateCountry(selected);
      onSaved(res.profile, res.standing);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save country right now.');
    } finally {
      setSaving(false);
    }
  };

  const modalNode = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-3 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="glass-bezel max-h-[92dvh] w-full max-w-md overflow-y-auto overflow-x-hidden">
        <div className="glass-chamber space-y-3.5 p-4 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={onClose}
                className="btn btn-ghost btn-sm px-2 text-xs"
                aria-label="Back"
                data-testid="nav-back-btn"
              >
                <ArrowLeft className="h-4 w-4" />
                Back
              </button>
              <button
                type="button"
                onClick={onHome ?? onClose}
                className="btn btn-ghost btn-sm px-2 text-xs"
                aria-label="Home"
                data-testid="nav-home-btn"
              >
                <Home className="h-3.5 w-3.5" />
                Home
              </button>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="btn btn-ghost btn-sm px-2"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-ink">{title}</h2>
            <p className="text-xs font-medium text-ink-2">{subtitle}</p>
          </div>

          {daysLocked > 0 && (
            <div className="rounded-xl bg-amber-500/12 px-3 py-2 text-xs font-bold text-amber-700 dark:text-amber-300">
              Cooldown active: you can switch flags again in {daysLocked} day
              {daysLocked === 1 ? '' : 's'}.
            </div>
          )}

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-3" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search country or continent..."
              className="subtile h-10 w-full rounded-xl pr-3 pl-9 text-sm font-semibold text-ink outline-none focus:border-accent"
            />
          </div>

          <div className="subtile max-h-60 divide-y divide-line overflow-y-auto rounded-2xl">
            {(filtered.length > 0 ? filtered : COUNTRIES).map((c) => {
              const active = selected === c.code;
              return (
                <button
                  key={c.code}
                  type="button"
                  onClick={() => setSelected(c.code)}
                  className={`flex w-full cursor-pointer items-center justify-between gap-2 px-3 py-2 text-left text-sm transition ${
                    active ? 'bg-accent/15 font-bold text-ink' : 'hover:bg-black/5 dark:hover:bg-white/5'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <CountryFlag code={c.code} size="inline" />
                    <div className="min-w-0">
                      <div className="truncate text-sm font-bold text-ink">{c.name}</div>
                      <div className="font-mono text-[10px] font-semibold text-ink-3">
                        {c.continent}
                      </div>
                    </div>
                  </div>
                  {active && <Check className="h-4 w-4 shrink-0 text-accent" />}
                </button>
              );
            })}
          </div>

          {error && <div className="text-xs font-semibold text-danger">{error}</div>}

          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || (daysLocked > 0 && selected !== profile.countryCode)}
              onClick={() => void handleConfirm()}
              className="btn btn-primary btn-sm"
            >
              {saving ? (
                'Saving...'
              ) : (
                <span className="inline-flex items-center gap-1.5">
                  <span>Confirm</span>
                  <CountryFlag code={chosenCountry.code} size="inline" />
                  <span>{chosenCountry.code}</span>
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
}
