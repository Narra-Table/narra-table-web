import { useEffect, useMemo, useState, type RefObject } from 'react';
import { useCapabilities } from '@/api';
import type { CommandMeta } from '@/api/model';
import { cn } from '@/lib/classNames';
import { queryClient } from '@/lib/queryClient';
import { AnchoredPopover } from './AnchoredPopover';

export function normalizeCommandToken(raw: string): string {
  return raw
    .trim()
    .replace(/^[.。]+/, '')
    .toLowerCase();
}

export function formatCommandDisplay(name: string): string {
  const clean = name.trim().replace(/^[.。]+/, '');
  return clean ? `.${clean}` : '.';
}

export type CommandInputStage =
  | { stage: 'none' }
  | { stage: 'list'; token: string }
  | { stage: 'usage'; token: string };

export function parseCommandInput(text: string): CommandInputStage {
  if (!text) return { stage: 'none' };
  const first = text[0];
  if (first !== '.' && first !== '。') return { stage: 'none' };
  const body = text.slice(1);
  const wsIdx = body.search(/\s/);
  if (wsIdx === -1) {
    return { stage: 'list', token: body.toLowerCase() };
  }
  const token = body.slice(0, wsIdx).toLowerCase();
  if (!token) return { stage: 'none' };
  return { stage: 'usage', token };
}

export function matchCommandCandidates(
  commands: readonly CommandMeta[],
  token: string,
): CommandMeta[] {
  if (!token) return [...commands];
  const starts: CommandMeta[] = [];
  const includes: CommandMeta[] = [];
  for (const cmd of commands) {
    const names = [
      normalizeCommandToken(cmd.name),
      ...(cmd.aliases ?? []).map(normalizeCommandToken),
    ].filter(Boolean);
    if (names.some((n) => n.startsWith(token))) {
      starts.push(cmd);
    } else if (names.some((n) => n.includes(token))) {
      includes.push(cmd);
    }
  }
  return [...starts, ...includes];
}

export function findExactCommand(
  commands: readonly CommandMeta[],
  token: string,
): CommandMeta | undefined {
  if (!token) return undefined;
  return commands.find((cmd) => {
    if (normalizeCommandToken(cmd.name) === token) return true;
    return (cmd.aliases ?? []).some((alias) => normalizeCommandToken(alias) === token);
  });
}

export interface CommandAutocompleteController {
  visible: boolean;
  stage: CommandInputStage['stage'];
  commands: CommandMeta[];
  candidates: CommandMeta[];
  matchedCommand: CommandMeta | undefined;
  activeIndex: number;
  setActiveIndex: (index: number) => void;
  selectCandidate: (cmd: CommandMeta) => void;
  selectExample: (example: string) => void;
  dismiss: () => void;
  handleKeyDown: (event: KeyboardEvent) => boolean;
}

export function useCommandAutocomplete({
  text,
  enabled,
  onComplete,
}: {
  text: string;
  enabled: boolean;
  onComplete: (nextText: string) => void;
}): CommandAutocompleteController {
  const parsed = useMemo(
    () => (enabled ? parseCommandInput(text) : ({ stage: 'none' } as const)),
    [enabled, text],
  );

  const capabilitiesQuery = useCapabilities(
    {
      query: {
        enabled,
        staleTime: 5 * 60_000,
      },
    },
    queryClient,
  );

  const commands = useMemo<CommandMeta[]>(() => {
    if (capabilitiesQuery.data?.status !== 200) return [];
    const list: CommandMeta[] = [];
    const seen = new Set<string>();
    for (const plugin of capabilitiesQuery.data.data.plugins ?? []) {
      for (const cmd of plugin.commands ?? []) {
        const key = normalizeCommandToken(cmd.name);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        list.push(cmd);
      }
    }
    return list;
  }, [capabilitiesQuery.data]);

  const candidates = useMemo(
    () => (parsed.stage === 'list' ? matchCommandCandidates(commands, parsed.token) : []),
    [commands, parsed],
  );

  const matchedCommand = useMemo(
    () => (parsed.stage === 'usage' ? findExactCommand(commands, parsed.token) : undefined),
    [commands, parsed],
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const [dismissedText, setDismissedText] = useState<string | null>(null);
  const parsedToken = parsed.stage === 'none' ? '' : parsed.token;

  useEffect(() => {
    setActiveIndex(0);
  }, [parsed.stage, parsedToken]);

  useEffect(() => {
    if (dismissedText !== null && dismissedText !== text) {
      setDismissedText(null);
    }
  }, [dismissedText, text]);

  const dismissed = dismissedText === text;
  const visible =
    enabled &&
    !dismissed &&
    ((parsed.stage === 'list' && candidates.length > 0) ||
      (parsed.stage === 'usage' && Boolean(matchedCommand)));

  function selectCandidate(cmd: CommandMeta) {
    onComplete(`${formatCommandDisplay(cmd.name)} `);
  }

  function selectExample(example: string) {
    const trimmed = example.trim();
    if (!trimmed) return;
    onComplete(trimmed);
  }

  function dismiss() {
    setDismissedText(text);
  }

  function handleKeyDown(event: KeyboardEvent): boolean {
    if (!visible) return false;

    if (event.key === 'Escape') {
      event.preventDefault();
      dismiss();
      return true;
    }

    if (parsed.stage === 'list' && candidates.length > 0) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setActiveIndex((prev) => (prev + 1) % candidates.length);
        return true;
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setActiveIndex((prev) => (prev - 1 + candidates.length) % candidates.length);
        return true;
      }
      if (event.key === 'Enter' || event.key === 'Tab') {
        const chosen = candidates[activeIndex] ?? candidates[0];
        if (!chosen) return false;
        event.preventDefault();
        selectCandidate(chosen);
        return true;
      }
    }

    return false;
  }

  return {
    visible,
    stage: parsed.stage,
    commands,
    candidates,
    matchedCommand,
    activeIndex,
    setActiveIndex,
    selectCandidate,
    selectExample,
    dismiss,
    handleKeyDown,
  };
}

export function CommandAutocomplete({
  controller,
  anchorRef,
}: {
  controller: CommandAutocompleteController;
  anchorRef: RefObject<HTMLElement | null>;
}) {
  if (!controller.visible) return null;

  if (controller.stage === 'list') {
    return (
      <AnchoredPopover
        anchorRef={anchorRef}
        align="left"
        matchAnchorWidth
        gap={8}
        role="listbox"
        ariaLabel="指令补全"
        onEscape={controller.dismiss}
        className="flex max-h-64 flex-col overflow-hidden"
      >
        <div className="scroll-thin flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto p-1.5">
          {controller.candidates.map((cmd, idx) => {
            const active = idx === controller.activeIndex;
            const aliases = (cmd.aliases ?? []).map(formatCommandDisplay);
            return (
              <button
                key={cmd.name}
                type="button"
                role="option"
                aria-selected={active}
                onMouseEnter={() => controller.setActiveIndex(idx)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  controller.selectCandidate(cmd);
                }}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-3 rounded-control px-3 py-1.5 text-left text-xs font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                  active ? 'bg-accent/15 text-accent' : 'text-text hover:bg-surface-muted',
                )}
              >
                <span className="flex min-w-0 items-baseline gap-1.5">
                  <span className="font-semibold">{formatCommandDisplay(cmd.name)}</span>
                  {aliases.length > 0 ? (
                    <span className="truncate text-2xs text-text-muted">
                      ({aliases.join(' / ')})
                    </span>
                  ) : null}
                </span>
                {cmd.summary ? (
                  <span className="truncate text-2xs text-text-muted">{cmd.summary}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      </AnchoredPopover>
    );
  }

  if (controller.stage === 'usage' && controller.matchedCommand) {
    const cmd = controller.matchedCommand;
    const aliases = (cmd.aliases ?? []).map(formatCommandDisplay);
    const examples = (cmd.examples ?? []).filter((ex) => ex.trim().length > 0);
    return (
      <AnchoredPopover
        anchorRef={anchorRef}
        align="left"
        matchAnchorWidth
        gap={8}
        role="region"
        ariaLabel="指令用法提示"
        onEscape={controller.dismiss}
        className="scroll-thin flex max-h-64 flex-col gap-2 overflow-y-auto p-3"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex flex-wrap items-baseline gap-1.5">
            <span className="text-xs font-semibold text-accent">
              {formatCommandDisplay(cmd.name)}
            </span>
            {aliases.length > 0 ? (
              <span className="text-2xs text-text-muted">别名：{aliases.join(' / ')}</span>
            ) : null}
          </div>
          {cmd.action ? (
            <span className="rounded-sm bg-surface-muted px-2 py-0.5 text-2xs text-text-muted">
              {cmd.action}
            </span>
          ) : null}
        </div>
        {cmd.summary ? <p className="text-xs/relaxed text-text">{cmd.summary}</p> : null}
        {cmd.usage ? (
          <div className="rounded-control bg-surface-muted/70 px-2.5 py-1.5 font-mono text-xs text-text">
            {cmd.usage}
          </div>
        ) : null}
        {examples.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-2xs text-text-muted">示例：</span>
            {examples.map((ex) => (
              <button
                key={ex}
                type="button"
                onMouseDown={(event) => {
                  event.preventDefault();
                  controller.selectExample(ex);
                }}
                className="cursor-pointer rounded-control border border-border-subtle bg-surface-muted/60 px-2.5 py-0.5 font-mono text-2xs text-text outline-none transition-colors hover:border-accent/60 hover:bg-accent/10 hover:text-accent focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
              >
                {ex}
              </button>
            ))}
          </div>
        ) : null}
      </AnchoredPopover>
    );
  }

  return null;
}
