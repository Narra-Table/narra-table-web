import { AtSign, User, VenetianMask } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { useMediaSource } from '@/features/resources';
import { cn } from '@/lib/classNames';
import { useThemePalette, type ThemePalette } from '../../hooks/useThemePalette';
import { paintCustomColor, readableTextColor } from '../../model/contrast';
import {
  THEME_BG_CLASS,
  THEME_TEXT_CLASS,
  inlineToRun,
  isThemeColor,
  normalizeColor,
} from '../../model/richText';
import type { InlineChild, MediaSourceValue, MentionMeta, RoomBlock } from '../../model/types';

export function MediaImage({
  source,
  alt,
}: {
  source: MediaSourceValue | undefined;
  alt?: string;
}) {
  const media = useMediaSource(source);
  if (!source) return null;
  if (media.failed) {
    return <p className="text-sm text-danger">图片加载失败或无访问权限</p>;
  }
  if (!media.url) {
    return <p className="text-sm text-text-muted">图片加载中…</p>;
  }
  return <ZoomImage src={media.url} alt={alt} />;
}

export function ZoomImage({ src, alt }: { src: string; alt?: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false);
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        className="block w-full cursor-pointer text-left"
        onClick={() => setOpen(true)}
      >
        <img
          src={src}
          alt={alt || ''}
          draggable={false}
          onDragStart={(event) => event.preventDefault()}
          className="max-h-80 w-full select-none rounded-card object-contain"
        />
        {alt ? <span className="mt-1 block text-xs text-text-muted">{alt}</span> : null}
      </button>
      {open ? (
        <button
          type="button"
          aria-label="关闭大图"
          className="fixed inset-0 z-50 flex cursor-pointer items-center justify-center bg-app-bg/95 p-8"
          onClick={() => setOpen(false)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setOpen(false);
          }}
        >
          <img
            src={src}
            alt={alt || ''}
            className="max-h-full max-w-full rounded-card object-contain"
          />
        </button>
      ) : null}
    </>
  );
}

export function MediaAudio({
  source,
  title,
}: {
  source: MediaSourceValue | undefined;
  title?: string;
}) {
  const media = useMediaSource(source);
  if (!source) return null;
  if (media.failed) return <p className="text-sm text-danger">音频加载失败或无访问权限</p>;
  if (!media.url) return <p className="text-sm text-text-muted">音频加载中…</p>;
  return (
    <div className="flex flex-col gap-2">
      {title ? <p className="text-sm font-medium text-text">{title}</p> : null}
      <audio controls src={media.url} className="w-full" />
    </div>
  );
}

function InlineView({
  child,
  palette,
  mentionLabels,
  mentionMeta,
  currentUserId,
}: {
  child: InlineChild;
  palette: ThemePalette;
  mentionLabels?: ReadonlyMap<string, string>;
  mentionMeta?: ReadonlyMap<string, MentionMeta>;
  currentUserId?: string;
}) {
  const run = inlineToRun(child, mentionLabels, mentionMeta);
  if (!run) return null;
  if (run.type === 'mention') {
    const meta = mentionMeta?.get(run.targetId);
    const kind = run.targetKind ?? meta?.kind;
    const label = meta?.label ?? run.label ?? run.targetId;
    const isOocPerson = kind === 'selfMask' || kind === 'account';
    const mentionsCurrentUser = Boolean(
      currentUserId &&
      ((kind === 'selfMask' && meta?.ownerUserId === currentUserId) ||
        (kind === 'account' &&
          (meta?.ownerUserId === currentUserId || run.targetId === currentUserId))),
    );
    const tooltip = mentionsCurrentUser
      ? '提及了你 · 场外提醒'
      : isOocPerson
        ? '成员本人 · 场外提醒'
        : meta?.activeCardName
          ? `角色面具 · 绑定卡：${meta.activeCardName}`
          : '角色面具 · 场内提及';

    return (
      <span
        data-mention-id={run.targetId}
        data-mention-kind={kind ?? 'unknown'}
        data-mention-self={mentionsCurrentUser ? 'true' : undefined}
        title={tooltip}
        className={cn(
          'mx-0.5 inline-flex items-center gap-1 align-baseline text-sm/snug ',
          mentionsCurrentUser
            ? 'rounded-full border border-warning/45 bg-warning/16 px-2 py-0.5 font-semibold text-warning'
            : isOocPerson
              ? 'rounded-full border border-info/35 bg-info/12 px-2 py-0.5 font-medium text-info'
              : 'rounded-control border border-accent/30 bg-accent/12 px-1.5 py-0.5 font-medium text-accent',
        )}
      >
        {mentionsCurrentUser ? (
          <AtSign aria-hidden="true" className="icon-stroke size-3 shrink-0" />
        ) : isOocPerson ? (
          <User aria-hidden="true" className="icon-stroke size-3 shrink-0" />
        ) : (
          <VenetianMask aria-hidden="true" className="icon-stroke size-3 shrink-0" />
        )}
        <span>@{label}</span>
      </span>
    );
  }

  const color = normalizeColor(run.color);
  const fill = normalizeColor(run.background);
  const named = color && isThemeColor(color) ? THEME_TEXT_CLASS[color] : undefined;
  const namedFill = fill && isThemeColor(fill) ? THEME_BG_CLASS[fill] : undefined;
  const fillHex = fill ? (isThemeColor(fill) ? palette[fill] : fill) : undefined;
  const textHex = color ? (isThemeColor(color) ? palette[color] : color) : undefined;
  const painted = fillHex
    ? textHex
      ? paintCustomColor(textHex, fillHex)
      : readableTextColor(fillHex)
    : color && !named
      ? paintCustomColor(color, palette.appBg)
      : undefined;

  const body = (
    <span
      className={cn(
        run.bold && 'font-semibold',
        run.italic && 'italic',
        run.underline && 'underline',
        run.strikethrough && 'line-through',
        named,
        namedFill,
        fill && 'px-0.5',
      )}
      style={{
        ...(painted ? { color: painted } : undefined),
        ...(fill && !namedFill ? { backgroundColor: fill } : undefined),
      }}
    >
      {run.text}
    </span>
  );

  if (!run.ruby) return body;
  return (
    <span className="inline-flex flex-col items-center align-bottom">
      <span className="text-2xs leading-none text-text-muted">{run.ruby}</span>
      {body}
    </span>
  );
}

export function ParagraphText({
  childrenNodes,
  mentionLabels,
  mentionMeta,
  currentUserId,
}: {
  childrenNodes: readonly InlineChild[] | null | undefined;
  mentionLabels?: ReadonlyMap<string, string>;
  mentionMeta?: ReadonlyMap<string, MentionMeta>;
  currentUserId?: string;
}) {
  const palette = useThemePalette();
  return (
    <>
      {(childrenNodes ?? []).map((child, index) => (
        <InlineView
          key={index}
          child={child}
          palette={palette}
          mentionLabels={mentionLabels}
          mentionMeta={mentionMeta}
          currentUserId={currentUserId}
        />
      ))}
    </>
  );
}

export function BlockList({
  blocks,
  messageId,
  mentionLabels,
  mentionMeta,
  currentUserId,
  ooc = false,
}: {
  blocks: readonly RoomBlock[] | null | undefined;
  messageId: string;
  mentionLabels?: ReadonlyMap<string, string>;
  mentionMeta?: ReadonlyMap<string, MentionMeta>;
  currentUserId?: string;
  ooc?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      {(blocks ?? []).map((block, index) => {
        let body: ReactNode = null;
        if (block.type === 'paragraph') {
          body = (
            <p
              className={cn(
                'leading-relaxed wrap-break-word whitespace-pre-wrap',
                ooc ? 'text-sm text-text-muted' : 'text-base text-text',
              )}
            >
              <ParagraphText
                childrenNodes={block.children}
                mentionLabels={mentionLabels}
                mentionMeta={mentionMeta}
                currentUserId={currentUserId}
              />
            </p>
          );
        } else if (block.type === 'image') {
          body = (
            <div className="max-w-md overflow-hidden rounded-control border border-border-subtle bg-surface-muted/20 p-1.5">
              <MediaImage source={block.source} alt={block.alt} />
            </div>
          );
        } else if (block.type === 'audio') {
          body = (
            <div className="max-w-md rounded-control border border-border-subtle bg-surface-muted/20 p-2.5">
              <MediaAudio source={block.source} title={block.title} />
            </div>
          );
        }
        if (!body) return null;
        return <div key={`${messageId}-${index}`}>{body}</div>;
      })}
    </div>
  );
}
