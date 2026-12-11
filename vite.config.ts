import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));
const outDir = resolve(rootDir, 'dist');

function createBuildId(): string {
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const rand = randomBytes(3).toString('hex');
  return `${stamp}-${rand}`;
}

function collectCorePrecacheUrls(outDirPath: string): string[] {
  const urls = new Set<string>(['/play?app=1', '/']);
  const htmlPath = resolve(outDirPath, 'index.html');
  if (existsSync(htmlPath)) {
    const html = readFileSync(htmlPath, 'utf8');
    const assetMatches = html.matchAll(/(?:src|href)=["'](\/assets\/[^"']+)["']/g);
    for (const match of assetMatches) {
      if (match[1]) urls.add(match[1]);
    }
  }
  return Array.from(urls);
}

function atozBuildStampPlugin(buildId: string): Plugin {
  return {
    name: 'atoz-build-stamp',
    apply: 'build',
    closeBundle() {
      const precacheUrls = collectCorePrecacheUrls(outDir);
      const swPath = resolve(outDir, 'sw.js');
      if (existsSync(swPath)) {
        const raw = readFileSync(swPath, 'utf8');
        const stamped = raw
          .replace(/__SW_BUILD_ID__/g, buildId)
          .replace(/'__SW_PRECACHE_URLS__'/g, JSON.stringify(precacheUrls));
        writeFileSync(swPath, stamped, 'utf8');
      }
      const versionPath = resolve(outDir, 'version.json');
      writeFileSync(
        versionPath,
        JSON.stringify(
          {
            buildId,
            builtAt: Date.now(),
          },
          null,
          2
        ) + '\n',
        'utf8'
      );
    },
  };
}

export default defineConfig(({ command }) => {
  const buildId = command === 'build' ? createBuildId() : 'dev';
  return {
    root: resolve(rootDir, 'src/client'),
    envDir: rootDir,
    publicDir: resolve(rootDir, 'public'),
    define: {
      __APP_BUILD_ID__: JSON.stringify(buildId),
    },
    plugins: [react(), tailwind(), atozBuildStampPlugin(buildId)],
    build: {
      outDir,
      emptyOutDir: true,
    },
  };
});
