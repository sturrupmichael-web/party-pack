/**
 * One evening with a list of names: who's coming, and their points from every
 * game that counts, added up to a picking order. It lives in the laptop's
 * browser, apart from the room, so it survives a refresh or a new room code.
 * The names are never in the code; somebody types them in (or opens a link
 * with them after the #, which browsers don't send anywhere).
 */
import type { Draft } from './draft';
import { type Grade } from './ledger';
import { NAME_MAX, cleanName } from './room';

export interface Relative {
  /** Also their player key in the room. */
  id: string;
  name: string;
  /** Drawn once. Settles a tie nothing else does. */
  luck: number;
  /** Sitting out. */
  out?: boolean;
}

export interface NightGame extends Grade {
  id: string;
  title: string;
}

export interface Night {
  people: Relative[];
  games: NightGame[];
  /** Points added or taken off by hand. */
  fixes: Record<string, number>;
  /** The winner picks last instead of first. */
  winnerLast?: boolean;
  /** The captains and their teams (core/draft.ts). */
  draft?: Draft;
  /** When the host was last introduced on the TV. */
  introduced?: number;
  /** When the gift exchange was last explained on the TV. */
  explained?: number;
}

/** Longer than any one evening, so the next one starts with the introduction again. */
const EVENING_MS = 12 * 3600 * 1000;
/** The host hasn't been introduced yet this evening. */
export const introDue = (n: Night, now: number): boolean => !n.introduced || now - n.introduced > EVENING_MS;
/** Nor has the gift exchange been explained. */
export const rulesDue = (n: Night, now: number): boolean => !n.explained || now - n.explained > EVENING_MS;

export const newNight = (): Night => ({ people: [], games: [], fixes: {} });

/** "Ann, Bob" or one name a line. */
export function parseNames(text: string): string[] {
  const seen = new Set<string>();
  return text
    .split(/[\n,;]+/)
    .map(cleanName)
    .filter((n) => n && !seen.has(n.toLowerCase()) && seen.add(n.toLowerCase()));
}

export const findPerson = (n: Night, name: string): Relative | undefined => n.people.find((p) => p.name.toLowerCase() === cleanName(name).toLowerCase());

/** Add whoever isn't on the list yet. Everyone already there keeps their points. */
export function addPeople(n: Night, names: string[], rand: () => number): Relative[] {
  const added: Relative[] = [];
  for (const raw of names) {
    const name = cleanName(raw).slice(0, NAME_MAX);
    if (!name || findPerson(n, name)) continue;
    let i = n.people.length + 1;
    // Never reuse an id: a removed person's points must not pass to somebody new.
    while (n.people.some((p) => p.id === `fam${i}`) || n.games.some((g) => `fam${i}` in g.points) || `fam${i}` in n.fixes) i++;
    const p = { id: `fam${i}`, name, luck: rand() };
    n.people.push(p);
    added.push(p);
  }
  return added;
}

/** Keep the names, wipe the points: for after a rehearsal. */
export function clearPoints(n: Night, rand: () => number): void {
  n.games = [];
  n.fixes = {};
  delete n.introduced;
  delete n.explained;
  for (const p of n.people) p.luck = rand();
}

export interface Tally {
  person: Relative;
  /** Points per game, in the order played. `sat` means they missed it and got the middle score. */
  games: Array<{ points: number; sat: boolean }>;
  total: number;
}

export function tally(n: Night): Tally[] {
  return n.people.map((person) => {
    const games = n.games.map((g) => ({ points: g.points[person.id] ?? g.typical, sat: !(person.id in g.points) }));
    return { person, games, total: Math.max(0, games.reduce((a, g) => a + g.points, n.fixes[person.id] ?? 0)) };
  });
}

/** Best total first. A tie goes to whoever has the best single game, then to a coin toss that stays put. */
export function ranked(n: Night): Tally[] {
  const best = (t: Tally) => Math.max(0, ...t.games.filter((g) => !g.sat).map((g) => g.points));
  return tally(n).sort((a, b) => b.total - a.total || best(b) - best(a) || b.person.luck - a.person.luck);
}

export function pickingOrder(n: Night): Tally[] {
  const list = ranked(n);
  return n.winnerLast ? list.reverse() : list;
}
