import { existsSync } from 'fs';
import { resolve, dirname } from 'path';
import { fileURLToPath } from 'url';
import tailwindcss from '@tailwindcss/vite';
import { tanstackRouter } from '@tanstack/router-plugin/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite-plus';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const localEnvFiles = ['.env', '.env.local', '.env.development', '.env.development.local'];
const hasLocalEnv = localEnvFiles.some((file) => existsSync(resolve(__dirname, file)));

const localEnvHint = {
  name: 'narratable-local-env-hint',
  configureServer(server: { config: { logger: { warn: (message: string) => void } } }) {
    if (hasLocalEnv) return;
    server.config.logger.warn(
      [
        '',
        '⚠ 未检测到本地环境变量文件，MSW Mock 不会自动启用。',
        '  如果没有启动后端，请先执行：',
        '  cp .env.example .env.development',
        '  然后重新运行 vp dev。',
        '',
      ].join('\n'),
    );
  },
};

// Local dev backend. Override when the API runs on another port:
// VITE_PROXY_TARGET=http://127.0.0.1:5298 pnpm dev
const apiOrigin = process.env.VITE_PROXY_TARGET?.trim() || 'http://127.0.0.1:8080';
const wsOrigin = apiOrigin.replace(/^http/, 'ws');
// 宿主机的 inotify 监听器耗尽时用轮询启动：VITE_WATCH_POLL=1 vp dev
const watch = process.env.VITE_WATCH_POLL === '1' ? { usePolling: true, interval: 500 } : undefined;

export default defineConfig({
  staged: {
    '*': 'vp check --fix',
  },
  plugins: [
    localEnvHint,
    tanstackRouter({
      target: 'react',
      autoCodeSplitting: true,
    }),
    react(),
    tailwindcss(),
  ],
  fmt: {
    ignorePatterns: [
      'dist/**',
      '*.min.js',
      'src/routeTree.gen.ts',
      'src/api/**',
      'src/mocks/index.msw.ts',
    ],
    sortImports: {
      newlinesBetween: false,
    },
    singleQuote: true,
    printWidth: 100,
    semi: true,
    tabWidth: 2,
  },
  lint: {
    ignorePatterns: ['src/api/**', 'src/mocks/index.msw.ts'],
    options: {
      typeAware: true,
      typeCheck: true,
    },
    plugins: ['react', 'typescript'],
    jsPlugins: [
      {
        name: '@tanstack/query',
        specifier: '@tanstack/eslint-plugin-query',
      },
      {
        name: 'better-tailwindcss',
        specifier: 'eslint-plugin-better-tailwindcss',
      },
    ],
    settings: {
      'better-tailwindcss': {
        entryPoint: 'src/style.css',
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/consistent-type-imports': 'warn',
      'no-console': 'warn',
      'better-tailwindcss/enforce-canonical-classes': 'error',
      '@tanstack/query/exhaustive-deps': 'error',
      '@tanstack/query/stable-query-client': 'error',
      '@tanstack/query/prefer-query-options': 'error',
      '@tanstack/query/no-unstable-deps': 'error',
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/features/*/*'],
              message: '跨模块请从 Feature 的 index.ts 公共入口导入。',
            },
          ],
        },
      ],
    },
  },
  resolve: {
    dedupe: ['react', 'react-dom'],
    alias: {
      '@': resolve(__dirname, './src'),
      'doormaker/host': resolve(__dirname, '../packages/doormaker/src/host/index.ts'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const path = id.replaceAll('\\', '/');
          if (
            path.includes('/node_modules/@tiptap/') ||
            path.includes('/node_modules/prosemirror')
          ) {
            return 'editor';
          }
          if (path.includes('/src/features/space/')) {
            return 'space';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    watch,
    fs: {
      allow: [resolve(__dirname, '..')],
    },
    proxy: {
      '/api/v2/ws': { target: wsOrigin, ws: true },
      '/api': { target: apiOrigin, changeOrigin: true },
      '/admin': {
        target: apiOrigin,
        changeOrigin: true,
        bypass(req) {
          if (req.headers.accept?.includes('text/html')) return '/index.html';
        },
      },
      '/auth': { target: apiOrigin, changeOrigin: true },
      '/capabilities': { target: apiOrigin, changeOrigin: true },
      '/health': { target: apiOrigin, changeOrigin: true },
      '/ws': { target: wsOrigin, ws: true },
    },
  },
});
