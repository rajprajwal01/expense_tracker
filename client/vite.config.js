import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the browser talks to Vite (port 5173), which proxies /api to the Express server.
// Because the browser only ever sees one origin, the SameSite=Strict session cookie just works.
//
// IMPORTANT: changeOrigin must stay false. Vite's string shorthand ('/api': 'http://...') turns it on,
// which rewrites the Host header and makes the server's Origin check reject sign-in as cross-origin.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4000',
        changeOrigin: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
