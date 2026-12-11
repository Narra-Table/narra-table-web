import { generateMock } from '@orval/mock';
import { defineConfig } from 'orval';

const binary = {
  mutator: { path: './src/lib/apiClient.ts', name: 'orvalBlobFetch' },
};

export default defineConfig({
  narratable: {
    input: {
      target: process.env.NARRATABLE_OPENAPI ?? '../protocol/contract/openapi.json',
    },
    output: {
      target: './src/api/index.ts',
      schemas: './src/api/model',
      client: 'react-query',
      mock: {
        path: './src/mocks/',
        generators: [
          (operation, options) =>
            generateMock(operation, {
              ...options,
              mock: { type: 'msw', delay: false },
            }),
        ],
      },
      override: {
        operationName: (operation) => {
          const raw = operation.operationId ?? '';
          if (raw === 'query') return 'runRoomQuery';
          return raw.replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
        },
        operations: {
          'read-media': binary,
          readMedia: binary,
        },
        mutator: {
          path: './src/lib/apiClient.ts',
          name: 'orvalFetch',
        },
      },
    },
  },
});
