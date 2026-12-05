import { describe, expect, it } from 'vitest';
import {
  buildMessageBlocks,
  exportComposerDoc,
  extractDraftFromBlocks,
  mergeTextNodes,
  textNodesToDoc,
} from './richText';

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

  it('treats a leading dot as a command', () => {
    const exported = exportComposerDoc({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '  .ra 侦查 ', marks: [{ type: 'bold' }] }],
        },
      ],
    });
    expect(exported).toMatchObject({ command: true, plain: '.ra 侦查' });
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
});
