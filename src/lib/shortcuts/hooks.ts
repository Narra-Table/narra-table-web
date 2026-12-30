import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  getActiveCommandsInPriorityOrder,
  getShortcutOverrides,
  getShortcutRegistrySnapshot,
  installGlobalShortcutListener,
  registerShortcutLayer,
  subscribeActiveCommands,
  subscribeShortcutRegistry,
  subscribeShortcuts,
} from './engine';
import type {
  ActiveShortcutCommandEntry,
  ShortcutCommandHandler,
  ShortcutLayerRegistration,
  ShortcutOverrides,
  ShortcutRegistrySnapshot,
} from './types';

export function useGlobalShortcutListener(): void {
  useEffect(() => installGlobalShortcutListener(), []);
}

/**
 * Registers a Responder Chain shortcut layer for the lifetime of the component.
 * Handler functions are kept fresh via ref without tearing down/re-registering
 * the layer on every render, preserving deterministic reverse-stack priority.
 */
export function useShortcutLayer(options: ShortcutLayerRegistration): void {
  const { scopeId, tier, instanceId, enabled = true, handlers } = options;
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const keysSignature = Object.keys(handlers).sort().join('\0');

  useEffect(() => {
    const keys = keysSignature ? keysSignature.split('\0') : [];
    const stableHandlers: Record<string, ShortcutCommandHandler> = {};
    for (const key of keys) {
      stableHandlers[key] = () => handlersRef.current[key]?.();
    }
    return registerShortcutLayer({
      scopeId,
      tier,
      instanceId,
      enabled,
      handlers: stableHandlers,
    });
  }, [scopeId, tier, instanceId, enabled, keysSignature]);
}

export function useShortcutOverrides(): ShortcutOverrides {
  return useSyncExternalStore(subscribeShortcuts, getShortcutOverrides, getShortcutOverrides);
}

export function useShortcutRegistry(): ShortcutRegistrySnapshot {
  return useSyncExternalStore(
    subscribeShortcutRegistry,
    getShortcutRegistrySnapshot,
    getShortcutRegistrySnapshot,
  );
}

export function useActiveShortcutCommands(): readonly ActiveShortcutCommandEntry[] {
  return useSyncExternalStore(
    subscribeActiveCommands,
    getActiveCommandsInPriorityOrder,
    getActiveCommandsInPriorityOrder,
  );
}
