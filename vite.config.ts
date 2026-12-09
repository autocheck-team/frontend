import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    watch: {
      // Docker bind mounts on Windows do not always emit filesystem events.
      usePolling: true,
      interval: 250,
    },
  },
})
