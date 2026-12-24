/**
 * Which questions this TV has used lately in a game (Odd One In, Same Brain), kept
 * in localStorage so a second game (or tomorrow's) doesn't repeat them. Without storage it just remembers nothing.
 */
import { store } from '../../ui/dom';

const keyFor = (game: string) => `partypack.${game}.seen`;

export function loadSeen(game = 'oddone'): string[] {
  try {
    const v: unknown = JSON.parse(store.get(keyFor(game)) ?? '[]');
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function saveSeen(ids: string[], game = 'oddone'): void {
  store.set(keyFor(game), JSON.stringify(ids));
}
