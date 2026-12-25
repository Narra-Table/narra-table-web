import { describe, expect, it } from 'vitest';
import type { Member, RoomMaskView } from '@/api/model';
import { parseCommandInput } from '../ui/composer/CommandAutocomplete';
import {
  buildMessageBlocks,
  exportComposerDoc,
  extractDraftFromBlocks,
  mergeTextNodes,
  runsToDoc,
  textNodesToDoc,
} from './richText';
import { buildMentionCandidates, buildMentionLookup } from './text';

describe('mergeTextNodes', () => {
  it('keeps a different color or style in its own node', () => {
    expect(
      mergeTextNodes([
        { type: 'text', text: '甲', color: 'accent' },
        { type: 'text', text: '乙', color: 'danger' },
        { type: 'text', text: '丙', bold: true },
        { type: 'text', text: '丁' },
      ]),
    ).toEqual([
      { type: 'text', text: '甲', color: 'accent' },
      { type: 'text', text: '乙', color: 'danger' },
      { type: 'text', text: '丙', bold: true },
      { type: 'text', text: '丁' },
    ]);
  });

  it('does not merge a ruby node with the neighbor', () => {
    expect(
      mergeTextNodes([
        { type: 'text', text: '克', ruby: 'Cthulhu', bold: true },
        { type: 'text', text: '苏', ruby: 'Cthulhu', bold: true },
      ]),
    ).toHaveLength(2);
  });

  it('merges adjacent runs that share style and have no ruby', () => {
    expect(
      mergeTextNodes([
        { type: 'text', text: '推', bold: true, color: 'info' },
        { type: 'text', text: '门', bold: true, color: 'info' },
      ]),
    ).toEqual([{ type: 'text', text: '推门', bold: true, color: 'info' }]);
  });

  it('keeps a different background in its own node', () => {
    expect(
      mergeTextNodes([
        { type: 'text', text: '甲', background: 'warning' },
        { type: 'text', text: '乙', background: 'danger' },
        { type: 'text', text: '丙', background: 'danger' },
      ]),
    ).toEqual([
      { type: 'text', text: '甲', background: 'warning' },
      { type: 'text', text: '乙丙', background: 'danger' },
    ]);
  });
});

describe('exportComposerDoc & v2 blocks serialization', () => {
  it('exports one paragraph with bold, lowercase color, background, ruby, and mention', () => {
    const exported = exportComposerDoc({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'mention',
              attrs: { targetId: 'user-kp', label: '守密人' },
            },
            {
              type: 'text',
              text: ' 克苏鲁',
              marks: [
                { type: 'bold' },
                { type: 'textColor', attrs: { color: '#9A3412' } },
                { type: 'textBackground', attrs: { background: '#FEF3C7' } },
                { type: 'ruby', attrs: { ruby: 'Cthulhu' } },
              ],
            },
          ],
        },
      ],
    });
    expect(exported.command).toBe(false);
    expect(exported.nodes).toEqual([
      { type: 'mention', targetId: 'user-kp', label: '守密人' },
      {
        type: 'text',
        text: ' 克苏鲁',
        bold: true,
        color: '#9a3412',
        background: '#fef3c7',
        ruby: 'Cthulhu',
      },
    ]);

    const blocks = buildMessageBlocks(exported.nodes, [
      {
        id: 'att-1',
        kind: 'image',
        source: { kind: 'asset', assetId: 'asset-1' },
        label: '古籍残页',
      },
    ]);
    expect(blocks).toEqual([
      {
        type: 'paragraph',
        children: [
          { type: 'mention', targetId: 'user-kp' },
          {
            type: 'text',
            text: ' 克苏鲁',
            marks: [
              { type: 'bold' },
              { type: 'color', value: '#9a3412' },
              { type: 'background', value: '#fef3c7' },
              { type: 'ruby', value: 'Cthulhu' },
            ],
          },
        ],
      },
      {
        type: 'image',
        source: { kind: 'asset', assetId: 'asset-1' },
        alt: '古籍残页',
      },
    ]);

    const roundTrip = extractDraftFromBlocks(blocks, new Map([['user-kp', '守密人']]));
    expect(roundTrip.runs).toEqual(exported.nodes);
    expect(roundTrip.attachments).toHaveLength(1);
    expect(roundTrip.attachments[0]?.source).toEqual({ kind: 'asset', assetId: 'asset-1' });
  });

  it('treats a leading dot as a command and preserves trailing whitespace in rawPlain for stage-2 autocomplete', () => {
    const exported = exportComposerDoc({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '  .ra 侦查 ', marks: [{ type: 'bold' }] }],
        },
      ],
    });
    expect(exported).toMatchObject({
      command: true,
      plain: '.ra 侦查',
      rawPlain: '  .ra 侦查 ',
    });

    for (const [input, expectedToken] of [
      ['.rc ', 'rc'],
      ['.ra ', 'ra'],
      ['.r ', 'r'],
    ] as const) {
      const cmdExport = exportComposerDoc({
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: input }] }],
      });
      expect(cmdExport.plain).toBe(input.trim());
      expect(cmdExport.rawPlain).toBe(input);
      expect(parseCommandInput(cmdExport.rawPlain)).toEqual({
        stage: 'usage',
        token: expectedToken,
      });
    }
  });

  it('reloads styled nodes into a single paragraph document', () => {
    const doc = textNodesToDoc([
      { type: 'text', text: '甲\n乙', bold: true, color: 'warning', ruby: 'jia' },
    ]);
    expect(doc.content?.[0]?.content?.map((node) => node.type)).toEqual([
      'text',
      'hardBreak',
      'text',
    ]);
    expect(exportComposerDoc(doc).nodes).toEqual([
      { type: 'text', text: '甲', bold: true, color: 'warning', ruby: 'jia' },
      { type: 'text', text: '\n' },
      { type: 'text', text: '乙', bold: true, color: 'warning', ruby: 'jia' },
    ]);
  });

  it('preserves targetKind across export, block serialization, edit extraction, and runsToDoc round-trip', () => {
    const exported = exportComposerDoc({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: '.ra 侦查 ' },
            {
              type: 'mention',
              attrs: { targetId: 'mask-role-1', label: '侦探周', targetKind: 'roleMask' },
            },
            { type: 'text', text: ' ' },
            {
              type: 'mention',
              attrs: { targetId: 'mask-self-kp', label: '苏晚', targetKind: 'selfMask' },
            },
          ],
        },
      ],
    });
    expect(exported.nodes).toEqual([
      { type: 'text', text: '.ra 侦查 ' },
      { type: 'mention', targetId: 'mask-role-1', targetKind: 'roleMask', label: '侦探周' },
      { type: 'text', text: ' ' },
      { type: 'mention', targetId: 'mask-self-kp', targetKind: 'selfMask', label: '苏晚' },
    ]);

    const blocks = buildMessageBlocks(exported.nodes);
    expect(blocks).toEqual([
      {
        type: 'paragraph',
        children: [
          { type: 'text', text: '.ra 侦查 ' },
          { type: 'mention', targetId: 'mask-role-1', targetKind: 'roleMask' },
          { type: 'text', text: ' ' },
          { type: 'mention', targetId: 'mask-self-kp', targetKind: 'selfMask' },
        ],
      },
    ]);

    const labels = new Map([
      ['mask-role-1', '侦探周'],
      ['mask-self-kp', '苏晚'],
    ]);
    const extracted = extractDraftFromBlocks(blocks, labels);
    expect(extracted.runs).toEqual(exported.nodes);

    const rebuiltDoc = runsToDoc(extracted.runs);
    expect(exportComposerDoc(rebuiltDoc).nodes).toEqual(exported.nodes);
  });
});

describe('buildMentionLookup & buildMentionCandidates', () => {
  const members: Member[] = [
    { userId: 'u-1', name: '林默', isOwner: false, joined: true, role: 'member' },
    { userId: 'u-2', name: '苏晚', isOwner: true, joined: true, role: 'owner' },
    { userId: 'u-3', name: '陆沉', isOwner: false, joined: true, role: 'member' },
  ];

  const masks: RoomMaskView[] = [
    {
      maskId: 'mask-role-1',
      name: '月见璃',
      kind: 'role',
      canUse: true,
      isOwner: true,
      revision: '1',
      createdAt: '2026-01-01T00:00:00Z',
      avatars: [],
      activeRoomCharacterId: 'rc-1',
      characters: [
        {
          roomCharacterId: 'rc-1',
          kind: 'character',
          ruleId: 'coc7',
          name: '月见璃·道士卡',
          revision: '1',
          isActive: true,
          canAct: true,
        },
      ],
    },
    {
      maskId: 'mask-role-npc',
      name: '沈燕书',
      kind: 'role',
      canUse: false,
      isOwner: false,
      revision: '1',
      createdAt: '2026-01-01T00:00:00Z',
      avatars: [],
      characters: [],
    },
    {
      maskId: 'mask-self-u1',
      name: '林默',
      kind: 'self',
      selfUserId: 'u-1',
      canUse: true,
      isOwner: true,
      revision: '1',
      createdAt: '2026-01-01T00:00:00Z',
      avatars: [],
      characters: [],
    },
    {
      maskId: 'mask-self-u2',
      name: '苏晚',
      kind: 'self',
      selfUserId: 'u-2',
      canUse: false,
      isOwner: false,
      revision: '1',
      createdAt: '2026-01-01T00:00:00Z',
      avatars: [],
      characters: [],
    },
  ];

  it('builds structured lookup and grouped candidates aligned to roomMasks with account fallback only when self mask is absent', () => {
    const lookup = buildMentionLookup({
      roomMasks: masks,
      roomMembers: members,
      roomCharacters: [],
      currentUserId: 'u-1',
      currentUserName: '林默',
    });
    expect(lookup.get('mask-role-1')).toMatchObject({
      label: '月见璃',
      kind: 'roleMask',
      activeCardName: '月见璃·道士卡',
    });
    expect(lookup.get('mask-self-u1')).toMatchObject({
      label: '林默',
      kind: 'selfMask',
      ownerUserId: 'u-1',
    });
    expect(lookup.get('u-3')).toMatchObject({
      label: '陆沉',
      kind: 'account',
      ownerUserId: 'u-3',
    });

    const candidates = buildMentionCandidates({
      roomMasks: masks,
      roomMembers: members,
      currentUserId: 'u-1',
    });
    expect(candidates).toEqual([
      {
        id: 'mask-role-1',
        label: '月见璃',
        targetKind: 'roleMask',
        subtitle: '卡：月见璃·道士卡',
        avatarSource: undefined,
      },
      {
        id: 'mask-role-npc',
        label: '沈燕书',
        targetKind: 'roleMask',
        subtitle: '角色面具',
        avatarSource: undefined,
      },
      {
        id: 'mask-self-u1',
        label: '林默',
        targetKind: 'selfMask',
        subtitle: '本人',
        avatarSource: undefined,
        isSelf: true,
      },
      {
        id: 'mask-self-u2',
        label: '苏晚',
        targetKind: 'selfMask',
        subtitle: 'KP',
        avatarSource: undefined,
        isSelf: false,
      },
      // u-3 has no self mask loaded -> falls back to account
      {
        id: 'u-3',
        label: '陆沉',
        targetKind: 'account',
        subtitle: '成员',
        avatarSource: undefined,
        isSelf: false,
      },
    ]);
  });
});
