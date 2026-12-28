/**
 * Phones shared by several players. One phone can hold a whole table's names, or
 * one team's. Every name is a normal seat (its own score, avatar and turn); the
 * seat just points at the phone it's played from. These helpers are the pure
 * parts: who's on which phone, and how to deal teams around that.
 */
import type { GameCtx, Seat } from './game';
import { shuffle } from './rng';
import { themed } from './theme';

/** The phone a seat is played from: its own, unless it's a name on someone else's. */
export const phoneOf = (s: { key: string; phone?: string }): string => s.phone ?? s.key;

/** Seats grouped by phone, in seating order. */
export function byPhone(seats: Seat[]): string[][] {
  const phones = new Map<string, string[]>();
  for (const s of seats) phones.set(phoneOf(s), [...(phones.get(phoneOf(s)) ?? []), s.key]);
  return [...phones.values()];
}

/** One phone per team: two or more phones, no more than there can be teams, and nobody alone on one. */
export function phonesAreTeams(seats: Seat[], maxTeams: number): boolean {
  const phones = byPhone(seats);
  return phones.length >= 2 && phones.length <= maxTeams && phones.every((g) => g.length >= 2);
}

/**
 * Random teams as even as they can be, keeping people who share a phone on the
 * same team wherever that fits. When it's one phone per team, the phones are
 * the teams, even if one has more names on it. Otherwise, with fewer phones than
 * people (`on` says who's on which, GameCtx.phones), the phones are spread out so
 * every team has one, as long as there are enough to go round.
 */
export function dealTeams(seats: Seat[], count: number, rand: () => number, on?: Record<string, string>): string[][] {
  const phones = shuffle(byPhone(seats), rand).map((g) => shuffle(g, rand));
  if (phones.length === count && phonesAreTeams(seats, count)) return phones;
  const cap = Math.ceil(seats.length / count);
  const teams: string[][] = Array.from({ length: count }, () => []);
  const smallest = () => teams.reduce((a, b) => (b.length < a.length ? b : a));
  const loose: string[] = [];
  for (const g of phones.sort((a, b) => b.length - a.length)) {
    if (g.length > 1 && smallest().length + g.length <= cap) smallest().push(...g);
    else loose.push(...g);
  }
  const order = shuffle(loose, rand);
  // The first name on each phone, then others on one, then people without.
  const first = new Set(order.filter((k, i) => on?.[k] && order.findIndex((x) => on[x] === on[k]) === i));
  const rank = (k: string) => (first.has(k) ? 0 : on?.[k] ? 1 : 2);
  for (const k of order.sort((a, b) => rank(a) - rank(b))) smallest().push(k);
  return teams;
}

/**
 * Who to say buzzed. A phone with only its owner on it may be buzzing for a teammate who has none,
 * so then it's nobody in particular, and the host taps whoever answers.
 */
export function buzzer(team: string[], key: string, ctx: GameCtx): string | null {
  const phones = ctx.phones;
  if (!phones) return key;
  const shared = Object.keys(phones).some((k) => k !== key && phones[k] === phones[key]);
  return !shared && team.some((k) => k !== key && !phones[k]) ? null : key;
}

/** Teams with no phone between them. The host taps for them. */
export const withoutPhone = (teams: string[][], ctx: GameCtx): number[] => (ctx.phones ? teams.flatMap((team, t) => (team.some((k) => ctx.phones![k]) ? [] : [t])) : []);

/**
 * Whose phone gets passed to `up`, whose turn it is to pick something secret. With captains, it's always
 * the captain's, even when `up` has a phone too. Without one, it's the first teammate's with a
 * phone, but only if `up` hasn't got one. Null when `up` is already on that phone, or nobody on the
 * team has one: then they use the host's.
 */
export function standIn(team: string[], up: string | null, ctx: GameCtx): string | null {
  const phones = ctx.phones;
  if (!phones || !up || !team.includes(up)) return null;
  const captain = ctx.crews?.map((c) => c.captain).find((k) => k && team.includes(k));
  if (captain && phones[captain]) return phones[captain] === phones[up] ? null : captain;
  return phones[up] ? null : (team.find((k) => phones[k]) ?? null);
}

/** From this many players, games built for a handful switch to teams of about five. */
export const CROWD = 9;
/** Fewest who can rehearse that: two teams of two. */
const MIN_CROWD = 4;
export const isCrowd = (players: number, ctx: GameCtx): boolean => players >= (ctx.rehearse ? MIN_CROWD : CROWD);
export const MAX_CREWS = 3;
const CREW_NAMES = {
  normal: ['Hotshots', 'Underdogs', 'Wildcards'],
  christmas: ['Reindeer', 'Snowmen', 'Elves'],
  newyear: ['Poppers', 'Sparklers', 'Fireworks'],
};
export const crewName = (t: number): string => themed(CREW_NAMES)[t];

/** Two or three teams of about five, or one for each phone when every team has its own. */
export function dealCrews(seats: Seat[], rand: () => number, on?: Record<string, string>): string[][] {
  const count = phonesAreTeams(seats, MAX_CREWS) ? byPhone(seats).length : Math.min(MAX_CREWS, Math.max(2, Math.round(seats.length / 5)));
  return dealTeams(seats, count, rand, on);
}

/**
 * Teams of two, with one team of three when the number is odd (or when that's
 * how a phone's names divide). Partners share a phone wherever possible.
 */
export function dealPairs(seats: Seat[], rand: () => number): string[][] {
  const teams: string[][] = [];
  const loose: string[] = [];
  for (const g of shuffle(byPhone(seats), rand)) {
    const keys = shuffle(g, rand);
    if (keys.length === 1) loose.push(keys[0]);
    else teams.push(...pairUp(keys));
  }
  const last = loose.length % 2 ? loose.pop()! : null;
  if (loose.length) teams.push(...pairUp(loose));
  if (last) {
    // A leftover makes a pair with someone from a trio, or else makes a trio.
    const trio = teams.find((t) => t.length === 3);
    if (trio) teams.push([trio.pop()!, last]);
    else teams[teams.length - 1].push(last);
  }
  return teams;
}

function pairUp(keys: string[]): string[][] {
  const teams: string[][] = [];
  for (let i = 0; i + 1 < keys.length; i += 2) teams.push([keys[i], keys[i + 1]]);
  if (keys.length % 2) teams[teams.length - 1].push(keys[keys.length - 1]);
  return teams;
}
