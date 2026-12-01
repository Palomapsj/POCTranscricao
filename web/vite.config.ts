import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// Em desenvolvimento, /api vai para a API .NET (padrão: http://localhost:5080).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), tailwindcss()],
    server: {
      port: 5180,
      strictPort: true,
      proxy: { '/api': { target: env.API_URL || 'http://localhost:5080', changeOrigin: true } },
    },
  }
})
