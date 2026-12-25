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

export function resolveWindowEntryAsset(entry: string | undefined): string {
  const trimmed = entry?.trim() ?? '';
  if (!trimmed) return 'index.html';
  const parts = trimmed.replaceAll('\\', '/').split('/').filter(Boolean);
  const base = parts.at(-1);
  return base && base !== '.' && base !== '..' ? base : 'index.html';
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

export interface PluginBridgeSessionOptions {
  nonce: string;
  roomId: string;
  pluginDigest: string;
  allowedMethods?: readonly string[];
  getTargetWindow: () => BridgeMessageTarget | null;
  fetchContext: (roomId: string) => Promise<BridgeContext>;
  runQuery: (roomId: string, body: QueryInput) => Promise<unknown>;
  invokeCommand: (body: ChatCommandSubmit) => Promise<Receipt>;
  onTrackInvocation?: (invocationId: string) => void;
  onClose?: () => void;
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

export function createPluginBridgeSession(
  options: PluginBridgeSessionOptions,
): PluginBridgeSession {
  const allowedMethods = new Set(options.allowedMethods ?? DEFAULT_BRIDGE_METHODS);
  let subscribed = false;
  let disposed = false;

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
      if (disposed || !subscribed) return;
      options.getTargetWindow()?.postMessage(
        {
          type: 'bridge.changed',
          nonce: options.nonce,
        },
        '*',
      );
    },

    isSubscribed: () => subscribed,

    dispose() {
      disposed = true;
      subscribed = false;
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
        if (!allowedMethods.has(m.method)) {
          throw new Error('unsupported_bridge_method');
        }

        switch (m.method) {
          case 'context': {
            const context = await options.fetchContext(options.roomId);
            if (context.plugin.contentDigest !== options.pluginDigest) {
              throw new Error('binding_changed');
            }
            respond(m.id, context);
            return;
          }

          case 'query': {
            if (!isPlainObject(m.input) || typeof m.input.name !== 'string' || !m.input.name) {
              throw new Error('invalid_bridge_input');
            }
            const result = await options.runQuery(options.roomId, {
              name: m.input.name,
              input: m.input.input ?? {},
              expectedPluginDigest: options.pluginDigest,
            });
            respond(m.id, result);
            return;
          }

          case 'invoke': {
            if (!isPlainObject(m.input)) {
              throw new Error('invalid_bridge_input');
            }
            if (Object.keys(m.input).some((key) => !ALLOWED_INVOKE_KEYS.has(key))) {
              throw new Error('invalid_bridge_input');
            }
            if (
              typeof m.input.clientOperationId !== 'string' ||
              !m.input.clientOperationId ||
              typeof m.input.targetAction !== 'string' ||
              !m.input.targetAction
            ) {
              throw new Error('invalid_bridge_input');
            }
            const receipt = await options.invokeCommand({
              clientOperationId: m.input.clientOperationId,
              targetAction: m.input.targetAction,
              structuredInput: m.input.structuredInput ?? {},
              ...(m.input.audience
                ? { audience: m.input.audience as ChatCommandSubmitAudience }
                : {}),
              roomId: options.roomId,
              expectedPluginDigest: options.pluginDigest,
            });
            if (
              receipt.invocationId &&
              (receipt.status === 'queued' || receipt.status === 'running' || !receipt.status)
            ) {
              options.onTrackInvocation?.(receipt.invocationId);
            }
            respond(m.id, receipt);
            return;
          }

          case 'subscribe': {
            subscribed = true;
            respond(m.id, { ok: true });
            return;
          }

          case 'close': {
            respond(m.id, { ok: true });
            options.onClose?.();
            return;
          }

          default:
            throw new Error('unsupported_bridge_method');
        }
      } catch (err) {
        const code =
          getApiErrorCode(err) ??
          (err instanceof Error && err.message ? err.message : 'bridge_error');
        respond(m.id, undefined, code);
      }
    },
  };
}
