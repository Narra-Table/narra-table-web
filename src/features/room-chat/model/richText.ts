import type {
  ComposerRun,
  InlineChild,
  InlineMark,
  MentionMeta,
  MentionRun,
  MentionTargetKind,
  RoomBlock,
  StagedAttachment,
  TextRun,
} from './types';

export interface ComposerMark {
  type: string;
  attrs?: { color?: string; background?: string; ruby?: string };
}

export interface ComposerNode {
  type?: string;
  text?: string;
  attrs?: { targetId?: string; label?: string; targetKind?: MentionTargetKind };
  marks?: ComposerMark[];
  content?: ComposerNode[];
}

const MENTION_TARGET_KINDS = new Set<MentionTargetKind>([
  'selfMask',
  'roleMask',
  'account',
  'roomCharacter',
]);

export function normalizeMentionTargetKind(value: unknown): MentionTargetKind | undefined {
  if (typeof value !== 'string') return undefined;
  return MENTION_TARGET_KINDS.has(value as MentionTargetKind)
    ? (value as MentionTargetKind)
    : undefined;
}

export const THEME_COLORS = ['accent', 'danger', 'warning', 'success', 'info'] as const;

export type ThemeColor = (typeof THEME_COLORS)[number];

export const THEME_TEXT_CLASS: Record<ThemeColor, string> = {
  accent: 'text-accent',
  danger: 'text-danger',
  warning: 'text-warning',
  success: 'text-success',
  info: 'text-info',
};

export const THEME_BG_CLASS: Record<ThemeColor, string> = {
  accent: 'bg-accent',
  danger: 'bg-danger',
  warning: 'bg-warning',
  success: 'bg-success',
  info: 'bg-info',
};

export function isThemeColor(value: string): value is ThemeColor {
  return (THEME_COLORS as readonly string[]).includes(value);
}

export function normalizeColor(value: string | undefined | null): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  if (isThemeColor(trimmed)) return trimmed;
  const match = /^#([0-9a-fA-F]{6})$/.exec(trimmed);
  if (!match?.[1]) return undefined;
  return `#${match[1].toLowerCase()}`;
}

function sameStyle(left: TextRun, right: TextRun): boolean {
  return (
    Boolean(left.bold) === Boolean(right.bold) &&
    Boolean(left.italic) === Boolean(right.italic) &&
    Boolean(left.underline) === Boolean(right.underline) &&
    Boolean(left.strikethrough) === Boolean(right.strikethrough) &&
    (left.color ?? '') === (right.color ?? '') &&
    (left.background ?? '') === (right.background ?? '')
  );
}

function copyTextRun(node: TextRun): TextRun {
  const next: TextRun = { type: 'text', text: node.text };
  if (node.bold) next.bold = true;
  if (node.italic) next.italic = true;
  if (node.underline) next.underline = true;
  if (node.strikethrough) next.strikethrough = true;
  if (node.color) next.color = node.color;
  if (node.background) next.background = node.background;
  if (node.ruby) next.ruby = node.ruby;
  return next;
}

function copyRun(node: ComposerRun): ComposerRun {
  if (node.type === 'mention') {
    return {
      type: 'mention',
      targetId: node.targetId,
      ...(node.targetKind ? { targetKind: node.targetKind } : {}),
      ...(node.label ? { label: node.label } : {}),
    };
  }
  return copyTextRun(node);
}

export function mergeTextNodes(nodes: readonly TextRun[]): TextRun[] {
  const merged: TextRun[] = [];
  for (const node of nodes) {
    if (!node.text && !node.ruby) continue;
    const previous = merged.at(-1);
    if (previous && !previous.ruby && !node.ruby && sameStyle(previous, node)) {
      previous.text += node.text;
      continue;
    }
    merged.push(copyTextRun(node));
  }
  return merged;
}

export function mergeRuns(nodes: readonly ComposerRun[]): ComposerRun[] {
  const merged: ComposerRun[] = [];
  for (const node of nodes) {
    if (node.type === 'mention') {
      if (node.targetId) merged.push(copyRun(node));
      continue;
    }
    if (!node.text && !node.ruby) continue;
    const previous = merged.at(-1);
    if (
      previous &&
      previous.type === 'text' &&
      !previous.ruby &&
      !node.ruby &&
      sameStyle(previous, node)
    ) {
      previous.text += node.text;
      continue;
    }
    merged.push(copyTextRun(node));
  }
  return merged;
}

export function trimRuns(nodes: readonly ComposerRun[]): ComposerRun[] {
  const next = nodes.map((node) => copyRun(node));
  const blank = (node: ComposerRun | undefined) =>
    Boolean(node && node.type === 'text' && !node.ruby && !node.text.trim());
  while (blank(next[0])) next.shift();
  while (blank(next.at(-1))) next.pop();
  const first = next[0];
  if (first && first.type === 'text') first.text = first.text.trimStart();
  const last = next.at(-1);
  if (last && last.type === 'text') last.text = last.text.trimEnd();
  return next.filter((node) =>
    node.type === 'mention' ? Boolean(node.targetId) : node.text.length > 0 || Boolean(node.ruby),
  );
}

function marksOf(node: ComposerNode): Partial<TextRun> {
  const marks: Partial<TextRun> = {};
  for (const mark of node.marks ?? []) {
    if (mark.type === 'bold') marks.bold = true;
    if (mark.type === 'italic') marks.italic = true;
    if (mark.type === 'underline') marks.underline = true;
    if (mark.type === 'strike') marks.strikethrough = true;
    if (mark.type === 'textColor') {
      const color = normalizeColor(
        typeof mark.attrs?.color === 'string' ? mark.attrs.color : undefined,
      );
      if (color) marks.color = color;
    }
    if (mark.type === 'textBackground') {
      const background = normalizeColor(
        typeof mark.attrs?.background === 'string' ? mark.attrs.background : undefined,
      );
      if (background) marks.background = background;
    }
    if (mark.type === 'ruby') {
      const ruby = typeof mark.attrs?.ruby === 'string' ? mark.attrs.ruby.trim().slice(0, 32) : '';
      if (ruby) marks.ruby = ruby;
    }
  }
  return marks;
}

function pushText(nodes: ComposerRun[], text: string, marks: Partial<TextRun>) {
  if (!text && !marks.ruby) return;
  nodes.push(copyTextRun({ type: 'text', text, ...marks }));
}

function collectInline(node: ComposerNode, nodes: ComposerRun[]) {
  if (node.type === 'text') {
    pushText(nodes, node.text ?? '', marksOf(node));
    return;
  }
  if (node.type === 'mention') {
    const targetId = typeof node.attrs?.targetId === 'string' ? node.attrs.targetId.trim() : '';
    const label = typeof node.attrs?.label === 'string' ? node.attrs.label.trim() : undefined;
    const targetKind = normalizeMentionTargetKind(node.attrs?.targetKind);
    if (targetId) {
      const mention: MentionRun = { type: 'mention', targetId };
      if (targetKind) mention.targetKind = targetKind;
      if (label) mention.label = label;
      nodes.push(mention);
    }
    return;
  }
  if (node.type === 'hardBreak') {
    pushText(nodes, '\n', {});
    return;
  }
  for (const child of node.content ?? []) collectInline(child, nodes);
}

export interface ComposerExport {
  plain: string;
  rawPlain: string;
  nodes: ComposerRun[];
  command: boolean;
}

export function exportComposerDoc(doc: ComposerNode): ComposerExport {
  const paragraphs = (doc.content ?? []).filter((node) => node.type === 'paragraph');
  const collected: ComposerRun[] = [];
  paragraphs.forEach((paragraph, index) => {
    if (index > 0) pushText(collected, '\n', {});
    collectInline(paragraph, collected);
  });
  const rawPlain = collected
    .map((node) => (node.type === 'text' ? node.text : `@${node.label ?? node.targetId}`))
    .join('');
  const nodes = trimRuns(mergeRuns(collected));
  const plain = nodes
    .map((node) => (node.type === 'text' ? node.text : `@${node.label ?? node.targetId}`))
    .join('')
    .trim();
  return { plain, rawPlain, nodes, command: plain.startsWith('.') || plain.startsWith('。') };
}

function marksFor(node: TextRun): ComposerMark[] | undefined {
  const marks: ComposerMark[] = [];
  if (node.bold) marks.push({ type: 'bold' });
  if (node.italic) marks.push({ type: 'italic' });
  if (node.underline) marks.push({ type: 'underline' });
  if (node.strikethrough) marks.push({ type: 'strike' });
  if (node.color) marks.push({ type: 'textColor', attrs: { color: node.color } });
  if (node.background) {
    marks.push({ type: 'textBackground', attrs: { background: node.background } });
  }
  if (node.ruby) marks.push({ type: 'ruby', attrs: { ruby: node.ruby } });
  return marks.length ? marks : undefined;
}

export function runsToDoc(nodes: readonly ComposerRun[]): ComposerNode {
  const content: ComposerNode[] = [];
  for (const node of nodes) {
    if (node.type === 'mention') {
      content.push({
        type: 'mention',
        attrs: {
          targetId: node.targetId,
          label: node.label ?? node.targetId,
          ...(node.targetKind ? { targetKind: node.targetKind } : {}),
        },
      });
      continue;
    }
    const parts = node.text.split('\n');
    parts.forEach((part, index) => {
      if (index > 0) content.push({ type: 'hardBreak' });
      if (!part) return;
      const marks = marksFor(node);
      content.push(marks ? { type: 'text', text: part, marks } : { type: 'text', text: part });
    });
  }
  return {
    type: 'doc',
    content: [{ type: 'paragraph', content }],
  };
}

export function textNodesToDoc(nodes: readonly TextRun[]): ComposerNode {
  return runsToDoc(nodes);
}

export function inlineToRun(
  child: InlineChild,
  mentionLabels?: ReadonlyMap<string, string>,
  mentionMeta?: ReadonlyMap<string, MentionMeta>,
): ComposerRun | null {
  if (child.type === 'mention') {
    if (!child.targetId) return null;
    const meta = mentionMeta?.get(child.targetId);
    const targetKind = normalizeMentionTargetKind(child.targetKind) ?? meta?.kind;
    return {
      type: 'mention',
      targetId: child.targetId,
      ...(targetKind ? { targetKind } : {}),
      label: meta?.label ?? mentionLabels?.get(child.targetId) ?? child.targetId,
    };
  }
  if (!child.text) return null;
  const run: TextRun = { type: 'text', text: child.text };
  for (const mark of child.marks ?? []) {
    if (mark.type === 'bold') run.bold = true;
    else if (mark.type === 'italic') run.italic = true;
    else if (mark.type === 'underline') run.underline = true;
    else if (mark.type === 'strike') run.strikethrough = true;
    else if (mark.type === 'color') {
      const color = normalizeColor(mark.value);
      if (color) run.color = color;
    } else if (mark.type === 'background') {
      const bg = normalizeColor(mark.value);
      if (bg) run.background = bg;
    } else if (mark.type === 'ruby') {
      const ruby = mark.value.trim().slice(0, 32);
      if (ruby) run.ruby = ruby;
    }
  }
  return copyTextRun(run);
}

export function extractDraftFromBlocks(
  blocks: readonly RoomBlock[] | null | undefined,
  mentionLabels?: ReadonlyMap<string, string>,
  mentionMeta?: ReadonlyMap<string, MentionMeta>,
): { runs: ComposerRun[]; attachments: StagedAttachment[] } {
  const runs: ComposerRun[] = [];
  const attachments: StagedAttachment[] = [];
  let seenParagraph = false;

  for (const block of blocks ?? []) {
    if (block.type === 'paragraph') {
      if (seenParagraph && runs.length > 0) {
        runs.push({ type: 'text', text: '\n' });
      }
      seenParagraph = true;
      for (const child of block.children ?? []) {
        const converted = inlineToRun(child, mentionLabels, mentionMeta);
        if (converted) runs.push(converted);
      }
    } else if (block.type === 'image') {
      attachments.push({
        id: crypto.randomUUID(),
        kind: 'image',
        source: block.source,
        label: block.alt || '图片',
      });
    } else if (block.type === 'audio') {
      attachments.push({
        id: crypto.randomUUID(),
        kind: 'audio',
        source: block.source,
        label: block.title || '音频',
      });
    }
  }

  return {
    runs: trimRuns(mergeRuns(runs)),
    attachments,
  };
}

export function serializeRunToInline(node: ComposerRun): InlineChild | null {
  if (node.type === 'mention') {
    if (!node.targetId) return null;
    return {
      type: 'mention',
      targetId: node.targetId,
      ...(node.targetKind ? { targetKind: node.targetKind } : {}),
    };
  }
  if (!node.text) return null;
  const marks: InlineMark[] = [];
  if (node.bold) marks.push({ type: 'bold' });
  if (node.italic) marks.push({ type: 'italic' });
  if (node.underline) marks.push({ type: 'underline' });
  if (node.strikethrough) marks.push({ type: 'strike' });
  if (node.color) marks.push({ type: 'color', value: node.color });
  if (node.background) marks.push({ type: 'background', value: node.background });
  if (node.ruby) marks.push({ type: 'ruby', value: node.ruby.slice(0, 32) });

  return marks.length > 0
    ? { type: 'text', text: node.text, marks }
    : { type: 'text', text: node.text };
}

export function buildMessageBlocks(
  runs: readonly ComposerRun[],
  attachments: readonly StagedAttachment[] = [],
): RoomBlock[] {
  const blocks: RoomBlock[] = [];
  const merged = trimRuns(mergeRuns(runs));
  const children = merged
    .map((run) => serializeRunToInline(run))
    .filter((item): item is InlineChild => item !== null);

  if (children.length > 0) {
    blocks.push({
      type: 'paragraph',
      children,
    });
  }

  for (const att of attachments) {
    if (att.kind === 'image') {
      blocks.push({
        type: 'image',
        source: att.source,
        ...(att.label ? { alt: att.label.slice(0, 320) } : {}),
      });
    } else {
      blocks.push({
        type: 'audio',
        source: att.source,
        ...(att.label ? { title: att.label.slice(0, 320) } : {}),
      });
    }
  }

  return blocks;
}
