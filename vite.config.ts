import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    target: 'es2022', // srpg.html waits for the hand-off from IndexedDB with a top-level await
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        studio: resolve(__dirname, 'studio.html'),
        hexlab: resolve(__dirname, 'hexlab.html'),
        campaignlab: resolve(__dirname, 'campaignlab.html'),
        rtkStudio: resolve(__dirname, 'rtk-studio.html'),
        srpg: resolve(__dirname, 'srpg.html'),
        srpgStudio: resolve(__dirname, 'srpg-studio.html'),
      },
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts', 'packages/*/test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      // The shared rules packages are what the plan holds to 80%; app pages are checked in the browser.
      include: ['packages/*/src/**/*.ts'],
      reporter: ['text-summary', 'text'],
      thresholds: { lines: 80, statements: 80, functions: 80, branches: 70 },
    },
  },
});
