import type {
  BridgeContext,
  ChatCommandSubmit,
  ChatCommandSubmitAudience,
  QueryInput,
  Receipt,
} from '@/api/model';
import { getApiErrorCode } from '@/lib/apiClient';

const DEFAULT_BRIDGE_METHODS = ['context', 'query', 'invoke', 'subscribe', 'close'] as const;
const ALLOWED_REQUEST_KEYS = new Set(['id', 'nonce', 'method', 'input']);
const ALLOWED_INVOKE_KEYS = new Set([
  'clientOperationId',
  'targetAction',
  'structuredInput',
  'audience',
]);

export function resolveWindowEntryAsset(
  entry: string | undefined,
  fallback = 'index.html',
): string {
  const trimmed = entry?.trim() ?? '';
  if (!trimmed) return fallback;
  const parts = trimmed.replaceAll('\\', '/').split('/').filter(Boolean);
  const base = parts.at(-1);
  return base && base !== '.' && base !== '..' ? base : fallback;
}

function extractLocalAssetBasename(rawRef: string | null | undefined): string | null {
  const trimmed = rawRef?.trim() ?? '';
  if (!trimmed || /^(?:https?:|data:|blob:|\/\/)/i.test(trimmed)) return null;
  const cleanPath = trimmed.split(/[?#]/)[0] ?? '';
  const parts = cleanPath.replaceAll('\\', '/').split('/').filter(Boolean);
  const base = parts.at(-1);
  return base && base !== '.' && base !== '..' ? base : null;
}

export function resolveWindowLinkedAssets(html: string): {
  jsAsset: string;
  cssAsset: string;
} {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const scriptSrc = doc.querySelector('script[src]')?.getAttribute('src');
  const linkHref = doc.querySelector('link[rel="stylesheet"][href]')?.getAttribute('href');
  return {
    jsAsset: extractLocalAssetBasename(scriptSrc) ?? 'index.js',
    cssAsset: extractLocalAssetBasename(linkHref) ?? 'style.css',
  };
}

export function buildSandboxedWindowSrcdoc({
  html,
  css,
  js,
  nonce,
}: {
  html: string;
  css: string;
  js: string;
  nonce: string;
}): string {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc
    .querySelectorAll('script, link, base, iframe, object, embed, meta[http-equiv]')
    .forEach((node) => node.remove());

  const csp = doc.createElement('meta');
  csp.httpEquiv = 'Content-Security-Policy';
  csp.content = [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join('; ');
  doc.head.prepend(csp);

  const style = doc.createElement('style');
  style.setAttribute('nonce', nonce);
  style.textContent = css.replace(/<\/style/gi, '<\\/style');
  doc.head.append(style);

  const script = doc.createElement('script');
  script.setAttribute('nonce', nonce);
  script.textContent = js.replace(/<\/script/gi, '<\\/script');
  doc.body.append(script);

  return `<!doctype html>${doc.documentElement.outerHTML}`;
}

export interface BridgeMessageTarget {
  postMessage(message: unknown, targetOrigin: string): void;
}

export interface PluginBridgeDispatchOptions {
  roomId: string;
  pluginDigest: string;
  allowedMethods?: readonly string[];
  fetchContext: (roomId: string) => Promise<BridgeContext>;
  runQuery: (roomId: string, body: QueryInput) => Promise<unknown>;
  invokeCommand: (body: ChatCommandSubmit) => Promise<Receipt>;
  onTrackInvocation?: (invocationId: string) => void;
  onClose?: () => void;
}

export interface PluginBridgeRpcHandler {
  handleRpc: (method: string, input?: unknown) => Promise<unknown>;
  isSubscribed: () => boolean;
  dispose: () => void;
}

export interface PluginBridgeSessionOptions extends PluginBridgeDispatchOptions {
  nonce: string;
  getTargetWindow: () => BridgeMessageTarget | null;
}

export interface PluginBridgeInitOptions {
  focusCharacterId?: string;
}

export interface PluginBridgeSession {
  handleMessageEvent: (event: { source: unknown; data: unknown }) => Promise<void>;
  sendInit: (initial?: PluginBridgeInitOptions) => void;
  focusCharacter: (roomCharacterId: string) => void;
  notifyChanged: () => void;
  isSubscribed: () => boolean;
  dispose: () => void;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function normalizePluginBridgeError(err: unknown): string {
  return (
    getApiErrorCode(err) ?? (err instanceof Error && err.message ? err.message : 'bridge_error')
  );
}

export function createPluginBridgeRpcHandler(
  options: PluginBridgeDispatchOptions,
): PluginBridgeRpcHandler {
  const allowedMethods = new Set(options.allowedMethods ?? DEFAULT_BRIDGE_METHODS);
  let subscribed = false;
  let disposed = false;

  return {
    isSubscribed: () => subscribed,

    dispose() {
      disposed = true;
      subscribed = false;
    },

    async handleRpc(method, input) {
      if (disposed) {
        throw new Error('bridge_error');
      }

      try {
        if (!allowedMethods.has(method)) {
          throw new Error('unsupported_bridge_method');
        }

        switch (method) {
          case 'context': {
            const context = await options.fetchContext(options.roomId);
            if (context.plugin.contentDigest !== options.pluginDigest) {
              throw new Error('binding_changed');
            }
            return context;
          }

          case 'query': {
            if (!isPlainObject(input) || typeof input.name !== 'string' || !input.name) {
              throw new Error('invalid_bridge_input');
            }
            return await options.runQuery(options.roomId, {
              name: input.name,
              input: input.input ?? {},
              expectedPluginDigest: options.pluginDigest,
            });
          }

          case 'invoke': {
            if (!isPlainObject(input)) {
              throw new Error('invalid_bridge_input');
            }
            if (Object.keys(input).some((key) => !ALLOWED_INVOKE_KEYS.has(key))) {
              throw new Error('invalid_bridge_input');
            }
            if (
              typeof input.clientOperationId !== 'string' ||
              !input.clientOperationId ||
              typeof input.targetAction !== 'string' ||
              !input.targetAction
            ) {
              throw new Error('invalid_bridge_input');
            }
            const receipt = await options.invokeCommand({
              clientOperationId: input.clientOperationId,
              targetAction: input.targetAction,
              structuredInput: input.structuredInput ?? {},
              ...(input.audience ? { audience: input.audience as ChatCommandSubmitAudience } : {}),
              roomId: options.roomId,
              expectedPluginDigest: options.pluginDigest,
            });
            if (
              receipt.invocationId &&
              (receipt.status === 'queued' || receipt.status === 'running' || !receipt.status)
            ) {
              options.onTrackInvocation?.(receipt.invocationId);
            }
            return receipt;
          }

          case 'subscribe': {
            subscribed = true;
            return { ok: true };
          }

          case 'close': {
            options.onClose?.();
            return { ok: true };
          }

          default:
            throw new Error('unsupported_bridge_method');
        }
      } catch (err) {
        throw new Error(normalizePluginBridgeError(err));
      }
    },
  };
}

export function createPluginBridgeSession(
  options: PluginBridgeSessionOptions,
): PluginBridgeSession {
  let disposed = false;
  let closeRequested = false;
  const rpc = createPluginBridgeRpcHandler({
    roomId: options.roomId,
    pluginDigest: options.pluginDigest,
    allowedMethods: options.allowedMethods,
    fetchContext: options.fetchContext,
    runQuery: options.runQuery,
    invokeCommand: options.invokeCommand,
    onTrackInvocation: options.onTrackInvocation,
    onClose: () => {
      closeRequested = true;
    },
  });

  function respond(id: string, result?: unknown, error?: string) {
    if (disposed) return;
    const target = options.getTargetWindow();
    if (!target) return;
    target.postMessage(
      {
        id,
        nonce: options.nonce,
        ...(error !== undefined ? { error } : { result }),
      },
      '*',
    );
  }

  return {
    sendInit(initial) {
      if (disposed) return;
      const focusCharacterId = initial?.focusCharacterId?.trim();
      options.getTargetWindow()?.postMessage(
        {
          type: 'bridge.init',
          nonce: options.nonce,
          ...(focusCharacterId ? { focusCharacterId } : {}),
        },
        '*',
      );
    },

    focusCharacter(roomCharacterId) {
      if (disposed) return;
      const trimmed = roomCharacterId.trim();
      if (!trimmed) return;
      options.getTargetWindow()?.postMessage(
        {
          type: 'bridge.focusCharacter',
          nonce: options.nonce,
          roomCharacterId: trimmed,
        },
        '*',
      );
    },

    notifyChanged() {
      if (disposed || !rpc.isSubscribed()) return;
      options.getTargetWindow()?.postMessage(
        {
          type: 'bridge.changed',
          nonce: options.nonce,
        },
        '*',
      );
    },

    isSubscribed: () => rpc.isSubscribed(),

    dispose() {
      disposed = true;
      rpc.dispose();
    },

    async handleMessageEvent(event) {
      if (disposed) return;
      const target = options.getTargetWindow();
      if (!target || event.source !== target) return;
      if (!isPlainObject(event.data)) return;

      const m = event.data;
      if (m.nonce !== options.nonce) return;
      if (typeof m.id !== 'string' || !m.id || typeof m.method !== 'string') return;

      try {
        if (Object.keys(m).some((key) => !ALLOWED_REQUEST_KEYS.has(key))) {
          throw new Error('invalid_bridge_request');
        }

        closeRequested = false;
        const result = await rpc.handleRpc(m.method, m.input);
        respond(m.id, result);
        if (closeRequested) {
          options.onClose?.();
        }
      } catch (err) {
        respond(m.id, undefined, normalizePluginBridgeError(err));
      }
    },
  };
}
