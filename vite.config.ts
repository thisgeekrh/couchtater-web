import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Served from https://thisgeekrh.github.io/couchtater-web/
export default defineConfig({
  base: '/couchtater-web/',
  plugins: [react()],
  build: { target: 'es2019' }
})
