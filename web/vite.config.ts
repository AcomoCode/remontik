import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const rootDir = path.dirname(fileURLToPath(import.meta.url));

/** Приводит base к виду «/» или «/remontik/». */
function normalizeBase(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/^\/+|\/+$/g, '');
  return trimmed ? `/${trimmed}/` : '/';
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * GitHub Pages (и любой статический хостинг) не умеет отдавать index.html на глубокие ссылки,
 * поэтому рядом с index.html кладём его копию 404.html — Pages отдаст её для /room/:id, /estimate и т.п.
 */
function spaFallback404Plugin(): Plugin {
  let outDir = '';
  return {
    name: 'remontik-spa-404',
    apply: 'build',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const indexFile = path.join(outDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        fs.copyFileSync(indexFile, path.join(outDir, '404.html'));
      }
    },
  };
}

export default defineConfig(({ mode }) => {
  // VITE_BASE задаёт подпуть размещения: «/» — корень домена, «/remontik/» — проект на GitHub Pages.
  // VITE_SHARE_API_BASE читает клиент (см. src/lib/shareApi.ts): пусто — API на том же origin, «off» — без облачных ссылок.
  const env = loadEnv(mode, rootDir, 'VITE_');
  const base = normalizeBase(env.VITE_BASE);

  return {
    base,
    plugins: [
      react(),
      VitePWA({
        registerType: 'prompt',
        injectRegister: false,
        // Иконки лежат в /icons/v2/ — новая папка сбрасывает старый кэш браузеров и ОС
        // (раньше по тем же URL могла оставаться иконка с маленьким домиком).
        includeAssets: ['icons/v2/favicon-32.png', 'icons/v2/apple-touch-icon.png'],
        manifest: {
          id: base,
          name: 'Ремонтик — уютный план ремонта',
          short_name: 'Ремонтик',
          description:
            'Уютный планировщик ремонта: комнаты с референсами, товары, автоматическая смета, прогресс покупок и экспорт в PDF или картинку.',
          lang: 'ru',
          dir: 'ltr',
          start_url: base,
          scope: base,
          display: 'standalone',
          background_color: '#FFF8F3',
          theme_color: '#FFF8F3',
          categories: ['lifestyle', 'productivity', 'utilities'],
          icons: [
            { src: `${base}icons/v2/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
            { src: `${base}icons/v2/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
            { src: `${base}icons/v2/icon-maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2,ttf,webmanifest}'],
          // PDF-шрифты весят ~3,5 МБ каждый — поднимаем лимит, чтобы они попали в офлайн-кэш.
          maximumFileSizeToCacheInBytes: 6 * 1024 * 1024,
          // Путь указан вместе с base: внутри service worker он сверяется с precache-манифестом.
          navigateFallback: `${base}index.html`,
          // Облачные ссылки и API никогда не отдаём из кэша и не подменяем оболочкой.
          navigateFallbackDenylist: [
            /^\/api\//,
            ...(base === '/' ? [] : [new RegExp(`^${escapeRegExp(base)}api/`)]),
          ],
          cleanupOutdatedCaches: true,
          runtimeCaching: [
            {
              urlPattern: ({ url }) => url.pathname.startsWith('/api/'),
              handler: 'NetworkOnly',
              method: 'GET',
            },
          ],
        },
        devOptions: {
          enabled: false,
        },
      }),
      spaFallback404Plugin(),
    ],
    resolve: {
      alias: {
        '@remontik/shared': path.resolve(rootDir, '../shared/src/index.ts'),
      },
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://localhost:8787',
          changeOrigin: true,
        },
      },
    },
    build: {
      target: 'es2022',
      sourcemap: false,
      chunkSizeWarningLimit: 1400,
    },
  };
});
