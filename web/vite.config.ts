import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': 'http://localhost:3000' },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    // Keep fonts and icons as files, so the strict Content Security Policy can stay strict.
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
});
