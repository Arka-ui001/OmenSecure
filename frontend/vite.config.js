import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    allowedHosts: ['.e2b.app'],
    proxy: {
      '/track': 'http://127.0.0.1:8000',
      '/api': 'http://127.0.0.1:8000',
      '/health': 'http://127.0.0.1:8000',
      '/pois': 'http://127.0.0.1:8000',
      '/safety-map': 'http://127.0.0.1:8000',
      '/safe-routes': 'http://127.0.0.1:8000',
      '/reports': 'http://127.0.0.1:8000',
      '/hotspots': 'http://127.0.0.1:8000',
      '/anomalies': 'http://127.0.0.1:8000',
    },
  },
})
