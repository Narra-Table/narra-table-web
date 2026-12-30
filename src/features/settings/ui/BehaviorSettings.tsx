export function BehaviorSettings({
  edgeAutoScroll,
  onEdgeAutoScrollChange,
  autoBracketOoc = true,
  onAutoBracketOocChange,
}: {
  edgeAutoScroll: boolean;
  onEdgeAutoScrollChange: (enabled: boolean) => void;
  autoBracketOoc?: boolean;
  onAutoBracketOocChange?: (enabled: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold text-text">交互</h2>
      <div className="flex max-w-xl items-center justify-between gap-6">
        <div>
          <h3 className="text-sm font-medium text-text">边缘自动滚动</h3>
          <p className="mt-1 text-xs text-text-muted">
            鼠标停留在空间窗口区域左右边缘时，自动横向移动窗口区域
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-label="边缘自动滚动"
          aria-checked={edgeAutoScroll}
          onClick={() => onEdgeAutoScrollChange(!edgeAutoScroll)}
          className={[
            'relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors',
            edgeAutoScroll ? 'border-accent bg-accent' : 'border-border bg-surface-muted',
          ].join(' ')}
        >
          <span
            className={[
              'absolute top-1 left-0 size-4 rounded-full bg-surface shadow-xs transition-transform',
              edgeAutoScroll ? 'translate-x-6' : 'translate-x-1',
            ].join(' ')}
          />
        </button>
      </div>

      {onAutoBracketOocChange ? (
        <div className="flex max-w-xl items-center justify-between gap-6">
          <div>
            <h3 className="text-sm font-medium text-text">输入括号自动切换场外</h3>
          </div>
          <button
            type="button"
            role="switch"
            aria-label="输入括号自动切换场外"
            aria-checked={autoBracketOoc}
            onClick={() => onAutoBracketOocChange(!autoBracketOoc)}
            className={[
              'relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors',
              autoBracketOoc ? 'border-accent bg-accent' : 'border-border bg-surface-muted',
            ].join(' ')}
          >
            <span
              className={[
                'absolute top-1 left-0 size-4 rounded-full bg-surface shadow-xs transition-transform',
                autoBracketOoc ? 'translate-x-6' : 'translate-x-1',
              ].join(' ')}
            />
          </button>
        </div>
      ) : null}
    </div>
  );
}
