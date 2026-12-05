import {
  getCapabilitiesMockHandler,
  getLoginMockHandler,
  getMeMockHandler,
  getRegisterMockHandler,
} from './index.msw';

const MOCK_USER = {
  userId: 'user-mock-1',
  name: '一只故桌娘',
  username: 'guzhuoniang',
};

const MOCK_AUTH_RESPONSE = {
  accessToken: 'mock-access-token',
  refreshToken: 'mock-refresh-token',
  expiresAt: Math.floor(Date.now() / 1000) + 3600,
  user: MOCK_USER,
};

export const authHandlers = [
  getLoginMockHandler(MOCK_AUTH_RESPONSE),
  getRegisterMockHandler(MOCK_AUTH_RESPONSE),
  getMeMockHandler(MOCK_USER),
  getCapabilitiesMockHandler({
    version: '2.0.0-dev',
    bridgeMethods: ['context', 'query', 'invoke', 'subscribe', 'close'],
    features: [
      'auth.sessions',
      'spaces.invites',
      'chat.text',
      'chat.marks',
      'chat.quotes',
      'chat.media',
    ],
    limits: { roomCharacters: 100, historyPage: 100 },
    plugins: [
      {
        pluginId: 'coc7',
        implementationVersion: '0.1.0',
        contractVersion: '1',
        schemaVersion: '1',
        entry: 'plugin.js',
        contentDigest: 'mock-digest',
        capabilities: ['character.read', 'character.write', 'random.draw', 'chat.result'],
        dependencies: ['builtin.chat'],
        actions: [],
        queries: [],
        windows: [{ windowId: 'sheet', entry: 'window/index.html' }],
      },
    ],
  }),
];
