import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

// Same origin everywhere: the session cookie is SameSite=Strict and the API has no CORS. On Vercel, vercel.json does this.
const proxy = {
  '/api': {
    target: process.env.BACKEND_URL || 'http://127.0.0.1:4000',
    xfwd: true,
  },
};
export default defineConfig({
  plugins: [react()],
  build: { assetsInlineLimit: 0, modulePreload: { polyfill: false } }, // the polyfill is an inline script, which the CSP blocks
  server: { port: 5173, strictPort: true, proxy },
  test: { include: ['src/**/*.test.ts'] },
});
