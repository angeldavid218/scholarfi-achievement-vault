import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), react()],
  server: {
    host: true,
    port: 5173,
    strictPort: true,
    cors: { preflightContinue: true },
    proxy: {
      '/actions.json': 'http://127.0.0.1:8787',
      '/api/actions/': 'http://127.0.0.1:8787',
    },
  },
})
