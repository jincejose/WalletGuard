import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';
export default defineConfig({
  base: '/remotes/alerts/',
  plugins: [
    react(),
    federation({
      name: 'alerts_mfe',
      filename: 'remoteEntry.js',
      exposes: { './Alerts': './src/Alerts.tsx' },
      shared: ['react', 'react-dom'],
    }),
  ],
  build: { target: 'esnext' },
  preview: { cors: true },
});
