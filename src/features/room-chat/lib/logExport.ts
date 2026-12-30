import { messages as fetchMessagesApi } from '@/api';
import type { Page } from '@/api/model';
import { unwrapApiResponse } from '@/lib/apiClient';
import { inlineToRun } from '../model/richText';
import { audienceBadgeLabel, blockPlainText, isMessageUnveiled, isOocMessage } from '../model/text';
import type { InlineChild, MentionMeta, RoomBlock, RoomMessage } from '../model/types';

export type LogExportFormat = 'txt' | 'md' | 'html';
export type LogExportScope = 'loaded' | 'all';

export interface LogExportOptions {
  format: LogExportFormat;
  includeTimestamp: boolean;
  includeAudience: boolean;
  skipEmptyOrDeleted: boolean;
  excludeOoc?: boolean;
  roomName?: string;
  exportedAt?: Date;
  memberNames?: ReadonlyMap<string, string>;
  ownerId?: string;
  spaceUnveiledAt?: string;
  mentionLabels?: ReadonlyMap<string, string>;
  mentionMeta?: ReadonlyMap<string, MentionMeta>;
}

export interface FetchAllRoomMessagesOptions {
  pageSize?: number;
  maxPages?: number;
  maxMessages?: number;
  signal?: AbortSignal;
  onProgress?: (progress: { loadedCount: number; pageCount: number }) => void;
  fetchPage?: (
    roomId: string,
    params: { cursor?: string; limit: number },
    signal?: AbortSignal,
  ) => Promise<Page>;
}

export interface FetchAllRoomMessagesResult {
  messages: RoomMessage[];
  truncated: boolean;
  pageCount: number;
}

export const DEFAULT_EXPORT_PAGE_SIZE = 100;
export const DEFAULT_EXPORT_MAX_PAGES = 100;
export const DEFAULT_EXPORT_MAX_MESSAGES = 10_000;

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

export function formatExportTimestamp(value: string | Date | undefined): string {
  if (!value) return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())} ${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatExportDate(value: Date = new Date()): string {
  return `${value.getFullYear()}-${pad2(value.getMonth() + 1)}-${pad2(value.getDate())}`;
}

export function isEmptyOrDeletedMessage(
  message: RoomMessage,
  mentionLabels?: ReadonlyMap<string, string>,
): boolean {
  if (message.recalled) {
    return true;
  }
  if (
    'deletedAt' in message &&
    Boolean((message as RoomMessage & { deletedAt?: string | null }).deletedAt)
  ) {
    return true;
  }
  if (!message.blocks || message.blocks.length === 0) return true;
  return blockPlainText(message.blocks, mentionLabels).trim().length === 0;
}

function escapeMarkdownText(text: string): string {
  return text.replace(/([\\`*_~])/g, '\\$1');
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function resolveExportAudienceBadge(
  message: RoomMessage,
  options: Pick<
    LogExportOptions,
    'includeAudience' | 'memberNames' | 'ownerId' | 'spaceUnveiledAt'
  >,
): { label: string; unveiled: boolean; text: string } | null {
  if (!options.includeAudience) return null;
  const label = audienceBadgeLabel(message.audience, options.memberNames, options.ownerId);
  if (!label) return null;
  const unveiled = isMessageUnveiled(message, options.spaceUnveiledAt);
  return {
    label,
    unveiled,
    text: unveiled ? `已揭幕 · 原${label}` : label,
  };
}

function formatInlineHtml(
  child: InlineChild,
  mentionLabels?: ReadonlyMap<string, string>,
  mentionMeta?: ReadonlyMap<string, MentionMeta>,
): string {
  const run = inlineToRun(child, mentionLabels, mentionMeta);
  if (!run) return '';
  if (run.type === 'mention') {
    const meta = mentionMeta?.get(run.targetId);
    const effectiveKind = run.targetKind ?? meta?.kind;
    const isOocPerson = effectiveKind === 'selfMask' || effectiveKind === 'account';
    const label = meta?.label ?? run.label ?? run.targetId;
    const cls = isOocPerson ? 'mention mention-self' : 'mention mention-role';
    const title = isOocPerson
      ? '成员本人 · 场外提醒'
      : meta?.activeCardName
        ? `角色面具 · 绑定卡：${meta.activeCardName}`
        : '角色面具 · 场内提及';
    return `<span class="${cls}" data-mention-kind="${escapeHtml(effectiveKind ?? 'unknown')}" title="${escapeHtml(title)}">@${escapeHtml(label)}</span>`;
  }
  let output = escapeHtml(run.text).replace(/\r?\n/g, '<br />');
  if (run.ruby) {
    output = `<ruby>${output}<rt>${escapeHtml(run.ruby)}</rt></ruby>`;
  }
  if (run.strikethrough) output = `<s>${output}</s>`;
  if (run.underline) output = `<u>${output}</u>`;
  if (run.italic) output = `<em>${output}</em>`;
  if (run.bold) output = `<strong>${output}</strong>`;
  return output;
}

function formatBlocksHtml(
  blocks: readonly RoomBlock[] | null | undefined,
  mentionLabels?: ReadonlyMap<string, string>,
  mentionMeta?: ReadonlyMap<string, MentionMeta>,
): string {
  if (!blocks?.length) {
    return '<p class="para muted">[已删除或空消息]</p>';
  }
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'paragraph') {
      const html = (block.children ?? [])
        .map((child) => formatInlineHtml(child, mentionLabels, mentionMeta))
        .join('')
        .trim();
      if (html) parts.push(`<p class="para">${html}</p>`);
    } else if (block.type === 'image') {
      const label = block.alt ? escapeHtml(block.alt) : '图片附件';
      parts.push(
        `<div class="media-chip"><span class="media-kind">图片</span><span>${label}</span></div>`,
      );
    } else if (block.type === 'audio') {
      const label = block.title ? escapeHtml(block.title) : '音频附件';
      parts.push(
        `<div class="media-chip"><span class="media-kind">音频</span><span>${label}</span></div>`,
      );
    }
  }
  if (parts.length === 0) {
    return '<p class="para muted">[已删除或空消息]</p>';
  }
  return parts.join('');
}

function formatInlineMarkdown(
  child: InlineChild,
  mentionLabels?: ReadonlyMap<string, string>,
  mentionMeta?: ReadonlyMap<string, MentionMeta>,
): string {
  const run = inlineToRun(child, mentionLabels, mentionMeta);
  if (!run) return '';
  if (run.type === 'mention') {
    return `@${run.label ?? run.targetId}`;
  }
  let output = escapeMarkdownText(run.text);
  if (run.ruby) {
    output = `${output}（${escapeMarkdownText(run.ruby)}）`;
  }
  if (run.strikethrough) output = `~~${output}~~`;
  if (run.italic) output = `*${output}*`;
  if (run.bold) output = `**${output}**`;
  return output;
}

function formatBlocksMarkdown(
  blocks: readonly RoomBlock[] | null | undefined,
  mentionLabels?: ReadonlyMap<string, string>,
  mentionMeta?: ReadonlyMap<string, MentionMeta>,
): string {
  if (!blocks?.length) return '';
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === 'paragraph') {
      const text = (block.children ?? [])
        .map((child) => formatInlineMarkdown(child, mentionLabels, mentionMeta))
        .join('')
        .trim();
      if (text) parts.push(text);
    } else if (block.type === 'image') {
      parts.push(block.alt ? `[图片] ${escapeMarkdownText(block.alt)}` : '[图片]');
    } else if (block.type === 'audio') {
      parts.push(block.title ? `[音频] ${escapeMarkdownText(block.title)}` : '[音频]');
    }
  }
  return parts.join('\n\n');
}

export function filterExportableMessages(
  messages: readonly RoomMessage[],
  options: Pick<LogExportOptions, 'skipEmptyOrDeleted' | 'excludeOoc' | 'mentionLabels'>,
): RoomMessage[] {
  let result = messages.filter((msg) => !msg.recalled);
  if (options.excludeOoc) {
    result = result.filter((msg) => !isOocMessage(msg));
  }
  if (!options.skipEmptyOrDeleted) return result;
  return result.filter((msg) => !isEmptyOrDeletedMessage(msg, options.mentionLabels));
}

function filterMessages(
  messages: readonly RoomMessage[],
  options: LogExportOptions,
): RoomMessage[] {
  return filterExportableMessages(messages, options);
}

export function formatMessagesAsText(
  messages: readonly RoomMessage[],
  options: Omit<LogExportOptions, 'format'>,
): string {
  const filtered = filterMessages(messages, { ...options, format: 'txt' });
  const lines: string[] = [];
  const title = options.roomName?.trim() || '房间';
  const exportedAt = formatExportTimestamp(options.exportedAt ?? new Date());

  lines.push(`=== ${title} 跑团记录 ===`);
  lines.push(`导出时间：${exportedAt}`);
  lines.push(`共 ${filtered.length} 条消息`);
  lines.push('');

  for (const message of filtered) {
    const headerParts: string[] = [];
    if (options.includeTimestamp) {
      const ts = formatExportTimestamp(message.createdAt);
      if (ts) headerParts.push(`[${ts}]`);
    }
    const sender = message.senderSnapshot.name || '匿名';
    headerParts.push(sender);

    const audienceBadge = resolveExportAudienceBadge(message, options);
    if (audienceBadge) {
      headerParts.push(`[${audienceBadge.text}]`);
    }
    if (message.editedAt) {
      headerParts.push('(已编辑)');
    }

    lines.push(`${headerParts.join(' ')}：`);

    if (message.quote) {
      if (message.quote.available) {
        const quoteSender = message.quote.senderSnapshot?.name || '引用消息';
        const quotePreview = (message.quote.previewText || '…').replace(/\r?\n/g, ' ');
        lines.push(`  > 引用 ${quoteSender}：${quotePreview}`);
      } else {
        lines.push('  > 引用 原消息不可用');
      }
    }

    const body = blockPlainText(message.blocks, options.mentionLabels);
    lines.push(body || '[已删除或空消息]');
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

export function formatMessagesAsMarkdown(
  messages: readonly RoomMessage[],
  options: Omit<LogExportOptions, 'format'>,
): string {
  const filtered = filterMessages(messages, { ...options, format: 'md' });
  const lines: string[] = [];
  const title = options.roomName?.trim() || '房间';
  const exportedAt = formatExportTimestamp(options.exportedAt ?? new Date());

  lines.push(`# ${escapeMarkdownText(title)} 跑团记录`);
  lines.push('');
  lines.push(`> 导出时间：${exportedAt} · 共 ${filtered.length} 条消息`);
  lines.push('');

  for (const message of filtered) {
    const metaParts: string[] = [
      `**${escapeMarkdownText(message.senderSnapshot.name || '匿名')}**`,
    ];
    if (options.includeTimestamp) {
      const ts = formatExportTimestamp(message.createdAt);
      if (ts) metaParts.push(`\`${ts}\``);
    }
    const audienceBadge = resolveExportAudienceBadge(message, options);
    if (audienceBadge) {
      metaParts.push(`\`[${audienceBadge.text}]\``);
    }
    if (message.editedAt) {
      metaParts.push('*(已编辑)*');
    }

    lines.push(metaParts.join(' '));
    lines.push('');

    if (message.quote) {
      if (message.quote.available) {
        const quoteSender = escapeMarkdownText(message.quote.senderSnapshot?.name || '引用消息');
        const quotePreview = escapeMarkdownText(message.quote.previewText || '…').replace(
          /\r?\n/g,
          '\n> ',
        );
        lines.push(`> 引用 **${quoteSender}**：${quotePreview}`);
        lines.push('');
      } else {
        lines.push('> *引用：原消息不可用*');
        lines.push('');
      }
    }

    const body = formatBlocksMarkdown(message.blocks, options.mentionLabels, options.mentionMeta);
    lines.push(body || '*[已删除或空消息]*');
    lines.push('');
  }

  return lines.join('\n').trimEnd() + '\n';
}

const HTML_REPORT_STYLES = `
:root {
  color-scheme: light dark;
  --bg: #f6f8fb;
  --surface: #ffffff;
  --surface-muted: #eef2f7;
  --text: #1c2430;
  --text-muted: #5d6a7e;
  --border: #dfe5ef;
  --accent: #3b6ef5;
  --accent-soft: rgba(59, 110, 245, 0.1);
  --warning: #b4690e;
  --warning-soft: rgba(180, 105, 14, 0.14);
  --info: #0e7490;
  --info-soft: rgba(14, 116, 144, 0.14);
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #15171c;
    --surface: #1d2027;
    --surface-muted: #262a34;
    --text: #eceef2;
    --text-muted: #9aa3b2;
    --border: #2f3542;
    --accent: #e5b869;
    --accent-soft: rgba(229, 184, 105, 0.13);
    --warning: #f0b866;
    --warning-soft: rgba(240, 184, 102, 0.16);
    --info: #6bc4db;
    --info-soft: rgba(107, 196, 219, 0.16);
  }
}
* { box-sizing: border-box; }
body {
  margin: 0;
  padding: 28px 16px 48px;
  background: var(--bg);
  color: var(--text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 15px;
  line-height: 1.7;
}
.report { max-width: 820px; margin: 0 auto; }
.report-header {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 16px;
  padding: 22px 24px;
  margin-bottom: 20px;
}
.report-title { margin: 0 0 8px; font-size: 22px; font-weight: 700; line-height: 1.35; }
.report-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  font-size: 13px;
  color: var(--text-muted);
}
.stream { display: flex; flex-direction: column; gap: 12px; }
.entry {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 14px 18px;
}
.entry-ooc {
  background: var(--surface-muted);
  border-style: dashed;
  color: var(--text-muted);
  font-size: 14px;
}
.entry-result {
  background: var(--accent-soft);
  border-color: var(--accent);
}
.entry-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  margin-bottom: 8px;
}
.avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 26px;
  height: 26px;
  border-radius: 999px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  font-size: 12px;
  font-weight: 600;
  color: var(--text);
  flex-shrink: 0;
}
.sender { font-weight: 600; font-size: 14px; color: var(--text); }
.time { font-size: 12px; color: var(--text-muted); }
.badge {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.4;
}
.badge-result { background: var(--accent-soft); color: var(--accent); border: 1px solid var(--accent); }
.badge-ooc { background: var(--surface); color: var(--text-muted); border: 1px solid var(--border); }
.badge-secret { background: var(--warning-soft); color: var(--warning); }
.badge-unveiled { background: var(--info-soft); color: var(--info); }
.badge-edited { color: var(--text-muted); font-size: 11px; }
.quote {
  margin: 0 0 10px;
  padding: 8px 12px;
  border-left: 3px solid var(--accent);
  border-radius: 8px;
  background: var(--surface-muted);
  font-size: 13px;
  color: var(--text-muted);
}
.quote-sender { font-weight: 600; color: var(--text); margin-bottom: 2px; }
.entry-body { display: flex; flex-direction: column; gap: 6px; }
.para { margin: 0; white-space: pre-wrap; word-break: break-word; }
.muted { color: var(--text-muted); font-style: italic; }
.mention {
  display: inline-flex;
  align-items: center;
  margin: 0 2px;
  padding: 1px 6px;
  font-size: 0.92em;
  font-weight: 600;
  line-height: 1.4;
}
.mention-role {
  border-radius: 6px;
  border: 1px solid var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
}
.mention-self {
  border-radius: 999px;
  border: 1px solid var(--info);
  background: var(--info-soft);
  color: var(--info);
}
.media-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  width: fit-content;
  max-width: 100%;
  padding: 4px 10px;
  border-radius: 8px;
  background: var(--surface-muted);
  border: 1px solid var(--border);
  font-size: 13px;
  color: var(--text-muted);
}
.media-kind {
  font-size: 11px;
  font-weight: 600;
  color: var(--accent);
}
.report-footer {
  margin-top: 24px;
  text-align: center;
  font-size: 12px;
  color: var(--text-muted);
}
@media print {
  body { background: #ffffff; padding: 0; }
  .entry { break-inside: avoid; }
}
`.trim();

export function formatMessagesAsHtml(
  messages: readonly RoomMessage[],
  options: Omit<LogExportOptions, 'format'>,
): string {
  const filtered = filterMessages(messages, { ...options, format: 'html' });
  const title = options.roomName?.trim() || '房间';
  const exportedAt = formatExportTimestamp(options.exportedAt ?? new Date());

  let resultCount = 0;
  let oocCount = 0;
  let icCount = 0;

  const entryHtmlList = filtered.map((message) => {
    const isResult = message.source === 'result';
    const isOoc = isOocMessage(message);
    if (isResult) resultCount += 1;
    else if (isOoc) oocCount += 1;
    else icCount += 1;

    const sender = message.senderSnapshot.name || '匿名';
    const initial = sender.slice(0, 1);
    const ts = options.includeTimestamp ? formatExportTimestamp(message.createdAt) : '';
    const audienceBadge = resolveExportAudienceBadge(message, options);

    const entryClass = isResult
      ? 'entry entry-result'
      : isOoc
        ? 'entry entry-ooc'
        : 'entry entry-ic';

    const headParts: string[] = [
      `<span class="avatar" aria-hidden="true">${escapeHtml(initial)}</span>`,
      `<span class="sender">${escapeHtml(sender)}</span>`,
    ];
    if (isResult) {
      headParts.push('<span class="badge badge-result">规则判定结果</span>');
    } else if (isOoc) {
      headParts.push('<span class="badge badge-ooc">OOC</span>');
    }
    if (ts) {
      headParts.push(
        `<time class="time" datetime="${escapeHtml(message.createdAt)}">${escapeHtml(ts)}</time>`,
      );
    }
    if (audienceBadge) {
      const badgeClass = audienceBadge.unveiled ? 'badge badge-unveiled' : 'badge badge-secret';
      headParts.push(`<span class="${badgeClass}">${escapeHtml(audienceBadge.text)}</span>`);
    }
    if (message.editedAt) {
      headParts.push('<span class="badge-edited">已编辑</span>');
    }

    let quoteHtml = '';
    if (message.quote) {
      if (message.quote.available) {
        const quoteSender = message.quote.senderSnapshot?.name || '引用消息';
        const quotePreview = message.quote.previewText || '…';
        quoteHtml = `<blockquote class="quote"><div class="quote-sender">${escapeHtml(quoteSender)}</div><div>${escapeHtml(quotePreview).replace(/\r?\n/g, '<br />')}</div></blockquote>`;
      } else {
        quoteHtml = '<blockquote class="quote">原消息不可用</blockquote>';
      }
    }

    const bodyHtml = formatBlocksHtml(message.blocks, options.mentionLabels, options.mentionMeta);
    return `<article class="${entryClass}"><header class="entry-head">${headParts.join('')}</header>${quoteHtml}<div class="entry-body">${bodyHtml}</div></article>`;
  });

  const summaryItems = [
    `导出时间：${escapeHtml(exportedAt)}`,
    `共 ${filtered.length} 条记录`,
    `叙事 ${icCount} 条`,
    ...(resultCount > 0 ? [`规则判定 ${resultCount} 条`] : []),
    ...(oocCount > 0 ? [`OOC ${oocCount} 条`] : []),
  ];

  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '  <meta charset="utf-8" />',
    '  <meta name="viewport" content="width=device-width, initial-scale=1" />',
    `  <title>${escapeHtml(title)} · 跑团战报</title>`,
    `  <style>${HTML_REPORT_STYLES}</style>`,
    '</head>',
    '<body>',
    '  <main class="report">',
    '    <header class="report-header">',
    `      <h1 class="report-title">${escapeHtml(title)} · 跑团战报</h1>`,
    `      <div class="report-meta">${summaryItems.map((item) => `<span>${item}</span>`).join('')}</div>`,
    '    </header>',
    '    <section class="stream">',
    ...entryHtmlList.map((entry) => `      ${entry}`),
    '    </section>',
    '    <footer class="report-footer">由 NarraTable 导出 · 独立离线战报网页</footer>',
    '  </main>',
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

export function formatRoomLog(messages: readonly RoomMessage[], options: LogExportOptions): string {
  if (options.format === 'html') {
    return formatMessagesAsHtml(messages, options);
  }
  if (options.format === 'md') {
    return formatMessagesAsMarkdown(messages, options);
  }
  return formatMessagesAsText(messages, options);
}

export function buildExportFilename(
  roomName: string | undefined,
  format: LogExportFormat,
  now: Date = new Date(),
): string {
  const sanitized = (roomName ?? '')
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60);
  const baseName = sanitized || 'room-log';
  return `${baseName}-${formatExportDate(now)}.${format}`;
}

async function defaultFetchPage(
  roomId: string,
  params: { cursor?: string; limit: number },
  signal?: AbortSignal,
): Promise<Page> {
  return unwrapApiResponse(await fetchMessagesApi(roomId, params, { signal }));
}

export async function fetchAllRoomMessages(
  roomId: string,
  options: FetchAllRoomMessagesOptions = {},
): Promise<FetchAllRoomMessagesResult> {
  const pageSize = Math.min(100, Math.max(1, options.pageSize ?? DEFAULT_EXPORT_PAGE_SIZE));
  const maxPages = Math.max(1, options.maxPages ?? DEFAULT_EXPORT_MAX_PAGES);
  const maxMessages = Math.max(1, options.maxMessages ?? DEFAULT_EXPORT_MAX_MESSAGES);
  const fetchPage = options.fetchPage ?? defaultFetchPage;

  const pagesNewestFirst: RoomMessage[][] = [];
  const seenIds = new Set<string>();
  const seenCursors = new Set<string>();

  let cursor: string | undefined;
  let pageCount = 0;
  let loadedCount = 0;
  let truncated = false;

  while (true) {
    if (options.signal?.aborted) {
      throw new DOMException('已取消导出', 'AbortError');
    }

    const page = await fetchPage(
      roomId,
      cursor ? { cursor, limit: pageSize } : { limit: pageSize },
      options.signal,
    );
    pageCount += 1;

    const chronological = [...(page.items ?? [])].reverse();
    const fresh: RoomMessage[] = [];
    for (const msg of chronological) {
      if (seenIds.has(msg.messageId)) continue;
      seenIds.add(msg.messageId);
      fresh.push(msg);
    }

    if (loadedCount + fresh.length > maxMessages) {
      const remaining = Math.max(0, maxMessages - loadedCount);
      if (remaining > 0) {
        pagesNewestFirst.push(fresh.slice(fresh.length - remaining));
        loadedCount += remaining;
      }
      truncated = true;
      options.onProgress?.({ loadedCount, pageCount });
      break;
    }

    if (fresh.length > 0) {
      pagesNewestFirst.push(fresh);
      loadedCount += fresh.length;
    }

    options.onProgress?.({ loadedCount, pageCount });

    if (!page.hasMore || !page.nextCursor) {
      break;
    }
    if (seenCursors.has(page.nextCursor) || pageCount >= maxPages) {
      truncated = true;
      break;
    }
    seenCursors.add(page.nextCursor);
    cursor = page.nextCursor;
  }

  const ordered: RoomMessage[] = [];
  for (let index = pagesNewestFirst.length - 1; index >= 0; index -= 1) {
    ordered.push(...(pagesNewestFirst[index] ?? []));
  }

  return {
    messages: ordered,
    truncated,
    pageCount,
  };
}

export function triggerLogDownload(
  content: string,
  filename: string,
  format: LogExportFormat,
): void {
  const mimeType =
    format === 'html'
      ? 'text/html;charset=utf-8'
      : format === 'md'
        ? 'text/markdown;charset=utf-8'
        : 'text/plain;charset=utf-8';
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.hidden = true;
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }
}

export const downloadLogFile = triggerLogDownload;
