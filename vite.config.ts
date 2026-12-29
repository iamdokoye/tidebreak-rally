import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

// `npm run phone` serves over https on the local network: browsers only give
// tilt data to secure pages. The certificate is self-signed, so phones warn once.
export default defineConfig(({ mode }) => ({
  // Relative paths, so the build works from any folder on any host.
  base: './',
  build: { chunkSizeWarningLimit: 1200 },
  plugins: mode === 'phone' ? [basicSsl()] : [],
}));
