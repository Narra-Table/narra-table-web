import { getSpacesMockHandler, getRoomsMockHandler } from './index.msw';

export const spaceHandlers = [
  getSpacesMockHandler([
    {
      spaceId: 'space-arkham',
      name: '阿卡姆雨夜档案',
      ownerId: 'user-mock-1',
      firstRoomId: 'room-main',
      pluginId: 'coc7',
      pluginVersion: '0.1.0',
      frozen: false,
    },
  ]),
  getRoomsMockHandler([
    {
      roomId: 'room-main',
      spaceId: 'space-arkham',
      name: '主房间',
      joined: true,
    },
  ]),
];
