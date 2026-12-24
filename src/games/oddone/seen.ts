/**
 * Which question pairs this TV has used lately, kept in localStorage so a
 * second game (or tomorrow's) doesn't repeat a pair people have already seen
 * both halves of. Without storage it just remembers nothing.
 */
import { store } from '../../ui/dom';

const KEY = 'partypack.oddone.seen';

export function loadSeen(): string[] {
  try {
    const v: unknown = JSON.parse(store.get(KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveSeen(ids: string[]): void {
  store.set(KEY, JSON.stringify(ids));
}
