import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

export default defineConfig({
  root: resolve(rootDir, 'src/client'),
  envDir: rootDir,
  publicDir: resolve(rootDir, 'public'),
  plugins: [react(), tailwind()],
  build: {
    outDir: resolve(rootDir, 'dist'),
    emptyOutDir: true,
  },
});
