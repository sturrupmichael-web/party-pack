/**
 * Who did what in a team game, person by person, so one evening can have one
 * winner. A game keeps a Ledger as it goes; grade() turns it into a score out
 * of GAME_MAX that means the same in every game.
 *
 * Half is what your team made while you were on it, half is what you made
 * yourself, each measured against the best in the room. Rounds you sat out
 * count as a typical score, so stepping away neither helps nor hurts.
 */
export const GAME_MAX = 1000;

export interface Ledger {
  /** Clues, questions or drawings finished so far. */
  rounds: number;
  /** How many of those each player was in for. */
  here: Record<string, number>;
  /** Points a player made themselves. */
  own: Record<string, number>;
  /** Points their team made while they were on it. */
  team: Record<string, number>;
  /** The team somebody was on when they were taken out, to put them back on. */
  was: Record<string, number>;
}

export const newLedger = (): Ledger => ({ rounds: 0, here: {}, own: {}, team: {}, was: {} });

export function credit(l: Ledger, key: string | null | undefined, points: number): void {
  if (key) l.own[key] = (l.own[key] ?? 0) + points;
}

export function share(l: Ledger, team: string[], points: number): void {
  for (const k of team) l.team[k] = (l.team[k] ?? 0) + points;
}

export function roundDone(l: Ledger, present: string[]): void {
  l.rounds++;
  for (const k of present) l.here[k] = (l.here[k] ?? 0) + 1;
}

export interface Grade {
  /** Out of GAME_MAX, for everyone who was in for any of it. */
  points: Record<string, number>;
  /** The middle score: what somebody who missed the whole game gets. */
  typical: number;
}

export function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return !s.length ? 0 : s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Null when the game stopped before a single round was finished. */
export function grade(l: Ledger): Grade | null {
  if (!l.rounds) return null;
  const keys = Object.keys(l.here);
  const of = (m: Record<string, number>, k: string) => Math.max(0, m[k] ?? 0);
  const topOwn = Math.max(0, ...keys.map((k) => of(l.own, k)));
  const topTeam = Math.max(0, ...keys.map((k) => of(l.team, k)));
  // No teams: it's all your own work.
  const half = Object.keys(l.team).length ? GAME_MAX / 2 : GAME_MAX;
  const made = (k: string) => (topOwn ? (half * of(l.own, k)) / topOwn : 0) + (topTeam ? (half * of(l.team, k)) / topTeam : 0);
  const typical = median(keys.filter((k) => l.here[k] * 2 >= l.rounds).map(made));
  const points = Object.fromEntries(keys.map((k) => [k, Math.round(Math.min(GAME_MAX, made(k) + (1 - l.here[k] / l.rounds) * typical))]));
  return { points, typical: Math.round(typical) };
}

/**
 * Put somebody on a team, or take them off (`to` null), without upsetting whose
 * turn it is. `next` is each team's place in its rotation. A newcomer goes to
 * the back of the queue. Returns what's wrong, or null.
 */
export function movePlayer<T>(teams: T[][], next: number[], who: T, to: number | null): string | null {
  const from = teams.findIndex((t) => t.includes(who));
  if (to !== null && !teams[to]) return 'That team isn’t in this game.';
  if (from === (to ?? -1)) return null;
  if (from >= 0) {
    if (teams[from].length === 1) return 'They’re the last one on that team. Move somebody else over first.';
    const i = teams[from].indexOf(who);
    teams[from].splice(i, 1);
    if (i < (next[from] ?? 0)) next[from]--;
    if ((next[from] ?? 0) >= teams[from].length) next[from] = 0;
  }
  if (to !== null) {
    const at = next[to] ?? 0;
    teams[to].splice(at, 0, who);
    if (next.length) next[to] = (at + 1) % teams[to].length;
  }
  return null;
}
