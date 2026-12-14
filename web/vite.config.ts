import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('.', import.meta.url));
const backend = process.env.VITE_BACKEND_URL ?? 'http://localhost:3000';

export default defineConfig({
  root,
  plugins: [react()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  server: {
    port: 5173,
    proxy: {
      '/auth': backend,
      '/canvas': backend,
      '/canvas-api': backend,
      '/pixels': backend,
      '/presence': backend,
      '/health': backend,
      '/api': backend,
      '/socket.io': { target: backend, ws: true },
    },
  },
});
