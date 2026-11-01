import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base: './' so the built app works from any folder (static hosting,
// Object Storage bucket, or an ORDS / APEX static-files path).
export default defineConfig({
  base: './',
  plugins: [react()],
  test: { environment: 'node' },
});
