/// <reference types="vitest" />
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Dev-dind (frontend w kontenerze na prywatnym daemonie) nadpisuje przez env:
// HOMELAB_PROXY_TARGET / HOMELAB_WS_TARGET — adres serwisu `backend` w sieci compose,
// HOMELAB_USE_POLLING=1 — polling (źródła z Windows przez 9p nie dają inotify).
// Bez tych zmiennych config zachowuje się dokładnie jak przy lokalnym `npm run dev`.
const proxyTarget = process.env.HOMELAB_PROXY_TARGET ?? 'http://localhost:8000';
const wsTarget = process.env.HOMELAB_WS_TARGET ?? 'ws://localhost:8000';
const usePolling = process.env.HOMELAB_USE_POLLING === '1';
const allowAllHosts = process.env.HOMELAB_ALLOWED_HOSTS === '1';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    ...(allowAllHosts ? { allowedHosts: true } : {}),
    proxy: {
      // Proxy API requests to backend during development
      '/api': {
        target: proxyTarget,
        changeOrigin: true,
        ws: true,
      },
      '/ws': {
        target: wsTarget,
        ws: true,
      },
    },
    // Watch config pozostaje domyślny, gdy polling nie został włączony.
    ...(usePolling ? { watch: { usePolling: true, interval: 500 } } : {}),
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.ts',
    css: true,
  },
});
