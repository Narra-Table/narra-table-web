import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  capabilities as fetchCapabilities,
  pluginWindowAsset,
  runRoomQuery,
  submitInvocation,
  windowContext as fetchWindowContext,
} from '@/api';
import type { Room, Window as PluginWindowManifest } from '@/api/model';
import { Select } from '@/components/ui/select';
import { ApiError, unwrapApiResponse } from '@/lib/apiClient';
import { realtimeCoordinator, useRoomRealtime } from '@/lib/realtimeClient';
import {
  buildSandboxedWindowSrcdoc,
  createPluginBridgeSession,
  resolveWindowEntryAsset,
  resolveWindowLinkedAssets,
  type PluginBridgeSession,
} from '../../lib/pluginBridge';

interface LoadedPluginBundle {
  pluginId: string;
  pluginVersion: string;
  pluginDigest: string;
  windowId: string;
  windows: PluginWindowManifest[];
  nonce: string;
  srcdoc: string;
}

export interface PluginFocusCharacterRequest {
  roomCharacterId: string;
  requestId: number;
}

const COMMON_WINDOW_TITLES: Readonly<Record<string, string>> = {
  sheet: '角色卡',
  character: '角色卡',
  character_sheet: '角色卡',
  rule: '规则面板',
  rules: '规则面板',
  reference: '规则速查',
  dice: '掷骰工具',
  combat: '战斗面板',
};

function formatPluginWindowTitle(
  win: PluginWindowManifest & { title?: string; label?: string },
): string {
  const declared = win.title?.trim() || win.label?.trim();
  if (declared) return declared;
  const known = COMMON_WINDOW_TITLES[win.windowId.toLowerCase()];
  if (known) return known;
  return win.windowId
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export function PluginWindow({
  room,
  frozen = false,
  focusCharacter,
  onCloseWindow,
  onJoinRoom,
}: {
  room?: Room;
  frozen?: boolean;
  focusCharacter?: PluginFocusCharacterRequest;
  onCloseWindow?: () => void;
  onJoinRoom: (roomId: string) => Promise<void>;
}) {
  const { state: realtime } = useRoomRealtime(room?.roomId, Boolean(room?.joined));
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const bridgeRef = useRef<PluginBridgeSession | null>(null);
  const iframeLoadedRef = useRef(false);
  const focusCharacterRef = useRef<PluginFocusCharacterRequest | undefined>(focusCharacter);
  focusCharacterRef.current = focusCharacter;
  const lastSentFocusRequestIdRef = useRef<number | null>(null);
  const onCloseRef = useRef(onCloseWindow);
  onCloseRef.current = onCloseWindow;

  const [selectedWindowId, setSelectedWindowId] = useState<string>('');
  const [reloadNonce, setReloadNonce] = useState(0);
  const [bundle, setBundle] = useState<LoadedPluginBundle | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);

  const roomId = room?.roomId;
  const joined = Boolean(room?.joined);

  useEffect(() => {
    iframeLoadedRef.current = false;
    if (!roomId || !joined || frozen) {
      bridgeRef.current?.dispose();
      bridgeRef.current = null;
      setBundle(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    void (async () => {
      try {
        const [ctxRes, capRes] = await Promise.all([
          fetchWindowContext(roomId),
          fetchCapabilities().catch(() => null),
        ]);
        if (cancelled) return;
        const ctxData = unwrapApiResponse(ctxRes);

        const provider = ctxData.plugin;
        const availableWindows = provider.windows ?? [];
        if (availableWindows.length === 0) {
          throw new Error(`当前规则插件（${provider.pluginId}）未声明任何可视化窗口`);
        }

        const chosenWindow =
          availableWindows.find((w) => w.windowId === selectedWindowId) ?? availableWindows[0]!;
        const targetWindowId = chosenWindow.windowId;
        const entryAsset = resolveWindowEntryAsset(chosenWindow.entry);
        const params = { roomId, digest: provider.contentDigest };

        const htmlRes = await pluginWindowAsset(
          provider.pluginId,
          targetWindowId,
          entryAsset,
          params,
        );
        if (cancelled) return;
        const html = String(unwrapApiResponse(htmlRes) ?? '');
        const { jsAsset, cssAsset } = resolveWindowLinkedAssets(html);

        const [jsRes, cssText] = await Promise.all([
          pluginWindowAsset(provider.pluginId, targetWindowId, jsAsset, params),
          pluginWindowAsset(provider.pluginId, targetWindowId, cssAsset, params)
            .then((res) => String(unwrapApiResponse(res) ?? ''))
            .catch(() => ''),
        ]);
        if (cancelled) return;
        const js = String(unwrapApiResponse(jsRes) ?? '');

        const nonce = crypto.randomUUID();
        const srcdoc = buildSandboxedWindowSrcdoc({
          html,
          css: cssText,
          js,
          nonce,
        });

        const allowedMethods = capRes
          ? (unwrapApiResponse(capRes).bridgeMethods ?? undefined)
          : undefined;

        bridgeRef.current?.dispose();
        const session = createPluginBridgeSession({
          nonce,
          roomId,
          pluginDigest: provider.contentDigest,
          allowedMethods,
          getTargetWindow: () => iframeRef.current?.contentWindow ?? null,
          fetchContext: async (targetRoomId) =>
            unwrapApiResponse(await fetchWindowContext(targetRoomId)),
          runQuery: async (targetRoomId, queryBody) =>
            unwrapApiResponse(await runRoomQuery(targetRoomId, queryBody)),
          invokeCommand: async (cmdBody) => unwrapApiResponse(await submitInvocation(cmdBody)),
          onTrackInvocation: (invocationId) => {
            realtimeCoordinator.trackInvocation(invocationId);
          },
          onClose: () => {
            onCloseRef.current?.();
          },
        });
        bridgeRef.current = session;

        setBundle({
          pluginId: provider.pluginId,
          pluginVersion: provider.implementationVersion,
          pluginDigest: provider.contentDigest,
          windowId: targetWindowId,
          windows: availableWindows,
          nonce,
          srcdoc,
        });
        setLoading(false);
      } catch (err) {
        if (cancelled) return;
        setBundle(null);
        setLoading(false);
        setError(
          err instanceof ApiError ? err.message : err instanceof Error ? err.message : '加载失败',
        );
      }
    })();

    return () => {
      cancelled = true;
      iframeLoadedRef.current = false;
      bridgeRef.current?.dispose();
      bridgeRef.current = null;
    };
  }, [frozen, joined, reloadNonce, roomId, selectedWindowId]);

  useEffect(() => {
    function onWindowMessage(event: MessageEvent) {
      const session = bridgeRef.current;
      if (!session) return;
      void session.handleMessageEvent(event);
    }
    window.addEventListener('message', onWindowMessage);
    return () => window.removeEventListener('message', onWindowMessage);
  }, []);

  // Push bridge.changed whenever live room state advances
  useEffect(() => {
    if (realtime.changeVersion > 0) {
      bridgeRef.current?.notifyChanged();
    }
  }, [realtime.changeVersion]);

  // Push bridge.focusCharacter when host asks to switch investigator after iframe init
  useEffect(() => {
    if (!focusCharacter || !iframeLoadedRef.current || !bridgeRef.current) return;
    if (lastSentFocusRequestIdRef.current === focusCharacter.requestId) return;
    lastSentFocusRequestIdRef.current = focusCharacter.requestId;
    bridgeRef.current.focusCharacter(focusCharacter.roomCharacterId);
  }, [bundle?.nonce, focusCharacter]);

  if (!room) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-surface p-6 text-sm text-text-muted">
        请先选择一个房间。
      </div>
    );
  }

  if (!room.joined) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 bg-surface p-6 text-center">
        <p className="text-sm text-text-muted">加入「{room.name}」后可加载规则沙箱窗口。</p>
        <button
          type="button"
          disabled={joining}
          onClick={() => {
            setJoining(true);
            void onJoinRoom(room.roomId).finally(() => setJoining(false));
          }}
          className="cursor-pointer rounded-control bg-accent px-4 py-2 text-xs font-semibold text-accent-text transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          {joining ? '正在加入…' : '加入房间'}
        </button>
      </div>
    );
  }

  if (frozen) {
    return (
      <div className="grid min-h-0 flex-1 place-items-center bg-surface p-6 text-sm text-warning">
        空间规则插件版本已冻结，无法打开交互沙箱窗口。
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-app-bg">
      <div className="flex items-center justify-between gap-2 border-b border-border-subtle bg-surface px-3 py-1.5 text-xs">
        <div className="flex min-w-0 items-center gap-2">
          <span className="inline-flex items-center gap-1.5 font-medium text-accent">
            <ShieldCheck className="icon-stroke size-3.5" aria-hidden="true" />
            {bundle ? `${bundle.pluginId} v${bundle.pluginVersion}` : '规则沙箱'}
          </span>
          {bundle && bundle.windows.length > 1 ? (
            <Select
              size="sm"
              aria-label="切换插件子窗口"
              value={bundle.windowId}
              onValueChange={setSelectedWindowId}
              className="w-auto min-w-28 py-1"
              options={bundle.windows.map((w) => ({
                value: w.windowId,
                label: formatPluginWindowTitle(w),
              }))}
            />
          ) : null}
        </div>
        <button
          type="button"
          aria-label="重新加载插件窗口"
          onClick={() => setReloadNonce((n) => n + 1)}
          className="inline-flex cursor-pointer items-center gap-1 rounded-control px-2 py-1 text-text-muted transition-colors hover:bg-surface-muted hover:text-text"
        >
          <RefreshCw className="icon-stroke size-3" aria-hidden="true" />
          重载
        </button>
      </div>

      {loading ? (
        <div className="grid min-h-0 flex-1 place-items-center p-6 text-xs text-text-muted">
          正在加载受控沙箱窗口资源…
        </div>
      ) : error ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-xs text-danger">{error}</p>
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="cursor-pointer rounded-control bg-surface-muted px-3 py-1.5 text-xs font-medium text-text transition-colors hover:bg-surface-muted/80"
          >
            重试加载
          </button>
        </div>
      ) : bundle ? (
        <iframe
          key={bundle.nonce}
          ref={iframeRef}
          title={`${bundle.pluginId} 规则窗口`}
          sandbox="allow-scripts"
          srcDoc={bundle.srcdoc}
          onLoad={() => {
            iframeLoadedRef.current = true;
            const currentFocus = focusCharacterRef.current;
            lastSentFocusRequestIdRef.current = currentFocus?.requestId ?? null;
            bridgeRef.current?.sendInit(
              currentFocus ? { focusCharacterId: currentFocus.roomCharacterId } : undefined,
            );
          }}
          className="min-h-0 w-full flex-1 border-0 bg-app-bg"
        />
      ) : null}
    </div>
  );
}
