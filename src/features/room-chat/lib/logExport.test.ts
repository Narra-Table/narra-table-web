import { describe, expect, it, vi } from 'vitest';
import type { Page } from '@/api/model';
import { isMessageUnveiled, isOocMessage, messageParagraphText } from '../model/text';
import type { RoomMessage } from '../model/types';
import {
  buildExportFilename,
  downloadLogFile,
  escapeHtml,
  fetchAllRoomMessages,
  formatExportTimestamp,
  formatMessagesAsHtml,
  formatMessagesAsMarkdown,
  formatMessagesAsText,
  formatRoomLog,
  isEmptyOrDeletedMessage,
} from './logExport';

function makeMessage(overrides: Partial<RoomMessage> & { messageId: string }): RoomMessage {
  return {
    roomId: 'room-1',
    revision: '1',
    position: 1024,
    source: 'user',
    createdAt: '2026-06-15T12:30:45Z',
    canEdit: false,
    canDelete: false,
    canRecall: false,
    canRestore: false,
    audience: { kind: 'room' },
    senderSnapshot: { name: '林默', avatar: '' },
    blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '测试发言' }] }],
    ...overrides,
  };
}

describe('logExport formatting & filtering', () => {
  const memberNames = new Map([
    ['u-1', '林默'],
    ['u-2', '苏晚'],
  ]);
  const mentionLabels = new Map([
    ['u-1', '林默'],
    ['c-1', '侦探周'],
  ]);
  const exportedAt = new Date('2026-06-15T14:00:00Z');

  it('formats plain text logs with timestamps, audience tags, quotes, mentions, and media blocks', () => {
    const msgs: RoomMessage[] = [
      makeMessage({
        messageId: 'm-1',
        createdAt: '2026-06-15T12:00:00Z',
        senderSnapshot: { name: '守密人', avatar: '' },
        audience: { kind: 'kp' },
        blocks: [
          {
            type: 'paragraph',
            children: [
              { type: 'text', text: '你听见门外传来低语，提醒 ' },
              { type: 'mention', targetId: 'c-1' },
            ],
          },
          {
            type: 'image',
            source: { kind: 'asset', assetId: 'a-1' },
            alt: '地下室平面图',
          },
        ],
      }),
      makeMessage({
        messageId: 'm-2',
        createdAt: '2026-06-15T12:05:00Z',
        editedAt: '2026-06-15T12:06:00Z',
        senderSnapshot: { name: '侦探周', avatar: '' },
        audience: { kind: 'members', memberIds: ['u-1', 'u-2'] },
        quote: {
          available: true,
          messageId: 'm-1',
          senderSnapshot: { name: '守密人', avatar: '' },
          previewText: '你听见门外传来低语',
        },
        blocks: [
          { type: 'paragraph', children: [{ type: 'text', text: '我悄悄握紧手电筒。' }] },
          { type: 'audio', source: { kind: 'asset', assetId: 'a-2' }, title: '环境雨声' },
        ],
      }),
    ];

    const output = formatMessagesAsText(msgs, {
      roomName: '阿卡姆图书馆',
      includeTimestamp: true,
      includeAudience: true,
      skipEmptyOrDeleted: true,
      exportedAt,
      memberNames,
      mentionLabels,
    });

    const ts1 = formatExportTimestamp('2026-06-15T12:00:00Z');
    const ts2 = formatExportTimestamp('2026-06-15T12:05:00Z');

    expect(output).toContain('=== 阿卡姆图书馆 跑团记录 ===');
    expect(output).toContain('共 2 条消息');
    expect(output).toContain(`[${ts1}] 守密人 [仅 KP 可见]：`);
    expect(output).toContain('你听见门外传来低语，提醒 @侦探周');
    expect(output).toContain('[图片] 地下室平面图');
    expect(output).toContain(`[${ts2}] 侦探周 [私语：林默、苏晚（含 KP）] (已编辑)：`);
    expect(output).toContain('  > 引用 守密人：你听见门外传来低语');
    expect(output).toContain('我悄悄握紧手电筒。');
    expect(output).toContain('[音频] 环境雨声');
  });

  it('clarifies KP visibility for secret rolls and whispers with or without ownerId', () => {
    const secretRoll = makeMessage({
      messageId: 'm-secret',
      audience: { kind: 'members', memberIds: ['u-1'] },
    });
    const whisperWithoutKp = makeMessage({
      messageId: 'm-whisper',
      audience: { kind: 'members', memberIds: ['u-1', 'u-2'] },
    });
    const kpOnlyMember = makeMessage({
      messageId: 'm-kp-member',
      audience: { kind: 'members', memberIds: ['u-2'] },
    });

    const withoutOwner = formatMessagesAsText([secretRoll, whisperWithoutKp], {
      includeTimestamp: false,
      includeAudience: true,
      skipEmptyOrDeleted: true,
      exportedAt,
      memberNames,
    });
    expect(withoutOwner).toContain('[暗骰：林默 与 KP]');
    expect(withoutOwner).toContain('[私语：林默、苏晚（含 KP）]');

    const withOwner = formatMessagesAsText([secretRoll, whisperWithoutKp, kpOnlyMember], {
      includeTimestamp: false,
      includeAudience: true,
      skipEmptyOrDeleted: true,
      exportedAt,
      memberNames,
      ownerId: 'u-2',
    });
    expect(withOwner).toContain('[暗骰：林默 与 KP]');
    expect(withOwner).toContain('[私语：林默、苏晚]：');
    expect(withOwner).toContain('[仅 KP 可见]');
  });

  it('omits timestamps and audience markers when toggled off', () => {
    const msgs: RoomMessage[] = [
      makeMessage({
        messageId: 'm-1',
        createdAt: '2026-06-15T12:00:00Z',
        audience: { kind: 'kp' },
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '秘密线索' }] }],
      }),
    ];

    const txt = formatRoomLog(msgs, {
      format: 'txt',
      roomName: '密室',
      includeTimestamp: false,
      includeAudience: false,
      skipEmptyOrDeleted: true,
      exportedAt,
    });
    expect(txt).toContain('林默：');
    expect(txt).not.toContain('仅 KP 可见');
    expect(txt).not.toContain(`[${formatExportTimestamp('2026-06-15T12:00:00Z')}]`);

    const md = formatRoomLog(msgs, {
      format: 'md',
      roomName: '密室',
      includeTimestamp: false,
      includeAudience: false,
      skipEmptyOrDeleted: true,
      exportedAt,
    });
    expect(md).toContain('**林默**');
    expect(md).not.toContain('仅 KP 可见');
    expect(md).not.toContain(`\`${formatExportTimestamp('2026-06-15T12:00:00Z')}\``);
  });

  it('formats Markdown logs preserving inline marks and escaping special chars', () => {
    const msgs: RoomMessage[] = [
      makeMessage({
        messageId: 'm-md',
        audience: { kind: 'kp' },
        blocks: [
          {
            type: 'paragraph',
            children: [
              { type: 'text', text: '重要线索', marks: [{ type: 'bold' }] },
              { type: 'text', text: ' 与 ' },
              {
                type: 'text',
                text: '禁忌之书',
                marks: [{ type: 'italic' }, { type: 'ruby', value: '死灵之书' }],
              },
              { type: 'text', text: ' ' },
              { type: 'text', text: '旧线索', marks: [{ type: 'strike' }] },
            ],
          },
        ],
      }),
    ];

    const md = formatMessagesAsMarkdown(msgs, {
      roomName: '密大档案馆',
      includeTimestamp: true,
      includeAudience: true,
      skipEmptyOrDeleted: true,
      exportedAt,
      memberNames,
      mentionLabels,
    });

    expect(md).toContain('# 密大档案馆 跑团记录');
    expect(md).toContain('`[仅 KP 可见]`');
    expect(md).toContain('**重要线索** 与 *禁忌之书（死灵之书）* ~~旧线索~~');
  });

  it('skips or retains empty and deleted messages according to skipEmptyOrDeleted', () => {
    const normal = makeMessage({
      messageId: 'm-normal',
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '正常消息' }] }],
    });
    const emptyBlocks = makeMessage({
      messageId: 'm-empty',
      blocks: [],
    });
    const nullBlocks = makeMessage({
      messageId: 'm-null',
      blocks: null,
    });
    const blankText = makeMessage({
      messageId: 'm-blank',
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '   ' }] }],
    });

    expect(isEmptyOrDeletedMessage(normal)).toBe(false);
    expect(isEmptyOrDeletedMessage(emptyBlocks)).toBe(true);
    expect(isEmptyOrDeletedMessage(nullBlocks)).toBe(true);
    expect(isEmptyOrDeletedMessage(blankText)).toBe(true);

    const skipped = formatMessagesAsText([normal, emptyBlocks, nullBlocks, blankText], {
      includeTimestamp: false,
      includeAudience: false,
      skipEmptyOrDeleted: true,
      exportedAt,
    });
    expect(skipped).toContain('共 1 条消息');
    expect(skipped).not.toContain('[已删除或空消息]');

    const kept = formatMessagesAsText([normal, emptyBlocks, nullBlocks], {
      includeTimestamp: false,
      includeAudience: false,
      skipEmptyOrDeleted: false,
      exportedAt,
    });
    expect(kept).toContain('共 3 条消息');
    expect(kept).toContain('[已删除或空消息]');

    const recalledMsg = makeMessage({
      messageId: 'm-recalled',
      recalled: true,
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '被撤回的内容' }] }],
    });
    expect(isEmptyOrDeletedMessage(recalledMsg)).toBe(true);
    const exportedWithRecalled = formatMessagesAsText([normal, recalledMsg], {
      includeTimestamp: false,
      includeAudience: false,
      skipEmptyOrDeleted: false,
      exportedAt,
    });
    expect(exportedWithRecalled).toContain('共 1 条消息');
    expect(exportedWithRecalled).not.toContain('被撤回的内容');
  });

  it('builds sanitized filenames with room name and date', () => {
    const fixedDate = new Date(2026, 11, 19, 10, 0, 0);
    expect(buildExportFilename('阿卡姆：深夜/密室?', 'md', fixedDate)).toBe(
      '阿卡姆：深夜-密室-2026-12-19.md',
    );
    expect(buildExportFilename('  CoC 7th   Session 1  ', 'txt', fixedDate)).toBe(
      'CoC-7th-Session-1-2026-12-19.txt',
    );
    expect(buildExportFilename('星之彩战报', 'html', fixedDate)).toBe('星之彩战报-2026-12-19.html');
    expect(buildExportFilename('   ', 'txt', fixedDate)).toBe('room-log-2026-12-19.txt');
  });

  it('formats standalone HTML report with IC/OOC/result cards, quotes, unveil badges, and strict XSS escaping', () => {
    const msgs: RoomMessage[] = [
      makeMessage({
        messageId: 'm-ic',
        createdAt: '2026-06-15T12:00:00Z',
        senderSnapshot: { name: '林默<script>alert(1)</script>', avatar: '' },
        audience: { kind: 'members', memberIds: ['u-1'] },
        blocks: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'text',
                text: '发现 <img src=x onerror=alert(2)> 符文',
                marks: [{ type: 'bold' }],
              },
              {
                type: 'text',
                text: '拉莱耶',
                marks: [{ type: 'ruby', value: "<b>R'lyeh</b>" }],
              },
            ],
          },
          {
            type: 'image',
            source: { kind: 'asset', assetId: 'img-1' },
            alt: '现场照片"><svg onload=alert(3)>',
          },
        ],
      }),
      makeMessage({
        messageId: 'm-ooc',
        createdAt: '2026-06-15T12:02:00Z',
        senderSnapshot: { name: '苏晚', avatar: '' },
        ooc: true,
        blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '场外确认下检定难度' }] }],
      }),
      makeMessage({
        messageId: 'm-result',
        source: 'result',
        createdAt: '2026-06-15T12:05:00Z',
        senderSnapshot: { name: '规则引擎', avatar: '' },
        audience: { kind: 'kp' },
        quote: {
          available: true,
          messageId: 'm-ic',
          senderSnapshot: { name: '林默<script>', avatar: '' },
          previewText: '引用 <b>危险</b> 内容',
        },
        blocks: [
          {
            type: 'paragraph',
            children: [{ type: 'text', text: '侦查检定：1D100 = 18 / 60（极难成功）' }],
          },
        ],
      }),
    ];

    const html = formatRoomLog(msgs, {
      format: 'html',
      roomName: '密大图书馆 <script>evil()</script>',
      includeTimestamp: true,
      includeAudience: true,
      skipEmptyOrDeleted: true,
      exportedAt,
      memberNames,
      mentionLabels,
      spaceUnveiledAt: '2026-06-15T12:03:00Z',
    });

    // Standalone HTML5 + dark/light adaptive styles
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('<meta charset="utf-8" />');
    expect(html).toContain('@media (prefers-color-scheme: dark)');

    // Distinct blocks for IC, OOC, and rule result + quote
    expect(html).toContain('class="entry entry-ic"');
    expect(html).toContain('class="entry entry-ooc"');
    expect(html).toContain('class="entry entry-result"');
    expect(html).toContain('规则判定结果');
    expect(html).toContain('<blockquote class="quote">');

    // Unveiled vs still-secret badges
    expect(html).toContain('class="badge badge-unveiled">已揭幕 · 原暗骰：林默 与 KP</span>');
    expect(html).toContain('class="badge badge-secret">仅 KP 可见</span>');

    // Strict XSS escaping across all user-controlled fields
    expect(html).not.toContain('<script>');
    expect(html).not.toContain('<img src=x');
    expect(html).not.toContain('<svg onload');
    expect(html).toContain(escapeHtml('密大图书馆 <script>evil()</script>'));
    expect(html).toContain(escapeHtml('发现 <img src=x onerror=alert(2)> 符文'));
    expect(html).toContain(escapeHtml('现场照片"><svg onload=alert(3)>'));
    expect(html).toContain(escapeHtml('引用 <b>危险</b> 内容'));

    // Direct helper matches formatRoomLog
    expect(
      formatMessagesAsHtml(msgs, {
        roomName: '密大图书馆 <script>evil()</script>',
        includeTimestamp: true,
        includeAudience: true,
        skipEmptyOrDeleted: true,
        exportedAt,
        memberNames,
        mentionLabels,
        spaceUnveiledAt: '2026-06-15T12:03:00Z',
      }),
    ).toBe(html);
  });

  it('emits distinct CSS classes in HTML export for roleMask vs selfMask mentions', () => {
    const msgs: RoomMessage[] = [
      makeMessage({
        messageId: 'm-mention-html',
        blocks: [
          {
            type: 'paragraph',
            children: [
              { type: 'mention', targetId: 'mask-role', targetKind: 'roleMask' },
              { type: 'text', text: ' 与 ' },
              { type: 'mention', targetId: 'mask-self', targetKind: 'selfMask' },
            ],
          },
        ],
      }),
    ];

    const html = formatMessagesAsHtml(msgs, {
      roomName: '提及测试',
      includeTimestamp: false,
      includeAudience: false,
      skipEmptyOrDeleted: true,
      exportedAt,
      mentionMeta: new Map([
        [
          'mask-role',
          { id: 'mask-role', label: '月见璃', kind: 'roleMask', activeCardName: '主卡' },
        ],
        ['mask-self', { id: 'mask-self', label: '苏晚', kind: 'selfMask', ownerUserId: 'u-2' }],
      ]),
    });

    expect(html).toContain('class="mention mention-role"');
    expect(html).toContain('>@月见璃</span>');
    expect(html).toContain('class="mention mention-self"');
    expect(html).toContain('>@苏晚</span>');
  });

  it('downloads html files with text/html;charset=utf-8 mime type', () => {
    const blobs: Blob[] = [];
    const OriginalBlob = globalThis.Blob;
    const createObjectUrl = vi.fn((blob: Blob) => {
      blobs.push(blob);
      return 'blob:html-export';
    });
    const revokeObjectUrl = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: createObjectUrl,
      revokeObjectURL: revokeObjectUrl,
    });
    const fakeLink = {
      href: '',
      download: '',
      hidden: false,
      click: vi.fn(),
    };
    const fakeDocument = {
      createElement: vi.fn(() => fakeLink),
      body: {
        appendChild: vi.fn(),
        removeChild: vi.fn(),
      },
    };
    vi.stubGlobal('document', fakeDocument);

    try {
      downloadLogFile('<!DOCTYPE html><html></html>', 'report.html', 'html');
      expect(blobs).toHaveLength(1);
      expect(blobs[0]!.type).toBe('text/html;charset=utf-8');
      expect(fakeLink.download).toBe('report.html');
      expect(fakeLink.click).toHaveBeenCalledOnce();
      expect(revokeObjectUrl).toHaveBeenCalledWith('blob:html-export');
    } finally {
      vi.stubGlobal('Blob', OriginalBlob);
      vi.unstubAllGlobals();
    }
  });
});

describe('fetchAllRoomMessages pagination', () => {
  it('fetches multiple pages backwards and returns deduplicated chronological messages', async () => {
    const page1: Page = {
      items: [
        makeMessage({ messageId: 'm-5', createdAt: '2026-06-15T12:05:00Z' }),
        makeMessage({ messageId: 'm-4', createdAt: '2026-06-15T12:04:00Z' }),
      ],
      hasMore: true,
      nextCursor: 'cursor-1',
      orderRevision: '1',
    };
    const page2: Page = {
      items: [
        makeMessage({ messageId: 'm-4', createdAt: '2026-06-15T12:04:00Z' }), // overlap duplicate
        makeMessage({ messageId: 'm-3', createdAt: '2026-06-15T12:03:00Z' }),
        makeMessage({ messageId: 'm-2', createdAt: '2026-06-15T12:02:00Z' }),
      ],
      hasMore: true,
      nextCursor: 'cursor-2',
      orderRevision: '1',
    };
    const page3: Page = {
      items: [makeMessage({ messageId: 'm-1', createdAt: '2026-06-15T12:01:00Z' })],
      hasMore: false,
      nextCursor: '',
      orderRevision: '1',
    };

    const fetchPage = vi
      .fn<(roomId: string, params: { cursor?: string; limit: number }) => Promise<Page>>()
      .mockResolvedValueOnce(page1)
      .mockResolvedValueOnce(page2)
      .mockResolvedValueOnce(page3);

    const progressEvents: Array<{ loadedCount: number; pageCount: number }> = [];
    const result = await fetchAllRoomMessages('room-1', {
      pageSize: 2,
      fetchPage,
      onProgress: (p) => progressEvents.push(p),
    });

    expect(fetchPage).toHaveBeenCalledTimes(3);
    expect(fetchPage).toHaveBeenNthCalledWith(1, 'room-1', { limit: 2 }, undefined);
    expect(fetchPage).toHaveBeenNthCalledWith(
      2,
      'room-1',
      { cursor: 'cursor-1', limit: 2 },
      undefined,
    );
    expect(fetchPage).toHaveBeenNthCalledWith(
      3,
      'room-1',
      { cursor: 'cursor-2', limit: 2 },
      undefined,
    );

    expect(result.truncated).toBe(false);
    expect(result.pageCount).toBe(3);
    expect(result.messages.map((m) => m.messageId)).toEqual(['m-1', 'm-2', 'm-3', 'm-4', 'm-5']);
    expect(progressEvents).toEqual([
      { loadedCount: 2, pageCount: 1 },
      { loadedCount: 4, pageCount: 2 },
      { loadedCount: 5, pageCount: 3 },
    ]);
  });

  it('enforces maxPages and maxMessages caps and guards against repeated cursors', async () => {
    const fetchPage = vi.fn().mockResolvedValue({
      items: [makeMessage({ messageId: 'm-2' }), makeMessage({ messageId: 'm-1' })],
      hasMore: true,
      nextCursor: 'same-cursor',
      orderRevision: '1',
    });

    const result = await fetchAllRoomMessages('room-1', {
      maxPages: 5,
      fetchPage,
    });
    expect(result.truncated).toBe(true);
    expect(fetchPage).toHaveBeenCalledTimes(2);

    const capFetch = vi
      .fn()
      .mockResolvedValueOnce({
        items: [makeMessage({ messageId: 'm-4' }), makeMessage({ messageId: 'm-3' })],
        hasMore: true,
        nextCursor: 'c-1',
        orderRevision: '1',
      })
      .mockResolvedValueOnce({
        items: [makeMessage({ messageId: 'm-2' }), makeMessage({ messageId: 'm-1' })],
        hasMore: true,
        nextCursor: 'c-2',
        orderRevision: '1',
      });
    const capped = await fetchAllRoomMessages('room-1', {
      maxMessages: 3,
      fetchPage: capFetch,
    });
    expect(capped.truncated).toBe(true);
    expect(capped.messages.map((m) => m.messageId)).toEqual(['m-2', 'm-3', 'm-4']);
  });

  it('aborts cleanly when signal is aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const fetchPage = vi.fn();

    await expect(
      fetchAllRoomMessages('room-1', { signal: controller.signal, fetchPage }),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchPage).not.toHaveBeenCalled();
  });
});

describe('OOC & paragraph text helpers', () => {
  it('determines OOC strictly from persisted message.ooc while ignoring rule results and invocations', () => {
    expect(isOocMessage({ ooc: true, source: 'user' })).toBe(true);
    expect(isOocMessage({ ooc: false, source: 'user' })).toBe(false);
    expect(isOocMessage({ source: 'user' })).toBe(false);
    expect(isOocMessage({ ooc: true, source: 'user', invocationId: 'inv-1' })).toBe(false);
    expect(isOocMessage({ ooc: true, source: 'result' })).toBe(false);
    expect(isOocMessage(null)).toBe(false);
  });

  it('filters persisted OOC messages during export when excludeOoc is enabled while keeping parenthesized IC speech', () => {
    const icWithParens = makeMessage({
      messageId: 'm-ic-parens',
      ooc: false,
      blocks: [
        { type: 'paragraph', children: [{ type: 'text', text: '（他默不作声地退后一步）' }] },
      ],
    });
    const plainOoc = makeMessage({
      messageId: 'm-plain-ooc',
      ooc: true,
      blocks: [{ type: 'paragraph', children: [{ type: 'text', text: '大家先休息五分钟' }] }],
    });

    const filtered = formatMessagesAsText([icWithParens, plainOoc], {
      includeTimestamp: false,
      includeAudience: false,
      skipEmptyOrDeleted: true,
      excludeOoc: true,
      exportedAt: new Date('2026-06-15T14:00:00Z'),
    });
    expect(filtered).toContain('共 1 条消息');
    expect(filtered).toContain('（他默不作声地退后一步）');
    expect(filtered).not.toContain('大家先休息五分钟');
  });

  it('extracts only paragraph plain text for clipboard copying', () => {
    const labels = new Map([['u-1', '林默']]);
    const text = messageParagraphText(
      [
        {
          type: 'paragraph',
          children: [
            { type: 'text', text: '你好 ' },
            { type: 'mention', targetId: 'u-1' },
          ],
        },
        { type: 'image', source: { kind: 'asset', assetId: 'a-1' }, alt: '线索图' },
        { type: 'paragraph', children: [{ type: 'text', text: '第二段文本' }] },
      ],
      labels,
    );
    expect(text).toBe('你好 @林默\n第二段文本');
  });

  it('determines unveiled status strictly by non-room audience and createdAt <= spaceUnveiledAt', () => {
    expect(
      isMessageUnveiled(
        { audience: { kind: 'room' }, createdAt: '2026-06-15T12:00:00Z' },
        '2026-06-15T12:05:00Z',
      ),
    ).toBe(false);
    expect(
      isMessageUnveiled({ audience: { kind: 'kp' }, createdAt: '2026-06-15T12:00:00Z' }, undefined),
    ).toBe(false);
    expect(
      isMessageUnveiled(
        { audience: { kind: 'kp' }, createdAt: '2026-06-15T12:05:00Z' },
        '2026-06-15T12:05:00Z',
      ),
    ).toBe(true);
    expect(
      isMessageUnveiled(
        { audience: { kind: 'members', memberIds: ['u-1'] }, createdAt: '2026-06-15T12:06:00Z' },
        '2026-06-15T12:05:00Z',
      ),
    ).toBe(false);
  });
});
