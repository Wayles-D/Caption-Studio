import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { readFileSync } from 'node:fs';

// THE VERSION (V2.9.12): package.json's, the one number every release tag
// matches. Built into the app (shown in the account menu and the sidebar),
// and published beside it as /version.json — never cached by the service
// worker (not in its globPatterns) — so an installed copy that hears of an
// update can say which version is waiting.
const APP_VERSION = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version;
const versionFile = {
  name: 'bhynd-version-file',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: APP_VERSION }) });
  }
};

// Vite previously ran with zero config (framework defaults only) — this file
// adds React (for the incremental UI migration — see the migration plan) and
// Tailwind (UI chrome only; canvas/video rendering CSS stays in plain
// stylesheets untouched by Tailwind's content scanning) without changing any
// existing dev-server behavior otherwise.
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(APP_VERSION) },
  plugins: [
    versionFile,
    react(),
    tailwindcss(),
    // INSTALLABLE (V2.8.2): bhYnd as an app — its own window and home-screen
    // icon (the manifest), and the app itself cached so it opens fast and
    // offline (Workbox). Only the app's own files are cached: never a video,
    // the AI models (fetched when used), the sound files, or anything from
    // the backend (another origin, which the worker never touches anyway).
    // A new version waits for the creator: src/components/PwaPrompts.jsx
    // offers "Reload" in the app's own toast. Off in development, so a
    // cache can never serve stale code while working on the app.
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png'],
      manifest: {
        id: '/',
        name: 'bhYnd — video editor',
        short_name: 'bhYnd',
        description: 'Captions, text behind you, sound and cuts, for videos you talk in.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#050506',
        theme_color: '#050506',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,webp,woff2}'],
        // The surface tracker's worker carries OpenCV (~11 MB): fetched only the
        // first time a surface is tracked, like the models — never precached.
        globIgnores: ['models/**', 'sounds/**', 'demo-video.mp4', 'bhynd_intro.html', 'assets/surfaceWorker-*.js'],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        navigateFallback: '/index.html',
        runtimeCaching: [{
          urlPattern: ({ url }) => url.origin === 'https://fonts.googleapis.com' || url.origin === 'https://fonts.gstatic.com',
          handler: 'StaleWhileRevalidate',
          options: { cacheName: 'google-fonts', expiration: { maxEntries: 30, maxAgeSeconds: 60 * 60 * 24 * 365 } }
        }]
      },
      devOptions: { enabled: false }
    })
  ],
  // The object detector's and segmenter's runtimes are imported only inside
  // their Web Workers, so the dev server discovers them the first time a
  // worker starts — and RELOADS THE PAGE to re-optimise, mid-detection or
  // mid-segmentation. Declared up front, they are ready from the start.
  optimizeDeps: {
    include: ['onnxruntime-web/wasm', 'onnxruntime-web/webgpu', '@techstark/opencv-js',
      // Real 3D: loaded only when used, and meeting them only then would reload the page mid-edit.
      'three', 'three/addons/loaders/SVGLoader.js', 'three/addons/geometries/RoundedBoxGeometry.js', 'three/addons/utils/BufferGeometryUtils.js', 'mp4-muxer']
  },
  // The production preview, opened on a phone through an HTTPS tunnel (an
  // app can only be installed over HTTPS): Vite refuses unknown host names,
  // so ngrok's are allowed here — for the preview only, not the dev server.
  preview: {
    allowedHosts: ['.ngrok-free.app', '.ngrok.app']
  },
  server: {
    watch: {
      // The backend writes RUNTIME DATA inside this same project root, and the
      // dev server watches the root — so every file the backend produced was
      // treated as a source change and triggered a full page reload.
      //
      // Importing an audio track made this obvious: the upload succeeded, the
      // file landed in backend/audio/, Vite reloaded the page, and the whole
      // editing session was wiped. It read as "the app randomly restarts when I
      // upload audio". Confirmed directly against the running dev server — one
      // document unload, a navigation back to the same URL, and a `[vite]
      // connecting…` reconnect in the console immediately after the file
      // appeared.
      //
      // The export path is the worse case: rendering writes HUNDREDS of caption
      // PNGs into backend/output/<job>_graphics_frames/, so a single export
      // could storm the watcher for the entire render.
      //
      // None of these are source. They are uploads, renders, scratch frames and
      // job intermediates, and nothing in the browser bundle imports them, so
      // there is never a reason for a change here to touch the page.
      ignored: [
        '**/backend/audio/**',
        '**/backend/uploads/**',
        '**/backend/output/**',
        '**/backend/transcripts/**',
        '**/backend/subtitles/**',
        '**/*_graphics_frames/**',
        '**/private-notes/**',
        '**/test-results/**'
      ]
    }
  }
});
