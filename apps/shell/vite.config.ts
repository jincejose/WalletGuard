import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';

export default defineConfig({
  plugins: [
    react(),
    federation({
      name: 'walletguard_shell',
      remotes: {
        portfolio: '/remotes/portfolio/assets/remoteEntry.js',
        security: '/remotes/security/assets/remoteEntry.js',
        alerts: '/remotes/alerts/assets/remoteEntry.js',
      },
      shared: ['react', 'react-dom'],
    }),
  ],
  build: { target: 'esnext' },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': `http://127.0.0.1:${process.env.E2E_BFF_PORT ?? '5000'}`,
      '/remotes/portfolio': {
        target: 'http://127.0.0.1:4174',
      },
      '/remotes/security': { target: 'http://127.0.0.1:4175' },
      '/remotes/alerts': { target: 'http://127.0.0.1:4176' },
    },
  },
});
