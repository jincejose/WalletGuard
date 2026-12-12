import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import federation from '@originjs/vite-plugin-federation';
export default defineConfig({
  base: '/remotes/security/',
  plugins: [
    react(),
    federation({
      name: 'security_mfe',
      filename: 'remoteEntry.js',
      exposes: { './Security': './src/Security.tsx' },
      shared: ['react', 'react-dom'],
    }),
  ],
  build: { target: 'esnext' },
  preview: { cors: true },
});
