import { useCallback, useEffect, useRef, useState, type PointerEvent } from 'react';

export function usePressReveal(): {
  revealed: boolean;
  dismiss: () => void;
  bind: {
    onPointerDown: (event: PointerEvent<HTMLElement>) => void;
    onPointerUp: () => void;
    onPointerCancel: () => void;
    onPointerLeave: () => void;
  };
} {
  const [revealed, setRevealed] = useState(false);
  const timerRef = useRef<number | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const dismiss = useCallback(() => {
    clear();
    setRevealed(false);
  }, [clear]);

  useEffect(() => clear, [clear]);

  useEffect(() => {
    if (!revealed) return;

    function handlePointerDown(event: globalThis.PointerEvent) {
      const target = event.target;
      if (target instanceof Node && targetRef.current?.contains(target)) return;
      setRevealed(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setRevealed(false);
      }
    }

    function handleDismiss() {
      setRevealed(false);
    }

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('blur', handleDismiss);
    window.addEventListener('scroll', handleDismiss, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('blur', handleDismiss);
      window.removeEventListener('scroll', handleDismiss, true);
    };
  }, [revealed]);

  return {
    revealed,
    dismiss,
    bind: {
      onPointerDown: (event) => {
        if (event.pointerType === 'mouse') return;
        targetRef.current = event.currentTarget;
        clear();
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          setRevealed(true);
        }, 500);
      },
      onPointerUp: clear,
      onPointerCancel: clear,
      onPointerLeave: clear,
    },
  };
}
