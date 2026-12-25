import { ChevronDown, Clock, Coffee, PencilLine } from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { cn } from '@/lib/classNames';
import type { ActivePresenceStatus, PresenceMember, PresenceStatus } from '@/lib/realtimeClient';

export const PRESENCE_TYPING_DEBOUNCE_MS = 300;
export const PRESENCE_IDLE_TIMEOUT_MS = 10_000;
export const PRESENCE_LEAVE_TIMEOUT_MS = 5 * 60_000;

const STATUS_PRIORITY: Record<ActivePresenceStatus, number> = {
  input: 0,
  wait: 1,
  leave: 2,
};

const MANUAL_OPTIONS: Array<{ value: 'idle' | 'wait' | 'leave'; label: string }> = [
  { value: 'idle', label: '空闲' },
  { value: 'wait', label: '等待扮演' },
  { value: 'leave', label: '暂离' },
];

export interface PresenceBarHandle {
  notifyTyping: () => void;
  notifySubmitted: () => void;
}

export interface PresenceBarProps {
  roomId: string;
  joined: boolean;
  isObserver?: boolean;
  readOnly?: boolean;
  currentUserId: string;
  presenceMembers: readonly PresenceMember[];
  memberNames: ReadonlyMap<string, string>;
  onSendPresence: (status: PresenceStatus, windowId?: string) => void;
  variant?: 'bar' | 'inline';
}

export const PresenceBar = forwardRef<PresenceBarHandle, PresenceBarProps>(function PresenceBar(
  {
    roomId,
    joined,
    isObserver = false,
    readOnly = false,
    currentUserId,
    presenceMembers,
    memberNames,
    onSendPresence,
    variant = 'bar',
  },
  ref,
) {
  const canSendPresence = joined && !isObserver && !readOnly;
  const windowIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : 'window-main',
  );

  const [selfStatus, setSelfStatus] = useState<'idle' | 'wait' | 'leave'>('idle');
  const [typingActive, setTypingActive] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const manualStatusRef = useRef<'idle' | 'wait' | 'leave'>('idle');
  const lastSentStatusRef = useRef<PresenceStatus>('idle');
  const typingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const leaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSendPresenceRef = useRef(onSendPresence);
  onSendPresenceRef.current = onSendPresence;
  const canSendRef = useRef(canSendPresence);
  canSendRef.current = canSendPresence;

  const clearAllTimers = useCallback(() => {
    if (typingDebounceRef.current) {
      clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  }, []);

  const emitStatus = useCallback((status: PresenceStatus, force = false) => {
    if (!canSendRef.current) return;
    if (!force && lastSentStatusRef.current === status) return;
    lastSentStatusRef.current = status;
    onSendPresenceRef.current(status, windowIdRef.current);
  }, []);

  const scheduleLeaveTimer = useCallback(() => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    if (!canSendRef.current) return;
    leaveTimerRef.current = setTimeout(() => {
      leaveTimerRef.current = null;
      if (!canSendRef.current) return;
      setSelfStatus('leave');
      emitStatus('leave');
    }, PRESENCE_LEAVE_TIMEOUT_MS);
  }, [emitStatus]);

  // Reset timers and status when switching rooms or losing send permission
  useEffect(() => {
    clearAllTimers();
    manualStatusRef.current = 'idle';
    lastSentStatusRef.current = 'idle';
    setSelfStatus('idle');
    setTypingActive(false);
    setMenuOpen(false);
    if (canSendPresence) {
      scheduleLeaveTimer();
    }
    return () => {
      clearAllTimers();
    };
  }, [canSendPresence, clearAllTimers, roomId, scheduleLeaveTimer]);

  // Close dropdown on outside click or Escape
  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: PointerEvent) {
      if (menuRef.current?.contains(event.target as Node)) return;
      setMenuOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const notifyTyping = useCallback(() => {
    if (!canSendRef.current) return;

    if (manualStatusRef.current !== 'idle') {
      if (manualStatusRef.current !== 'leave') {
        scheduleLeaveTimer();
      }
      return;
    }

    // Throttle instead of trailing-reset debounce so continuous typing never starves 'input'.
    if (lastSentStatusRef.current !== 'input' && !typingDebounceRef.current) {
      typingDebounceRef.current = setTimeout(() => {
        typingDebounceRef.current = null;
        if (!canSendRef.current || manualStatusRef.current !== 'idle') return;
        setSelfStatus('idle');
        setTypingActive(true);
        emitStatus('input');
      }, PRESENCE_TYPING_DEBOUNCE_MS);
    }

    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
    }
    idleTimerRef.current = setTimeout(() => {
      idleTimerRef.current = null;
      if (!canSendRef.current) return;
      if (lastSentStatusRef.current === 'input') {
        const fallback = manualStatusRef.current;
        setTypingActive(false);
        setSelfStatus(fallback);
        emitStatus(fallback);
      }
    }, PRESENCE_IDLE_TIMEOUT_MS);

    scheduleLeaveTimer();
  }, [emitStatus, scheduleLeaveTimer]);

  const notifySubmitted = useCallback(() => {
    if (!canSendRef.current) return;
    if (typingDebounceRef.current) {
      clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    setTypingActive(false);
    if (lastSentStatusRef.current === 'input') {
      const fallback = manualStatusRef.current;
      setSelfStatus(fallback);
      emitStatus(fallback, true);
    }
    if (manualStatusRef.current !== 'leave') {
      scheduleLeaveTimer();
    }
  }, [emitStatus, scheduleLeaveTimer]);

  useImperativeHandle(
    ref,
    () => ({
      notifyTyping,
      notifySubmitted,
    }),
    [notifySubmitted, notifyTyping],
  );

  function handleSelectManualStatus(next: 'idle' | 'wait' | 'leave') {
    setMenuOpen(false);
    if (!canSendPresence) return;
    if (typingDebounceRef.current) {
      clearTimeout(typingDebounceRef.current);
      typingDebounceRef.current = null;
    }
    if (idleTimerRef.current) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    manualStatusRef.current = next;
    setTypingActive(false);
    setSelfStatus(next);
    emitStatus(next, true);
    if (next === 'leave') {
      if (leaveTimerRef.current) {
        clearTimeout(leaveTimerRef.current);
        leaveTimerRef.current = null;
      }
    } else {
      scheduleLeaveTimer();
    }
  }

  const orderedMembers = useMemo(() => {
    return [...presenceMembers]
      .filter((m) => !(currentUserId && m.userId === currentUserId && m.status === 'input'))
      .sort((a, b) => STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status]);
  }, [currentUserId, presenceMembers]);

  const currentManualLabel = typingActive
    ? '正在输入'
    : (MANUAL_OPTIONS.find((opt) => opt.value === selfStatus)?.label ?? '空闲');

  if (orderedMembers.length === 0 && !canSendPresence) {
    return null;
  }

  const manualStatusControl = canSendPresence ? (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        aria-label="切换个人状态"
        aria-expanded={menuOpen}
        onClick={() => setMenuOpen((prev) => !prev)}
        className={cn(
          'inline-flex cursor-pointer items-center gap-1 rounded-control px-2 py-0.5 text-2xs font-medium transition-colors',
          typingActive
            ? 'bg-accent/15 text-accent hover:bg-accent/20'
            : selfStatus === 'wait'
              ? 'bg-info/15 text-info hover:bg-info/20'
              : selfStatus === 'leave'
                ? 'bg-warning/15 text-warning hover:bg-warning/20'
                : 'text-text-muted hover:bg-surface-muted hover:text-text',
        )}
      >
        <span
          aria-hidden="true"
          className={cn(
            'size-1.5 rounded-full',
            typingActive
              ? 'animate-pulse bg-accent'
              : selfStatus === 'wait'
                ? 'bg-info'
                : selfStatus === 'leave'
                  ? 'bg-warning'
                  : 'bg-success',
          )}
        />
        <span>{currentManualLabel}</span>
        <ChevronDown className="icon-stroke size-3 opacity-75" />
      </button>

      {menuOpen ? (
        <div
          role="menu"
          aria-label="手动状态选择"
          className={cn(
            'absolute bottom-full z-30 mb-1.5 flex w-28 flex-col gap-0.5 rounded-overlay border border-border bg-surface p-1 shadow-md',
            variant === 'inline' ? 'left-0' : 'right-0',
          )}
        >
          {MANUAL_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              role="menuitem"
              onClick={() => handleSelectManualStatus(opt.value)}
              className={cn(
                'w-full cursor-pointer rounded-control px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-surface-muted',
                selfStatus === opt.value ? 'bg-accent/15 font-semibold text-accent' : 'text-text',
              )}
            >
              {opt.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  ) : null;

  if (variant === 'inline') {
    return (
      <div aria-label="房间在线状态" className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {manualStatusControl}
        {orderedMembers.map((member) => {
          const name = memberNames.get(member.userId) ?? member.userId;
          return (
            <PresenceCapsule
              key={`${member.userId}:${member.status}`}
              name={name}
              status={member.status}
            />
          );
        })}
      </div>
    );
  }

  return (
    <div
      aria-label="房间在线状态"
      className="shrink-0 border-t border-border-subtle bg-surface px-3 py-1"
    >
      <div className="mx-auto flex w-full max-w-3xl items-center justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {orderedMembers.length === 0 ? (
            <span className="text-2xs text-text-muted">暂无成员动态</span>
          ) : (
            orderedMembers.map((member) => {
              const name = memberNames.get(member.userId) ?? member.userId;
              return (
                <PresenceCapsule
                  key={`${member.userId}:${member.status}`}
                  name={name}
                  status={member.status}
                />
              );
            })
          )}
        </div>

        {manualStatusControl}
      </div>
    </div>
  );
});

function PresenceCapsule({ name, status }: { name: string; status: ActivePresenceStatus }) {
  if (status === 'input') {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm bg-accent/12 px-1.5 py-0.5 text-2xs text-accent">
        <PencilLine className="icon-stroke size-3" />
        <span className="max-w-24 truncate font-medium">{name}</span>
        <span>正在输入</span>
      </span>
    );
  }
  if (status === 'wait') {
    return (
      <span className="inline-flex items-center gap-1 rounded-sm bg-info/12 px-1.5 py-0.5 text-2xs text-info">
        <Clock className="icon-stroke size-3" />
        <span className="max-w-24 truncate font-medium">{name}</span>
        <span>等待扮演</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-sm bg-warning/12 px-1.5 py-0.5 text-2xs text-warning">
      <Coffee className="icon-stroke size-3" />
      <span className="max-w-24 truncate font-medium">{name}</span>
      <span>暂离</span>
    </span>
  );
}
