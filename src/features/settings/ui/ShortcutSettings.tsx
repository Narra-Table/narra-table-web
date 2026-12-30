import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { ensureChatShortcutsRegistered } from '@/features/room-chat/model/chatShortcuts';
import { ensureWorkspaceShortcutsRegistered } from '@/features/space/model/workspaceShortcuts';
import { cn } from '@/lib/classNames';
import {
  formatShortcutKeys,
  getCommandShortcuts,
  getRegisteredCommand,
  keyboardEventToShortcut,
  resetAllShortcuts,
  resetCommandShortcut,
  setCommandShortcut,
  suspendGlobalShortcuts,
  useShortcutOverrides,
  useShortcutRegistry,
} from '@/lib/shortcuts';
import { ensureGlobalShortcutsRegistered } from '@/lib/shortcuts/globalCommands';
import { ensureAppShortcutsRegistered } from '@/views/layouts/appShortcuts';

interface PendingConflict {
  commandId: string;
  shortcut: string;
  conflictId: string;
}

function ensureBuiltInShortcutsRegistered(): void {
  ensureGlobalShortcutsRegistered();
  ensureAppShortcutsRegistered();
  ensureWorkspaceShortcutsRegistered();
  ensureChatShortcutsRegistered();
}

ensureBuiltInShortcutsRegistered();

export function ShortcutSettings() {
  ensureBuiltInShortcutsRegistered();
  const registry = useShortcutRegistry();
  const overrides = useShortcutOverrides();
  const [recordingId, setRecordingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [pendingConflict, setPendingConflict] = useState<PendingConflict | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);
  const recordingButtonRef = useRef<HTMLButtonElement | null>(null);

  const hasCustomOverrides = Object.keys(overrides).length > 0;

  useEffect(() => {
    if (!recordingId) return;
    const resumeShortcuts = suspendGlobalShortcuts();

    function onKeyDown(event: KeyboardEvent) {
      if (event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();

      if (event.key === 'Escape') {
        setRecordingId(null);
        setFeedback(null);
        return;
      }

      if (
        (event.key === 'Backspace' || event.key === 'Delete') &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !event.shiftKey
      ) {
        if (!recordingId) return;
        setCommandShortcut(recordingId, '');
        setRecordingId(null);
        setFeedback(null);
        setPendingConflict(null);
        return;
      }

      const parsed = keyboardEventToShortcut(event);
      if (!parsed.ok) {
        if (parsed.reason === 'require_modifier') {
          setFeedback('需搭配修饰键');
        } else if (parsed.reason === 'reserved') {
          setFeedback('系统保留键位');
        }
        return;
      }

      if (!recordingId) return;
      const result = setCommandShortcut(recordingId, parsed.shortcut);
      if (result.ok) {
        setRecordingId(null);
        setFeedback(null);
        setPendingConflict(null);
      } else {
        setRecordingId(null);
        setFeedback(null);
        setPendingConflict({
          commandId: recordingId,
          shortcut: parsed.shortcut,
          conflictId: result.conflictId,
        });
      }
    }

    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && recordingButtonRef.current?.contains(target)) {
        return;
      }
      setRecordingId(null);
      setFeedback(null);
    }

    window.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      document.removeEventListener('pointerdown', onPointerDown);
      resumeShortcuts();
    };
  }, [recordingId]);

  function handleToggleRecording(commandId: string) {
    setFeedback(null);
    setPendingConflict(null);
    setRecordingId((current) => (current === commandId ? null : commandId));
  }

  function handleReplaceConflict() {
    if (!pendingConflict) return;
    setCommandShortcut(pendingConflict.commandId, pendingConflict.shortcut, {
      replaceConflict: true,
    });
    setPendingConflict(null);
    setFeedback(null);
  }

  function handleResetSingle(commandId: string) {
    resetCommandShortcut(commandId);
    if (recordingId === commandId) setRecordingId(null);
    if (pendingConflict?.commandId === commandId || pendingConflict?.conflictId === commandId) {
      setPendingConflict(null);
    }
    setFeedback(null);
  }

  function handleConfirmResetAll() {
    resetAllShortcuts();
    setRecordingId(null);
    setFeedback(null);
    setPendingConflict(null);
    setConfirmResetOpen(false);
  }

  const conflictLabel = pendingConflict
    ? (getRegisteredCommand(pendingConflict.conflictId)?.label ?? pendingConflict.conflictId)
    : null;

  return (
    <div className="flex max-w-xl flex-col">
      <div className="flex items-center justify-between gap-4">
        <h2 className="text-lg font-semibold text-text">快捷键</h2>
        <Button
          variant="ghost"
          size="sm"
          disabled={!hasCustomOverrides}
          onClick={() => setConfirmResetOpen(true)}
        >
          恢复默认
        </Button>
      </div>

      <div className="mt-2 flex min-h-7 items-center justify-between gap-2">
        {pendingConflict ? (
          <>
            <span role="alert" className="min-w-0 truncate text-xs text-danger">
              与「{conflictLabel}」冲突
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={handleReplaceConflict}
                className="cursor-pointer rounded-control bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-text transition-opacity hover:opacity-90"
              >
                替换
              </button>
              <button
                type="button"
                onClick={() => setPendingConflict(null)}
                className="cursor-pointer rounded-control border border-border bg-surface px-2.5 py-0.5 text-xs font-medium text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
              >
                取消
              </button>
            </div>
          </>
        ) : feedback ? (
          <span role="alert" className="text-xs text-danger">
            {feedback}
          </span>
        ) : recordingId ? (
          <span className="text-xs text-text-muted">按下组合键</span>
        ) : (
          <span aria-hidden="true" className="text-xs">
            &nbsp;
          </span>
        )}
      </div>

      <div className="mt-3 flex flex-col gap-6">
        {registry.scopes.map((scope) => {
          const scopeCommands = registry.commands.filter((cmd) => cmd.scopeId === scope.id);
          if (scopeCommands.length === 0) return null;

          return (
            <div key={scope.id}>
              <h3 className="mb-1.5 text-xs font-medium text-text-muted">{scope.label}</h3>
              <div className="divide-y divide-border-subtle border-t border-border-subtle">
                {scopeCommands.map((definition) => {
                  const shortcuts = getCommandShortcuts(definition.id);
                  const keyGroups = shortcuts
                    .map((shortcut) => formatShortcutKeys(shortcut))
                    .filter((keys) => keys.length > 0);
                  const isRecording = recordingId === definition.id;
                  const isCustomized = Object.prototype.hasOwnProperty.call(
                    overrides,
                    definition.id,
                  );

                  return (
                    <div
                      key={definition.id}
                      className="flex items-center justify-between gap-4 py-2.5"
                    >
                      <span className="min-w-0 truncate text-sm font-medium text-text">
                        {definition.label}
                      </span>

                      <div className="flex shrink-0 items-center gap-2">
                        <button
                          ref={isRecording ? recordingButtonRef : undefined}
                          type="button"
                          aria-label={`${definition.label}快捷键`}
                          aria-pressed={isRecording}
                          onClick={() => handleToggleRecording(definition.id)}
                          className={cn(
                            'inline-flex h-7 min-w-28 shrink-0 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-control border px-2 text-xs font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                            isRecording
                              ? 'border-accent bg-accent/10 text-accent'
                              : 'border-border bg-surface text-text hover:bg-surface-muted',
                          )}
                        >
                          {isRecording ? (
                            <span>请按键…</span>
                          ) : keyGroups.length > 0 ? (
                            keyGroups.map((keys, groupIndex) => (
                              <span
                                key={shortcuts[groupIndex] ?? groupIndex}
                                className="inline-flex items-center gap-1"
                              >
                                {groupIndex > 0 ? (
                                  <span className="px-0.5 text-2xs text-text-muted/60">/</span>
                                ) : null}
                                {keys.map((key, keyIndex) => (
                                  <kbd
                                    key={`${key}-${keyIndex}`}
                                    className="rounded-xs border border-border-subtle bg-surface-muted px-1.5 py-0.5 text-2xs font-medium text-text-muted"
                                  >
                                    {key}
                                  </kbd>
                                ))}
                              </span>
                            ))
                          ) : (
                            <span className="text-text-muted">未绑定</span>
                          )}
                        </button>

                        <div className="flex w-10 shrink-0 justify-end">
                          {isCustomized ? (
                            <button
                              type="button"
                              aria-label={`恢复${definition.label}默认快捷键`}
                              onClick={() => handleResetSingle(definition.id)}
                              className="cursor-pointer rounded-control px-1.5 py-1 text-xs font-medium text-text-muted outline-none transition-colors hover:bg-surface-muted hover:text-text focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                            >
                              恢复
                            </button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      <ConfirmDialog
        open={confirmResetOpen}
        onOpenChange={setConfirmResetOpen}
        title="恢复默认快捷键"
        description="将所有快捷键还原为初始配置。"
        consequence="已自定义的键位与禁用设置将被清除。"
        confirmLabel="恢复默认"
        variant="destructive"
        onConfirm={handleConfirmResetAll}
      />
    </div>
  );
}
