import { Dices, Download, Eye, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { cn } from '@/lib/classNames';
import {
  buildExportFilename,
  DEFAULT_EXPORT_MAX_MESSAGES,
  fetchAllRoomMessages,
  filterExportableMessages,
  formatExportTimestamp,
  formatRoomLog,
  triggerLogDownload,
  type LogExportFormat,
  type LogExportScope,
} from '../../lib/logExport';
import {
  audienceBadgeLabel,
  blockPlainText,
  isMessageUnveiled,
  isOocMessage,
} from '../../model/text';
import type { MentionMeta, RoomMessage } from '../../model/types';

export interface LogExportDialogProps {
  roomId: string;
  roomName?: string;
  loadedMessages: readonly RoomMessage[];
  hasMoreHistory: boolean;
  memberNames?: ReadonlyMap<string, string>;
  ownerId?: string;
  spaceUnveiledAt?: string;
  mentionLabels?: ReadonlyMap<string, string>;
  mentionMeta?: ReadonlyMap<string, MentionMeta>;
  onClose: () => void;
}

const PREVIEW_MAX_MESSAGES = 12;

export function LogExportDialog({
  roomId,
  roomName,
  loadedMessages,
  hasMoreHistory,
  memberNames,
  ownerId,
  spaceUnveiledAt,
  mentionLabels,
  mentionMeta,
  onClose,
}: LogExportDialogProps) {
  const [scope, setScope] = useState<LogExportScope>(hasMoreHistory ? 'all' : 'loaded');
  const [format, setFormat] = useState<LogExportFormat>('md');
  const [includeTimestamp, setIncludeTimestamp] = useState(true);
  const [includeAudience, setIncludeAudience] = useState(true);
  const [skipEmptyOrDeleted, setSkipEmptyOrDeleted] = useState(true);
  const [excludeOoc, setExcludeOoc] = useState(false);
  const [exportTitle, setExportTitle] = useState(() => roomName?.trim() || roomId);
  const [previewTimestamp] = useState(() => new Date());

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<{ loadedCount: number; pageCount: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const previewLabel = exportTitle.trim() || roomName?.trim() || roomId;

  const filteredLoadedMessages = useMemo(
    () =>
      filterExportableMessages(loadedMessages, {
        skipEmptyOrDeleted,
        excludeOoc,
        mentionLabels,
      }),
    [excludeOoc, loadedMessages, mentionLabels, skipEmptyOrDeleted],
  );

  const previewMessages = useMemo(
    () => filteredLoadedMessages.slice(0, PREVIEW_MAX_MESSAGES),
    [filteredLoadedMessages],
  );

  const textPreview = useMemo(() => {
    if (format === 'html' || previewMessages.length === 0) return '';
    return formatRoomLog(previewMessages, {
      format,
      includeTimestamp,
      includeAudience,
      skipEmptyOrDeleted: false,
      roomName: previewLabel,
      exportedAt: previewTimestamp,
      memberNames,
      ownerId,
      spaceUnveiledAt,
      mentionLabels,
      mentionMeta,
    });
  }, [
    format,
    includeAudience,
    includeTimestamp,
    memberNames,
    mentionLabels,
    mentionMeta,
    ownerId,
    previewLabel,
    previewMessages,
    previewTimestamp,
    spaceUnveiledAt,
  ]);

  const htmlPreviewStats = useMemo(() => {
    let ic = 0;
    let result = 0;
    let ooc = 0;
    let secretOrUnveiled = 0;
    for (const msg of filteredLoadedMessages) {
      if (msg.source === 'result') result += 1;
      else if (isOocMessage(msg)) ooc += 1;
      else ic += 1;
      if (msg.audience.kind !== 'room') secretOrUnveiled += 1;
    }
    return { ic, result, ooc, secretOrUnveiled };
  }, [filteredLoadedMessages]);

  function handleCancelOrClose() {
    if (exporting) {
      abortRef.current?.abort();
      abortRef.current = null;
      setExporting(false);
      setProgress(null);
      return;
    }
    onClose();
  }

  async function handleExport() {
    if (exporting) return;
    setError(null);
    setStatusNote(null);
    setExporting(true);
    setProgress(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      let targetMessages: readonly RoomMessage[] = loadedMessages;
      let truncated = false;

      if (scope === 'all') {
        const fetched = await fetchAllRoomMessages(roomId, {
          signal: controller.signal,
          onProgress: (info) => setProgress(info),
        });
        targetMessages = fetched.messages;
        truncated = fetched.truncated;
      }

      if (controller.signal.aborted) return;

      const label = exportTitle.trim() || roomName?.trim() || roomId;
      const now = new Date();
      const content = formatRoomLog(targetMessages, {
        format,
        includeTimestamp,
        includeAudience,
        skipEmptyOrDeleted,
        excludeOoc,
        roomName: label,
        exportedAt: now,
        memberNames,
        ownerId,
        spaceUnveiledAt,
        mentionLabels,
        mentionMeta,
      });
      const filename = buildExportFilename(label, format, now);
      triggerLogDownload(content, filename, format);

      if (truncated) {
        setStatusNote(
          `已导出 ${targetMessages.length} 条消息（达到单次上限 ${DEFAULT_EXPORT_MAX_MESSAGES} 条，更早记录已截断）`,
        );
      } else {
        onClose();
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : '拉取历史记录失败，请稍后重试');
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
      setExporting(false);
    }
  }

  const footerHint = error
    ? { tone: 'danger' as const, text: error }
    : statusNote
      ? { tone: 'warning' as const, text: statusNote }
      : exporting && scope === 'all'
        ? {
            tone: 'muted' as const,
            text: progress
              ? `正在拉取历史记录… 已获取 ${progress.loadedCount} 条（第 ${progress.pageCount} 页）`
              : '正在连接并拉取房间历史记录…',
          }
        : null;

  return (
    <Dialog
      title="导出跑团记录"
      label="导出跑团记录"
      onClose={handleCancelOrClose}
      closeDisabled={false}
      className="h-[min(42rem,85dvh)] max-w-2xl"
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={handleCancelOrClose}>
            {exporting ? '取消拉取' : '取消'}
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={exporting}
            onClick={() => void handleExport()}
          >
            {exporting ? (
              <>
                <Loader2 className="icon-stroke size-3.5 animate-spin" />
                正在导出…
              </>
            ) : (
              <>
                <Download className="icon-stroke size-3.5" />
                导出 .{format}
              </>
            )}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="log-export-title" className="text-xs font-medium text-text-muted">
            记录名称
          </label>
          <input
            id="log-export-title"
            type="text"
            maxLength={60}
            disabled={exporting}
            value={exportTitle}
            onChange={(event) => setExportTitle(event.target.value)}
            placeholder="输入房间名或场次名"
            className="rounded-control border border-border bg-app-bg px-3 py-1.5 text-sm text-text outline-none focus:border-accent disabled:opacity-50"
          />
        </div>

        <fieldset className="flex flex-col gap-2" disabled={exporting}>
          <legend className="text-xs font-medium text-text-muted">导出范围</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              aria-pressed={scope === 'loaded'}
              onClick={() => setScope('loaded')}
              className={cn(
                'flex cursor-pointer flex-col items-start gap-0.5 rounded-card border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50',
                scope === 'loaded'
                  ? 'border-accent bg-accent/10 text-text'
                  : 'border-border-subtle bg-surface-muted/30 text-text-muted hover:border-border hover:bg-surface-muted/60 hover:text-text',
              )}
            >
              <span className="text-xs font-semibold">仅当前已加载消息</span>
              <span className="text-2xs text-text-muted">
                共 {loadedMessages.length} 条，立即可导出
              </span>
            </button>
            <button
              type="button"
              aria-pressed={scope === 'all'}
              onClick={() => setScope('all')}
              className={cn(
                'flex cursor-pointer flex-col items-start gap-0.5 rounded-card border px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50',
                scope === 'all'
                  ? 'border-accent bg-accent/10 text-text'
                  : 'border-border-subtle bg-surface-muted/30 text-text-muted hover:border-border hover:bg-surface-muted/60 hover:text-text',
              )}
            >
              <span className="text-xs font-semibold">全部可见历史消息</span>
              <span className="text-2xs text-text-muted">
                自动向前分页拉取（上限 {DEFAULT_EXPORT_MAX_MESSAGES} 条）
              </span>
            </button>
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2" disabled={exporting}>
          <legend className="text-xs font-medium text-text-muted">导出格式</legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <button
              type="button"
              aria-pressed={format === 'txt'}
              onClick={() => setFormat('txt')}
              className={cn(
                'cursor-pointer rounded-card border px-3 py-2 text-left text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50',
                format === 'txt'
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-border-subtle bg-surface-muted/30 text-text-muted hover:border-border hover:bg-surface-muted/60 hover:text-text',
              )}
            >
              纯文本（.txt）
            </button>
            <button
              type="button"
              aria-pressed={format === 'md'}
              onClick={() => setFormat('md')}
              className={cn(
                'cursor-pointer rounded-card border px-3 py-2 text-left text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50',
                format === 'md'
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-border-subtle bg-surface-muted/30 text-text-muted hover:border-border hover:bg-surface-muted/60 hover:text-text',
              )}
            >
              Markdown（.md）
            </button>
            <button
              type="button"
              aria-pressed={format === 'html'}
              onClick={() => setFormat('html')}
              className={cn(
                'cursor-pointer rounded-card border px-3 py-2 text-left text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50',
                format === 'html'
                  ? 'border-accent bg-accent/10 text-accent'
                  : 'border-border-subtle bg-surface-muted/30 text-text-muted hover:border-border hover:bg-surface-muted/60 hover:text-text',
              )}
            >
              精排网页（.html）
            </button>
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2" disabled={exporting}>
          <legend className="text-xs font-medium text-text-muted">内容选项</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={includeTimestamp}
                onChange={(event) => setIncludeTimestamp(event.target.checked)}
              />
              <span>包含时间戳</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={includeAudience}
                onChange={(event) => setIncludeAudience(event.target.checked)}
              />
              <span>包含秘密 / 受众帷幕标记</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={skipEmptyOrDeleted}
                onChange={(event) => setSkipEmptyOrDeleted(event.target.checked)}
              />
              <span>跳过已删除或空消息</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-sm text-text">
              <input
                type="checkbox"
                checked={excludeOoc}
                onChange={(event) => setExcludeOoc(event.target.checked)}
              />
              <span>过滤场外消息</span>
            </label>
          </div>
        </fieldset>

        <section
          aria-label="内容预览"
          className="overflow-hidden rounded-card border border-border-subtle bg-app-bg"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle bg-surface-muted/35 px-3 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-text">
              <Eye className="icon-stroke size-3.5 text-accent" />
              内容预览
            </span>
            <span className="text-2xs text-text-muted">
              前 {previewMessages.length} 条 / 已加载 {filteredLoadedMessages.length} 条
              {scope === 'all' && hasMoreHistory ? ' · 导出时拉取全部历史' : ''}
            </span>
          </div>

          {previewMessages.length === 0 ? (
            <div className="flex h-56 items-center justify-center px-3 text-center text-xs text-text-muted">
              当前筛选条件下暂无可预览的消息
            </div>
          ) : format === 'html' ? (
            <div
              aria-label="导出内容预览"
              className="scroll-thin flex h-56 flex-col overflow-y-auto"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border-subtle px-3 py-2">
                <span className="text-xs font-semibold text-text">{previewLabel} · 跑团战报</span>
                <div className="flex flex-wrap items-center gap-1.5 text-2xs text-text-muted">
                  <span className="rounded-sm bg-surface-muted px-2 py-0.5 font-medium">
                    叙事 {htmlPreviewStats.ic}
                  </span>
                  {htmlPreviewStats.result > 0 ? (
                    <span className="rounded-sm bg-accent/15 px-2 py-0.5 font-medium text-accent">
                      判定 {htmlPreviewStats.result}
                    </span>
                  ) : null}
                  {htmlPreviewStats.ooc > 0 ? (
                    <span className="rounded-sm bg-surface-muted px-2 py-0.5 font-medium">
                      OOC {htmlPreviewStats.ooc}
                    </span>
                  ) : null}
                  {includeAudience && htmlPreviewStats.secretOrUnveiled > 0 ? (
                    <span className="rounded-sm bg-info/15 px-2 py-0.5 font-medium text-info">
                      秘密/揭幕 {htmlPreviewStats.secretOrUnveiled}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="divide-y divide-border-subtle">
                {previewMessages.map((msg) => {
                  const isResult = msg.source === 'result';
                  const isOoc = isOocMessage(msg);
                  const badge = includeAudience
                    ? audienceBadgeLabel(msg.audience, memberNames, ownerId)
                    : null;
                  const unveiled = Boolean(badge) && isMessageUnveiled(msg, spaceUnveiledAt);
                  const body = blockPlainText(msg.blocks, mentionLabels) || '[已删除或空消息]';
                  return (
                    <div
                      key={msg.messageId}
                      className={cn(
                        'px-3 py-2 text-xs',
                        isResult
                          ? 'bg-accent/6'
                          : isOoc
                            ? 'bg-surface-muted/30 text-text-muted'
                            : 'bg-app-bg',
                      )}
                    >
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <span className="font-semibold text-text">
                          {msg.senderSnapshot.name || '匿名'}
                        </span>
                        {isResult ? (
                          <span className="inline-flex items-center gap-1 rounded-sm bg-accent/15 px-1.5 py-0.5 text-2xs font-medium text-accent">
                            <Dices className="icon-stroke size-3" />
                            规则判定
                          </span>
                        ) : null}
                        {isOoc ? (
                          <span className="rounded-sm bg-surface-muted px-1.5 py-0.5 text-2xs font-medium text-text-muted">
                            OOC
                          </span>
                        ) : null}
                        {includeTimestamp ? (
                          <span className="text-2xs text-text-muted">
                            {formatExportTimestamp(msg.createdAt)}
                          </span>
                        ) : null}
                        {badge ? (
                          unveiled ? (
                            <span className="inline-flex items-center rounded-sm bg-info/15 px-1.5 py-0.5 text-2xs font-medium text-info">
                              已揭幕 · 原{badge}
                            </span>
                          ) : (
                            <span className="inline-flex items-center rounded-sm bg-warning/15 px-1.5 py-0.5 text-2xs font-medium text-warning">
                              {badge}
                            </span>
                          )
                        ) : null}
                      </div>
                      {msg.quote ? (
                        <p className="mb-1 truncate border-l-2 border-accent pl-2 text-2xs text-text-muted">
                          {msg.quote.available
                            ? `引用 ${msg.quote.senderSnapshot?.name || '消息'}：${msg.quote.previewText || '…'}`
                            : '引用：原消息不可用'}
                        </p>
                      ) : null}
                      <p className="line-clamp-2 whitespace-pre-wrap wrap-break-word text-text">
                        {body}
                      </p>
                    </div>
                  );
                })}
              </div>
              <p className="border-t border-border-subtle bg-surface-muted/25 px-3 py-2 text-2xs text-text-muted">
                导出的 .html 文件为独立单文件网页，支持离线打开与打印保存。
              </p>
            </div>
          ) : (
            <pre
              aria-label="导出内容预览"
              className="scroll-thin h-56 overflow-auto p-3 font-mono text-xs/relaxed whitespace-pre-wrap wrap-break-word text-text"
            >
              {textPreview}
            </pre>
          )}
        </section>

        <div
          role={footerHint?.tone === 'danger' ? 'alert' : undefined}
          className={cn(
            'flex min-h-5 items-center gap-2 text-xs',
            footerHint?.tone === 'danger'
              ? 'text-danger'
              : footerHint?.tone === 'warning'
                ? 'text-warning'
                : 'text-text-muted',
          )}
        >
          {footerHint?.tone === 'muted' ? (
            <Loader2 className="icon-stroke size-3.5 shrink-0 animate-spin text-accent" />
          ) : null}
          <span>{footerHint?.text ?? ''}</span>
        </div>
      </div>
    </Dialog>
  );
}
