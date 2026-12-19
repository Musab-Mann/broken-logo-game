import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  publicDir: false, // logos are served live by the Node server, never copied into dist
  build: { outDir: 'dist' },
  server: {
    proxy: {
      '/socket.io': { target: 'http://localhost:3000', ws: true },
      '/api': 'http://localhost:3000',
      '/logos': 'http://localhost:3000',
    },
  },
});
