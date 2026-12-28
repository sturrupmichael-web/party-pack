/**
 * Captains picking teams, one person at a time, in a snake: 1-2-3, 3-2-1, and
 * so on. It belongs to the evening (core/night.ts), so the teams last from game
 * to game and through a refresh. Like the family list, captains and team names
 * are typed in or come from a link, never from the code.
 *
 * Games only see the finished teams (GameCtx.crews). Without a finished draft
 * they deal teams the way they always have.
 */
import type { Player } from './room';

export interface Crew {
  name: string;
  /** Player keys. */
  keys: string[];
  captain?: string;
}

export interface Draft {
  crews: Array<Crew & { captain: string }>;
  /** Everyone picked, in order. Its length says whose turn it is. */
  log: string[];
  /** Everyone has a team, so the games use them. Stays on when a latecomer is added to the list. */
  done: boolean;
}

export const MIN_CAPTAINS = 2;
export const MAX_CAPTAINS = 3;
export const TEAM_NAME_MAX = 24;
/** The same colour for a team all evening, whatever the game. */
export const DRAFT_COLORS = ['#ff6b6b', '#5fd98f', '#74b9ff'];

export const cleanTeam = (s: string): string =>
  s
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, TEAM_NAME_MAX);

/** "Ann:The Ants,Bob:The Bees" from a link. */
export function parseCaptains(text: string): Array<{ captain: string; name: string }> {
  return text
    .split(',')
    .map((part) => {
      const [captain, ...name] = part.split(':');
      return { captain: captain.trim(), name: cleanTeam(name.join(':')) };
    })
    .filter((c) => c.captain)
    .slice(0, MAX_CAPTAINS);
}

/** New captains start a new draft. The same ones only change the team names. */
export function setCaptains(before: Draft | undefined, list: Array<{ captain: string; name: string }>): Draft {
  const same = before?.crews.length === list.length && list.every((c) => before.crews.some((x) => x.captain === c.captain));
  if (before && same) {
    for (const crew of before.crews) crew.name = list.find((c) => c.captain === crew.captain)!.name;
    return before;
  }
  return { crews: list.map((c) => ({ ...c, keys: [c.captain] })), log: [], done: false };
}

/** The team that makes pick number `n`, counting from 0. */
export function snake(n: number, teams: number): number {
  const at = n % teams;
  return Math.floor(n / teams) % 2 ? teams - 1 - at : at;
}

export const upNow = (d: Draft): number => snake(d.log.length, d.crews.length);
export const crewOf = (d: Draft, key: string): number => d.crews.findIndex((c) => c.keys.includes(key));

/** Everyone on the list without a team, people sitting out too. */
export const pool = (d: Draft, players: Player[]): Player[] => players.filter((p) => p.listed && !p.vip && crewOf(d, p.key) < 0);

/** Call after anything that changes who's on the list. */
export function settle(d: Draft, players: Player[]): void {
  if (!pool(d, players).length) d.done = true;
}

/** `n` is the pick it was meant for, so a double tap can't use up the next one. */
export function pick(d: Draft, key: string, n: number, players: Player[]): boolean {
  if (n !== d.log.length || !pool(d, players).some((p) => p.key === key)) return false;
  d.crews[upNow(d)].keys.push(key);
  d.log.push(key);
  settle(d, players);
  return true;
}

export function undoPick(d: Draft): boolean {
  while (d.log.length) {
    const key = d.log.pop()!;
    const crew = d.crews[crewOf(d, key)];
    // Somebody since taken off the list has no team to leave.
    if (!crew) continue;
    crew.keys = crew.keys.filter((k) => k !== key);
    d.done = false;
    return true;
  }
  return false;
}

export function restart(d: Draft): void {
  for (const c of d.crews) c.keys = [c.captain];
  d.log = [];
  d.done = false;
}

/** Off the list for good. */
export function forget(d: Draft, key: string): void {
  for (const c of d.crews) c.keys = c.keys.filter((k) => k !== key);
}

export function move(d: Draft, key: string, to: number): void {
  if (!d.crews[to] || crewOf(d, key) === to) return;
  forget(d, key);
  d.crews[to].keys.push(key);
}

/** People moved around during a game stay where they were put. Whoever is out keeps their team. */
export const follow = (d: Draft, teams: string[][]): void => teams.forEach((keys, t) => keys.forEach((k) => move(d, k, t)));

/** The drafted teams with whoever is playing, and newcomers on the smallest. Null to deal teams as usual. */
export function draftedTeams(players: Array<{ key: string }>, crews: Crew[] | undefined): { teams: string[][]; names: string[] } | null {
  if (!crews) return null;
  const teams = crews.map((c) => c.keys.filter((k) => players.some((p) => p.key === k)));
  if (teams.some((t) => !t.length)) return null;
  for (const p of players) if (!teams.some((t) => t.includes(p.key))) teams.reduce((a, b) => (b.length < a.length ? b : a)).push(p.key);
  return { teams, names: crews.map((c) => c.name) };
}
