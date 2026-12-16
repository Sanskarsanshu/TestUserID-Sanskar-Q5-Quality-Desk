import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  root: 'src/client',
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src/client'),
    },
  },
  build: {
    outDir: '../../dist/client',
    emptyOutDir: true,
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    proxy: {
      '/auth': 'http://127.0.0.1:8080',
      '/parts': 'http://127.0.0.1:8080',
      '/lots': 'http://127.0.0.1:8080',
      '/inspections': 'http://127.0.0.1:8080',
      '/containment': 'http://127.0.0.1:8080',
      '/dispatch': 'http://127.0.0.1:8080',
      '/dashboard': 'http://127.0.0.1:8080',
      '/audit': 'http://127.0.0.1:8080',
      '/health': 'http://127.0.0.1:8080',
    },
  },
});
