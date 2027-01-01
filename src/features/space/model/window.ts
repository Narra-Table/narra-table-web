export const WINDOW_KINDS = [
  'chat',
  'clues',
  'initiative',
  'map',
  'characters',
  'members',
  'rule',
] as const;

export type WindowKind = (typeof WINDOW_KINDS)[number];

export interface WindowInfo {
  title: string;
  width: number;
}

export const WINDOW_INFO: Record<WindowKind, WindowInfo> = {
  chat: { title: '聊天', width: 1 / 2 },
  clues: { title: '线索板', width: 1 / 2 },
  initiative: { title: '先攻表', width: 1 / 2 },
  map: { title: '格子地图', width: 1 / 2 },
  characters: { title: '面具与卡', width: 1 / 2 },
  members: { title: '房间与成员', width: 1 / 2 },
  rule: { title: '规则窗口', width: 1 / 2 },
};

export function isSpaceWindowKind(value: string): value is WindowKind {
  return (WINDOW_KINDS as readonly string[]).includes(value);
}
