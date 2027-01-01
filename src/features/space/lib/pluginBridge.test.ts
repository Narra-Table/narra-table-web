/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import type { BridgeContext } from '@/api/model';
import { ApiError } from '@/lib/apiClient';
import {
  buildSandboxedWindowSrcdoc,
  createPluginBridgeRpcHandler,
  createPluginBridgeSession,
  resolveWindowEntryAsset,
  resolveWindowLinkedAssets,
  type BridgeMessageTarget,
} from './pluginBridge';

const sampleContext: BridgeContext = {
  roomId: 'room-1',
  viewerUserId: 'user-1',
  plugin: {
    pluginId: 'mvp.test',
    implementationVersion: '0.1.0',
    contractVersion: '1',
    schemaVersion: '1',
    contentDigest: 'digest-abc',
    entry: 'dist/index.js',
    capabilities: ['character.read', 'character.write', 'dice.roll'],
    actions: [],
    queries: [],
    windows: [{ windowId: 'rule', entry: 'window/index.html' }],
    dependencies: [],
  },
  view: {
    messages: [],
    characters: [],
    members: [],
    roomStates: [],
    orderRevision: '0',
  },
};

describe('buildSandboxedWindowSrcdoc & window manifest asset resolution', () => {
  it('strips external scripts/links and injects per-instance nonce CSP', () => {
    const srcdoc = buildSandboxedWindowSrcdoc({
      html: '<!doctype html><html><head><link rel="stylesheet" href="https://evil.example/x.css"><script src="https://evil.example/x.js"></script></head><body><div id="app">Hi</div></body></html>',
      css: 'body { color: #eee; }',
      js: 'console.log("ok");',
      nonce: 'nonce-123',
    });

    expect(srcdoc).not.toContain('evil.example');
    expect(srcdoc).toContain("default-src 'none'");
    expect(srcdoc).toContain("script-src 'nonce-nonce-123'");
    expect(srcdoc).toContain("style-src 'nonce-nonce-123'");
    expect(srcdoc).toContain("connect-src 'none'");
    expect(srcdoc).toContain('<style nonce="nonce-123">');
    expect(srcdoc).toContain('<script nonce="nonce-123">');
  });

  it('resolves window.entry basename and linked assets with index.html fallback', () => {
    expect(resolveWindowEntryAsset(undefined)).toBe('index.html');
    expect(resolveWindowEntryAsset('')).toBe('index.html');
    expect(resolveWindowEntryAsset('window/index.html')).toBe('index.html');
    expect(resolveWindowEntryAsset('ui/sheet/character.html')).toBe('character.html');

    expect(
      resolveWindowLinkedAssets(
        '<html><head><link rel="stylesheet" href="./sheet.css"></head><body><script src="sheet.js"></script></body></html>',
      ),
    ).toEqual({ jsAsset: 'sheet.js', cssAsset: 'sheet.css' });

    expect(resolveWindowLinkedAssets('<html><body><div>Minimal</div></body></html>')).toEqual({
      jsAsset: 'index.js',
      cssAsset: 'style.css',
    });
  });
});

describe('createPluginBridgeSession', () => {
  it('ignores forged sources or mismatched nonces, and handles context/query/invoke/subscribe/close', async () => {
    const posted: unknown[] = [];
    const target: BridgeMessageTarget = {
      postMessage: (msg) => posted.push(msg),
    };
    const fetchContext = vi.fn(async () => sampleContext);
    const runQuery = vi.fn(async () => ({ revision: '2', data: { hp: 10 } }));
    const invokeCommand = vi.fn(async () => ({
      clientOperationId: 'op-1',
      invocationId: 'inv-99',
      status: 'queued',
    }));
    const onTrackInvocation = vi.fn();
    const onClose = vi.fn();

    const session = createPluginBridgeSession({
      nonce: 'nonce-xyz',
      roomId: 'room-1',
      pluginDigest: 'digest-abc',
      getTargetWindow: () => target,
      fetchContext,
      runQuery,
      invokeCommand,
      onTrackInvocation,
      onClose,
    });

    session.sendInit();
    expect(posted.at(-1)).toEqual({ type: 'bridge.init', nonce: 'nonce-xyz' });

    session.sendInit({ focusCharacterId: 'rc-initial' });
    expect(posted.at(-1)).toEqual({
      type: 'bridge.init',
      nonce: 'nonce-xyz',
      focusCharacterId: 'rc-initial',
    });

    session.focusCharacter('rc-2');
    expect(posted.at(-1)).toEqual({
      type: 'bridge.focusCharacter',
      nonce: 'nonce-xyz',
      roomCharacterId: 'rc-2',
    });

    // Forged source must be ignored
    await session.handleMessageEvent({
      source: {},
      data: { id: '1', nonce: 'nonce-xyz', method: 'context' },
    });
    expect(fetchContext).not.toHaveBeenCalled();

    // Wrong nonce must be ignored
    await session.handleMessageEvent({
      source: target,
      data: { id: '1', nonce: 'wrong-nonce', method: 'context' },
    });
    expect(fetchContext).not.toHaveBeenCalled();

    // Valid context
    await session.handleMessageEvent({
      source: target,
      data: { id: 'req-ctx', nonce: 'nonce-xyz', method: 'context' },
    });
    expect(posted.at(-1)).toEqual({
      id: 'req-ctx',
      nonce: 'nonce-xyz',
      result: sampleContext,
    });

    // Subscribe + notifyChanged
    await session.handleMessageEvent({
      source: target,
      data: { id: 'req-sub', nonce: 'nonce-xyz', method: 'subscribe' },
    });
    session.notifyChanged();
    expect(posted.at(-1)).toEqual({ type: 'bridge.changed', nonce: 'nonce-xyz' });

    // Query forwards expectedPluginDigest
    await session.handleMessageEvent({
      source: target,
      data: {
        id: 'req-q',
        nonce: 'nonce-xyz',
        method: 'query',
        input: { name: 'mvp.character', input: { roomCharacterId: 'rc-1' } },
      },
    });
    expect(runQuery).toHaveBeenCalledWith('room-1', {
      name: 'mvp.character',
      input: { roomCharacterId: 'rc-1' },
      expectedPluginDigest: 'digest-abc',
    });

    // Invoke forwards expectedPluginDigest and tracks invocationId
    await session.handleMessageEvent({
      source: target,
      data: {
        id: 'req-inv',
        nonce: 'nonce-xyz',
        method: 'invoke',
        input: {
          clientOperationId: 'op-1',
          targetAction: 'mvp.roll',
          structuredInput: { roomCharacterId: 'rc-1', expectedRevision: '2' },
          audience: { kind: 'room' },
        },
      },
    });
    expect(invokeCommand).toHaveBeenCalledWith({
      clientOperationId: 'op-1',
      targetAction: 'mvp.roll',
      structuredInput: { roomCharacterId: 'rc-1', expectedRevision: '2' },
      audience: { kind: 'room' },
      roomId: 'room-1',
      expectedPluginDigest: 'digest-abc',
    });
    expect(onTrackInvocation).toHaveBeenCalledWith('inv-99');

    // Close triggers host window close callback
    await session.handleMessageEvent({
      source: target,
      data: { id: 'req-close', nonce: 'nonce-xyz', method: 'close' },
    });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it('rejects context calls with binding_changed when plugin digest changes', async () => {
    const posted: unknown[] = [];
    const target: BridgeMessageTarget = { postMessage: (msg) => posted.push(msg) };

    const session = createPluginBridgeSession({
      nonce: 'n-1',
      roomId: 'room-1',
      pluginDigest: 'old-digest',
      getTargetWindow: () => target,
      fetchContext: async () => sampleContext,
      runQuery: async () => ({}),
      invokeCommand: async () => ({ clientOperationId: '1', status: 'queued' }),
    });

    await session.handleMessageEvent({
      source: target,
      data: { id: '1', nonce: 'n-1', method: 'context' },
    });
    expect(posted[0]).toEqual({
      id: '1',
      nonce: 'n-1',
      error: 'binding_changed',
    });
  });

  it('forwards ApiError body.code to sandboxed plugin window when backend returns structured error', async () => {
    const posted: unknown[] = [];
    const target: BridgeMessageTarget = { postMessage: (msg) => posted.push(msg) };

    const session = createPluginBridgeSession({
      nonce: 'n-err',
      roomId: 'room-1',
      pluginDigest: 'digest-abc',
      getTargetWindow: () => target,
      fetchContext: async () => sampleContext,
      runQuery: async () => {
        throw new ApiError('Character version mismatch', 409, {
          code: 'revision_conflict',
          message: 'Character version mismatch',
        });
      },
      invokeCommand: async () => ({ clientOperationId: '1', status: 'queued' }),
    });

    await session.handleMessageEvent({
      source: target,
      data: { id: 'q-err', nonce: 'n-err', method: 'query', input: { name: 'mvp.character' } },
    });

    expect(posted[0]).toEqual({
      id: 'q-err',
      nonce: 'n-err',
      error: 'revision_conflict',
    });
  });
});

describe('createPluginBridgeRpcHandler', () => {
  it('supports custom fallback on resolveWindowEntryAsset for doormaker JS entry', () => {
    expect(resolveWindowEntryAsset(undefined, 'index.js')).toBe('index.js');
    expect(resolveWindowEntryAsset('window/sheet.js', 'index.js')).toBe('sheet.js');
  });

  it('validates methods, fields, digests, invocation tracking, and ApiError code translation', async () => {
    const fetchContext = vi.fn(async () => sampleContext);
    const runQuery = vi.fn(async () => ({ revision: '4', data: { san: 60 } }));
    const invokeCommand = vi.fn(async () => ({
      clientOperationId: 'op-dm-1',
      invocationId: 'inv-dm-1',
      status: 'running',
    }));
    const onTrackInvocation = vi.fn();
    const onClose = vi.fn();

    const rpc = createPluginBridgeRpcHandler({
      roomId: 'room-1',
      pluginDigest: 'digest-abc',
      allowedMethods: ['context', 'query', 'invoke', 'subscribe', 'close'],
      fetchContext,
      runQuery,
      invokeCommand,
      onTrackInvocation,
      onClose,
    });

    expect(rpc.isSubscribed()).toBe(false);

    await expect(rpc.handleRpc('context')).resolves.toEqual(sampleContext);
    await expect(
      rpc.handleRpc('query', { name: 'mvp.character', input: { roomCharacterId: 'rc-1' } }),
    ).resolves.toEqual({ revision: '4', data: { san: 60 } });
    expect(runQuery).toHaveBeenCalledWith('room-1', {
      name: 'mvp.character',
      input: { roomCharacterId: 'rc-1' },
      expectedPluginDigest: 'digest-abc',
    });

    await expect(
      rpc.handleRpc('invoke', {
        clientOperationId: 'op-dm-1',
        targetAction: 'mvp.check',
        structuredInput: { skill: '侦查' },
      }),
    ).resolves.toEqual({
      clientOperationId: 'op-dm-1',
      invocationId: 'inv-dm-1',
      status: 'running',
    });
    expect(onTrackInvocation).toHaveBeenCalledWith('inv-dm-1');

    // Disallowed method & invalid payloads
    await expect(rpc.handleRpc('unknown')).rejects.toThrow('unsupported_bridge_method');
    await expect(rpc.handleRpc('query', { name: '' })).rejects.toThrow('invalid_bridge_input');
    await expect(
      rpc.handleRpc('invoke', {
        clientOperationId: 'op-bad',
        targetAction: 'mvp.check',
        expectedPluginDigest: 'forged',
      }),
    ).rejects.toThrow('invalid_bridge_input');

    // Digest change rejected with binding_changed
    fetchContext.mockResolvedValueOnce({
      ...sampleContext,
      plugin: { ...sampleContext.plugin, contentDigest: 'new-digest' },
    });
    await expect(rpc.handleRpc('context')).rejects.toThrow('binding_changed');

    // ApiError translates to structured code
    invokeCommand.mockRejectedValueOnce(
      new ApiError('Version conflict', 409, { code: 'revision_conflict', message: 'conflict' }),
    );
    await expect(
      rpc.handleRpc('invoke', { clientOperationId: 'op-2', targetAction: 'mvp.check' }),
    ).rejects.toThrow('revision_conflict');

    // Subscribe & close
    await expect(rpc.handleRpc('subscribe')).resolves.toEqual({ ok: true });
    expect(rpc.isSubscribed()).toBe(true);
    await expect(rpc.handleRpc('close')).resolves.toEqual({ ok: true });
    expect(onClose).toHaveBeenCalledOnce();

    // Disposed handler rejects further calls
    rpc.dispose();
    expect(rpc.isSubscribed()).toBe(false);
    await expect(rpc.handleRpc('context')).rejects.toThrow('bridge_error');
  });
});
