import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import { execFileSync } from 'node:child_process';
import path from 'path';
import {defineConfig} from 'vite';
import {VitePWA} from 'vite-plugin-pwa';
import { sourceBuildId } from './server/buildFingerprint';
import { RELEASE_ID } from './src/lib/releaseInfo';

export default defineConfig(({ command }) => {
  const buildId = command === 'build' ? sourceBuildId(__dirname) : '';
  let gitCommit: string | null = null;
  if (command === 'build') {
    try {
      const commit = execFileSync('git', ['rev-parse', 'HEAD'], {cwd: __dirname, encoding: 'utf8', stdio: ['ignore','pipe','ignore']}).trim();
      const dirty = execFileSync('git', ['status', '--porcelain', '--untracked-files=no'], {cwd: __dirname, encoding: 'utf8', stdio: ['ignore','pipe','ignore']}).trim();
      if (!dirty && /^[a-f0-9]{40}$/.test(commit)) gitCommit = commit;
    } catch { /* AI Studio may not provide Git metadata; never invent provenance */ }
  }
  return {
    define: { __RENTRACK_BUILD_ID__: JSON.stringify(buildId) },
    plugins: [
      {
        name: 'rentrack-build-manifest',
        apply: 'build',
        generateBundle() {
          this.emitFile({type: 'asset', fileName: 'release-build.json', source: JSON.stringify({releaseId: RELEASE_ID, buildId, gitCommit})});
        },
      },
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: null,
        includeAssets: ['icon.svg', 'apple-touch-icon.png', 'pwa-192x192.png', 'pwa-512x512.png'],
        manifest: {
          id: '/',
          name: 'RenTrack by Team AIN',
          short_name: 'RenTrack',
          description: 'Capture. Track. Return. Hotel package and lost & found operations.',
          theme_color: '#0A192F',
          background_color: '#F8FAFC',
          display: 'standalone',
          start_url: '/',
          scope: '/',
          icons: [
            {
              src: '/pwa-192x192.png',
              sizes: '192x192',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'any',
            },
            {
              src: '/pwa-maskable-512x512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          // Never serve a cached HTML shell: authenticated hotel workflows require a live connection.
          globPatterns: ['**/*.{js,css,ico,png,svg,woff,woff2}'],
          // Recovery scripts must always come from the network, not precache.
          globIgnores: ['**/registerSW.js', '**/recover-worker.js'],
          navigateFallback: null,
          cleanupOutdatedCaches: true,
          skipWaiting: false,
          clientsClaim: false,
          runtimeCaching: [
            {
              urlPattern: /^https:\/\/fonts\.googleapis\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'google-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
            {
              urlPattern: /^https:\/\/fonts\.gstatic\.com\/.*/i,
              handler: 'CacheFirst',
              options: {
                cacheName: 'gstatic-fonts-cache',
                expiration: {
                  maxEntries: 10,
                  maxAgeSeconds: 60 * 60 * 24 * 365,
                },
                cacheableResponse: {
                  statuses: [0, 200],
                },
              },
            },
          ],
        },
        devOptions: {
          enabled: false,
          type: 'module',
        },
      }),
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(__dirname, 'dist');
          const srcAssets = path.resolve(__dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, {recursive: true, force: true});
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
