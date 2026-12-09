import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_VERSION } from '../src/shared/config';

describe('v0.0.35+ Big 1v1 / Solo Switch & Desktop Preview Visibility', () => {
  it('uses standalone web APP_VERSION 1.0.0', () => {
    expect(APP_VERSION).toBe('1.0.0');
  });

  it('removes tiny inside pills and lg:hidden desktop split from HomeView', () => {
    const src = readFileSync(
      resolve(__dirname, '..', 'src', 'client', 'views', 'HomeView.tsx'),
      'utf8'
    );

    expect(src).not.toContain('data-testid="today-podium-tabs"');
    expect(src).not.toContain('lg:grid-cols-2');
    expect(src).not.toContain('space-y-2.5 lg:hidden');
  });

  it('places the big 52px transform-sliding segmented switch right below today-reset-label and above today-podium-section with full ARIA and persistence', () => {
    const src = readFileSync(
      resolve(__dirname, '..', 'src', 'client', 'views', 'HomeView.tsx'),
      'utf8'
    );
    const css = readFileSync(
      resolve(__dirname, '..', 'src', 'client', 'index.css'),
      'utf8'
    );

    const resetIdx = src.indexOf('data-testid="today-reset-label"');
    const switchIdx = src.indexOf('data-testid="today-podium-switch"');
    const podiumIdx = src.indexOf('data-testid="today-podium-section"');
    expect(resetIdx).toBeGreaterThan(-1);
    expect(switchIdx).toBeGreaterThan(resetIdx);
    expect(podiumIdx).toBeGreaterThan(switchIdx);

    // Big size, 48px+ tap height, 17px bold text, transform-only 150ms thumb, ARIA & keyboard
    expect(src).toContain('h-[52px]');
    expect(src).toContain('min-h-[48px]');
    expect(src).toContain('text-[17px] font-extrabold');
    expect(src).toContain('transition-transform duration-150 ease-out');
    expect(src).toContain('role="tablist"');
    expect(src).toContain('role="tab"');
    expect(src).toContain('aria-selected={selected}');
    expect(src).toContain("e.key === 'ArrowRight' || e.key === 'ArrowLeft'");
    expect(src).toContain("const TODAY_PODIUM_STORAGE_KEY = 'atoz:ui:todayPodiumTab'");
    expect(src).toContain("Today&apos;s Top 3 · {activeCol.title}");
    expect(src).toContain('data-testid="today-podium-you-line"');

    // Compact styles on short embedded desktop/mobile heights
    expect(css).toContain('@media (max-height: 620px)');
    expect(css).toContain('.today-podium-body');
  });
});
