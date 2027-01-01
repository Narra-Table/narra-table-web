import { getSpacesMockHandler, getRoomsMockHandler } from './index.msw';

export const spaceHandlers = [
  getSpacesMockHandler([
    {
      spaceId: 'space-arkham',
      name: '阿卡姆雨夜档案',
      description: '1926 年秋，阿卡姆的暴雨连绵不断。',
      ownerId: 'user-mock-1',
      firstRoomId: 'room-main',
      pluginId: 'coc7',
      pluginVersion: '0.1.0',
      allowCustomBotMask: false,
      frozen: false,
      archived: false,
      myRole: 'owner',
    },
  ]),
  getRoomsMockHandler([
    {
      roomId: 'room-main',
      spaceId: 'space-arkham',
      name: '主房间',
      description: '',
      visibility: 'space',
      unreadCount: 0,
      orderRevision: '0',
      joined: true,
    },
  ]),
];
