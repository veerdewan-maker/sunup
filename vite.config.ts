import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// Relative base so the same build works at any GitHub Pages address.
// `--mode artifact` builds one self-contained file for the Claude app instead (see scripts/build-artifact.mjs).
export default defineConfig(({ mode }) => {
  if (mode === 'artifact') {
    return {
      base: './',
      plugins: [react()],
      resolve: { alias: { 'virtual:pwa-register': fileURLToPath(new URL('./src/stubs/pwa-register.ts', import.meta.url)) } },
      build: {
        outDir: 'dist-artifact',
        assetsInlineLimit: 100_000_000,
        cssCodeSplit: false,
        modulePreload: false,
        minify: process.env.NO_MINIFY ? false : 'oxc',
        rollupOptions: { output: { inlineDynamicImports: true } },
      },
    };
  }
  return {
  base: './',
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Sunup',
        short_name: 'Sunup',
        description: 'Workout plans, set logging and macro tracking for your goal.',
        theme_color: '#09100c',
        background_color: '#09100c',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'] },
    }),
  ],
  };
});
