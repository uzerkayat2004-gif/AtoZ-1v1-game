import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { initWajoLauncherEnhancer } from '../src/client/utils/wajoLauncherEnhancer';

const ROOT = resolve(import.meta.dirname, '..');

describe('Wajo Feedback Bot integration & player-only context guardrails', () => {
  it('embeds the exact Wajo loader script once in src/client/index.html before </body>', () => {
    const html = readFileSync(resolve(ROOT, 'src/client/index.html'), 'utf8');
    const exactTag =
      '<script defer src="https://wajo.ai/widget/loader.js" data-wajo-widget="ec3dec2c-ec3d-4f58-9ddb-48342b5532fb"></script>';
    const matches = html.split(exactTag).length - 1;
    expect(matches).toBe(1);
    expect(html.indexOf(exactTag)).toBeLessThan(html.indexOf('</body>'));
  });

  it('initWajoLauncherEnhancer is safely no-op in non-browser environments', () => {
    const dispose = initWajoLauncherEnhancer();
    expect(typeof dispose).toBe('function');
    expect(() => dispose()).not.toThrow();
  });

  it('keeps public/help.txt and docs/WAJO_BOT_CONTEXT.md strictly player-facing with no backend or security internals', () => {
    const forbidden = [
      /durable\s*object/i,
      /\bwrangler\b/i,
      /\bcloudflare\b/i,
      /\bworkers\.dev\b/i,
      /\bd1\s*database\b/i,
      /\btoken_secret\b/i,
      /\bapi_key\b/i,
      /\bsk_[a-z0-9]{10,}/i,
      /\bredis\b/i,
      /\bdevvit\b/i,
      /\breddit\b/i,
      /\/api\/[a-z]+/i,
    ];

    for (const relPath of ['public/help.txt', 'docs/WAJO_BOT_CONTEXT.md']) {
      const content = readFileSync(resolve(ROOT, relPath), 'utf8');
      expect(content.length).toBeGreaterThan(800);
      expect(content).toContain('kayatuzair525@gmail.com');
      for (const pattern of forbidden) {
        expect(content, `${relPath} should not match ${pattern}`).not.toMatch(pattern);
      }
    }
  });
});
