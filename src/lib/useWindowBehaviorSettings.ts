import { useSyncExternalStore } from 'react';
import {
  getAutoBracketOoc,
  getWindowEdgeAutoScroll,
  subscribeAutoBracketOoc,
  subscribeWindowEdgeAutoScroll,
} from './windowBehaviorSettings';

export function useWindowEdgeAutoScroll(): boolean {
  return useSyncExternalStore(subscribeWindowEdgeAutoScroll, getWindowEdgeAutoScroll, () => false);
}

export function useAutoBracketOoc(): boolean {
  return useSyncExternalStore(subscribeAutoBracketOoc, getAutoBracketOoc, () => true);
}
