import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';

export default defineConfig({
  base: '/remotes/portfolio/',
  plugins: [
    react(),
    federation({
      name: 'portfolio_mfe',
      filename: 'remoteEntry.js',
      exposes: { './Portfolio': './src/Portfolio.tsx' },
      shared: ['react', 'react-dom'],
    }),
  ],
  build: { target: 'esnext' },
  preview: { cors: true },
});
