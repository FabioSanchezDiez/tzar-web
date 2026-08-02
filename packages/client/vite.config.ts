import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 5173,
    // The relay runs separately; proxying it means the client can use a
    // same-origin URL in development and in production alike.
    proxy: {
      '/ws': {
        target: process.env['TZAR_RELAY'] ?? 'ws://127.0.0.1:8080',
        ws: true,
        rewrite: (path) => path.replace(/^\/ws/, ''),
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
