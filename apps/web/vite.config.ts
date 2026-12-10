import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { headersFor } from '../../scripts/netlify-headers.mjs'

// `vite preview` (the local server of the E2E tests) sends the same security headers as Netlify (#37): a CSP
// violation then fails a local run too. Not the dev server: Vite's HMR needs inline scripts and a websocket.
const SECURITY_HEADERS = headersFor(fileURLToPath(new URL('../../netlify.toml', import.meta.url)), '/*')

export default defineConfig({
  plugins: [react()],
  preview: { headers: SECURITY_HEADERS },
  server: {
    // `npm run dev`: forward /api to the deployed API, so the UI works locally with real data.
    // (Only the dev server – production and `vite preview` are not affected.)
    proxy: {
      '/api': { target: 'https://qavant-pay.netlify.app', changeOrigin: true },
    },
  },
})
