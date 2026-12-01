import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// base './' keeps asset URLs relative so the build works from a
// GitHub Pages project site (served under /<repo>/).
export default defineConfig({
  base: './',
  plugins: [react(), tailwindcss()],
});
