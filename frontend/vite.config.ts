/// <reference types="vitest/config" />
import { existsSync, readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Optional HTTPS for testing on a phone (geolocation and camera need a secure context).
// Generate the files with mkcert as described in README.md; certs/ is gitignored.
// Without them the dev server runs as before: http, localhost only.
const certFile = new URL('./certs/dev-cert.pem', import.meta.url)
const keyFile = new URL('./certs/dev-key.pem', import.meta.url)
const useHttps = existsSync(certFile) && existsSync(keyFile)

export default defineConfig({
  plugins: [react()],
  // npm test: Vitest in a simulated browser (jsdom). Test files sit next to the code as *.test.ts(x).
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
  server: useHttps
    ? {
        https: { cert: readFileSync(certFile), key: readFileSync(keyFile) },
        // Listen on the local network so a phone on the same Wi-Fi can connect.
        host: true,
      }
    : {},
})
