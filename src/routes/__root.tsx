import { createRootRoute, Outlet } from '@tanstack/react-router';
import { Button, buttonClassName } from '@/components/ui/button';
import { CommandPalette } from '@/components/ui/command-palette';
import { TooltipProvider } from '@/components/ui/tooltip';
import { AppToolbar, AppToolbarProvider } from '@/features/app-toolbar';
import { useGlobalShortcutListener } from '@/lib/shortcuts';
import { ensureGlobalShortcutsRegistered } from '@/lib/shortcuts/globalCommands';

const RootLayout = () => {
  ensureGlobalShortcutsRegistered();
  useGlobalShortcutListener();

  return (
    <TooltipProvider delayDuration={350} skipDelayDuration={120}>
      <AppToolbarProvider>
        <div className="h-dvh overflow-hidden bg-app-bg text-text">
          <div className="h-full min-h-0 overflow-hidden">
            <Outlet />
          </div>
          <div id="toolbar-root" />
          <div id="modal-root" />
          <div id="toast-root" />
          <AppToolbar />
          <CommandPalette />
        </div>
      </AppToolbarProvider>
    </TooltipProvider>
  );
};

const RootPending = () => (
  <div className="grid min-h-screen place-items-center bg-app-bg text-sm text-text-muted">
    页面加载中...
  </div>
);

const RootError = () => (
  <div className="grid min-h-dvh place-items-center bg-app-bg p-6 text-text">
    <section
      role="alert"
      className="w-full max-w-md rounded-card border border-border bg-surface p-6 shadow-sm"
    >
      <h1 className="text-xl font-semibold text-text">页面加载出现异常</h1>
      <p className="mt-2 text-sm text-text-muted">
        当前页面发生意外错误，未能正常显示。你可以刷新页面重试，或返回空间大厅继续使用。
      </p>
      <div className="mt-5 flex items-center justify-end gap-2">
        <a href="/" className={buttonClassName({ variant: 'secondary' })}>
          返回大厅
        </a>
        <Button type="button" onClick={() => window.location.reload()}>
          刷新页面
        </Button>
      </div>
    </section>
  </div>
);

export const Route = createRootRoute({
  component: RootLayout,
  errorComponent: RootError,
  pendingComponent: RootPending,
});
