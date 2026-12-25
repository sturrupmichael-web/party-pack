/**
 * Odd One In: everyone reads the same question on their phone, except one player
 * whose question was slightly different. Nobody is told, not even them. They
 * think of an answer, then say them out loud, and only then does the question
 * most people had go up on the TV. That's the moment the odd one finds out, and
 * has to explain their answer as if they'd been asked it all along. Everyone
 * argues, then votes with a tap.
 *
 * A right vote scores for the voter. The odd one scores for every player who
 * voted for someone else, plus a bonus if the room didn't single them out.
 *
 * With a crowd, fifteen answers would be too many to argue over. So teams take
 * turns on the spot: one team answers, one of them oddly, and everybody else votes.
 *
 * The host moves every step on, and sees who the odd one is. They play as many
 * laps (everyone, or every team, once) as land closest to TARGET_MS.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { onHostPhone } from '../../core/hosted';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { dealCrews, isCrowd } from '../../core/share';
import content from './content.json';
import { loadSeen, saveSeen } from './seen';

export type Kind = 'number' | 'text' | 'who';
export interface Pair {
  kind: Kind;
  a: string;
  b: string;
}
export const PAIRS = content.pairs as Pair[];
/** Rounds to have ready. The clock normally ends the game well before these run out. */
export const MAX_ROUNDS = 12;
export const TARGET_MS = 23 * 60_000;
/** That many rounds, spread over the kinds of question. */
export function mixFor(rounds: number): Record<Kind, number> {
  const kinds: Kind[] = ['number', 'text', 'who'];
  return Object.fromEntries(kinds.map((k, i) => [k, Math.floor(rounds / 3) + (i < rounds % 3 ? 1 : 0)])) as Record<Kind, number>;
}
export const TALK_MS = 100_000;
/** Shorter when fifteen people also have to pass phones round, to stay within 30 minutes. */
export const CROWD_TALK_MS = 75_000;
export const POINTS = { spot: 300, fool: 100, escape: 500 };
/** With a crowd there are more people to fool, and the rest of the team on the spot has a stake too. */
export const CROWD_POINTS = { ...POINTS, fool: 50, mates: 150 };

/** teams → rules → (answer → say → talk → vote → verdict → reveal)* → over → done. With teams, 'ready' names the next one before 'answer'. */
type Phase = 'teams' | 'rules' | 'ready' | 'answer' | 'say' | 'talk' | 'vote' | 'verdict' | 'reveal' | 'over' | 'done';

export interface OddState {
  seats: Seat[];
  /** With a crowd, the teams that take turns on the spot. Null when everyone answers every time. */
  teams: string[][] | null;
  /** The question most people get, and the odd one's. */
  plan: Array<{ id: string; kind: Kind; main: string; odd: string }>;
  /** Who has the odd question each round. */
  odds: string[];
  round: number;
  startedAt: number;
  /** This was the last round. Decided at its reveal. */
  last: boolean;
  phase: Phase;
  step: number;
  /** A countdown to look at. Nothing happens when it runs out. */
  timer: TimerInfo | null;
  /** Read their question and thought of an answer. */
  ready: string[];
  votes: Record<string, string>;
  /** The room singled out the odd one. */
  caught: boolean;
  points: Record<string, number>;
  gained: Record<string, number>;
}

const isSeat = (s: OddState, k: string) => s.seats.some((p) => p.key === k);
const odd = (s: OddState) => s.odds[s.round];
/** Whoever answers this round. */
export const panel = (s: OddState): string[] => (s.teams ? s.teams[s.round % s.teams.length] : s.seats.map((p) => p.key));
/** Whoever votes this round. */
const voters = (s: OddState): string[] => s.seats.map((p) => p.key).filter((k) => !s.teams || !panel(s).includes(k));

/** Fresh pairs first; once a kind runs low, the longest-unseen come back round. */
export function pickPairs(seen: string[], rand: () => number, mix = mixFor(MAX_ROUNDS)): Pair[] {
  const out: Pair[] = [];
  for (const kind of Object.keys(mix) as Kind[]) {
    const pool = shuffle(PAIRS.filter((p) => p.kind === kind), rand);
    pool.sort((x, y) => seen.lastIndexOf(x.a) - seen.lastIndexOf(y.a));
    out.push(...pool.slice(0, mix[kind]));
  }
  return shuffle(out, rand);
}

/** Votes against each player. */
export function tally(votes: Record<string, string>): Record<string, number> {
  const n: Record<string, number> = {};
  for (const t of Object.values(votes)) n[t] = (n[t] ?? 0) + 1;
  return n;
}

function toShow(s: OddState, phase: Phase, timer: TimerInfo | null = null): void {
  s.phase = phase;
  s.step++;
  s.timer = timer;
}

/** Deal the teams, and who's odd each round. */
function deal(s: OddState, rand: () => number): void {
  if (s.teams) s.teams = shuffle(dealCrews(s.seats, rand), rand);
  // Everyone is in the bag more often than needed, so nobody can work out whose turn it must be.
  const keys = s.seats.map((p) => p.key);
  const bags = s.teams?.map((t) => shuffle(Array.from({ length: Math.ceil(MAX_ROUNDS / 2) }, () => t).flat(), rand));
  const all = shuffle(Array.from({ length: Math.ceil(MAX_ROUNDS / keys.length) + 1 }, () => keys).flat(), rand);
  s.odds = s.plan.map((_, i) => (bags ? bags[i % bags.length][Math.floor(i / bags.length)] : all[i]));
}

function startRound(s: OddState, ctx: GameCtx): void {
  const { id } = s.plan[s.round];
  saveSeen([...loadSeen().filter((x) => x !== id), id]);
  s.ready = [];
  s.votes = {};
  s.caught = false;
  s.gained = {};
  if (s.teams) toShow(s, 'ready');
  else toAnswer(s, ctx);
}

function toAnswer(s: OddState, ctx: GameCtx): void {
  // Someone whose phone is away can't be the odd one: the round would be wasted.
  const on = panel(s).filter((k) => ctx.active.includes(k));
  if (on.length && !on.includes(odd(s))) s.odds[s.round] = on[Math.floor(ctx.rand() * on.length)];
  toShow(s, 'answer');
}

function toVerdict(s: OddState): void {
  const o = odd(s);
  const n = tally(s.votes);
  // They have to be out in front on their own: a tie lets them off.
  s.caught = (n[o] ?? 0) > 0 && Object.entries(n).every(([k, v]) => k === o || v < n[o]);
  let fooled = 0;
  for (const [k, t] of Object.entries(s.votes)) {
    if (k === o) continue;
    if (t === o) s.gained[k] = POINTS.spot;
    else fooled++;
  }
  // If nobody else voted there was nobody to escape from.
  const others = Object.keys(s.votes).some((k) => k !== o);
  const got = fooled * (s.teams ? CROWD_POINTS : POINTS).fool + (others && !s.caught ? POINTS.escape : 0);
  if (got) s.gained[o] = got;
  if (s.teams && s.caught) for (const k of panel(s)) if (k !== o) s.gained[k] = CROWD_POINTS.mates;
  for (const [k, v] of Object.entries(s.gained)) s.points[k] = (s.points[k] ?? 0) + v;
  toShow(s, 'verdict');
}

/** Stop here? Only after a whole lap, so every team is on the spot equally often. */
function isLast(s: OddState, now: number): boolean {
  const lap = s.teams?.length ?? 1;
  const done = s.round + 1;
  if (done + lap > s.plan.length) return done % lap === 0;
  const spent = now - s.startedAt;
  return done % lap === 0 && spent + ((spent / done) * lap) / 2 >= TARGET_MS;
}

function advance(s: OddState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return toShow(s, 'rules');
    case 'rules':
      s.startedAt = ctx.now;
      return startRound(s, ctx);
    case 'ready':
      return toAnswer(s, ctx);
    case 'answer':
      return toShow(s, 'say');
    case 'say':
      return toShow(s, 'talk', inputDeadline(s.teams ? CROWD_TALK_MS : TALK_MS, ctx));
    case 'talk':
      return toShow(s, 'vote');
    case 'vote':
      return toVerdict(s);
    case 'verdict':
      s.last = isLast(s, ctx.now);
      return toShow(s, 'reveal');
    case 'reveal':
      if (s.last) return toShow(s, 'over');
      s.round++;
      return startRound(s, ctx);
    case 'over':
      s.phase = 'done';
  }
}

function markReady(s: OddState, k: string): boolean {
  if (s.phase !== 'answer' || !panel(s).includes(k) || s.ready.includes(k)) return false;
  s.ready.push(k);
  return true;
}

function vote(s: OddState, k: string, target: string): boolean {
  if (s.phase !== 'vote' || k in s.votes || target === k || !voters(s).includes(k) || !panel(s).includes(target)) return false;
  s.votes[k] = target;
  return true;
}

export const oddoneLogic: GameLogic<OddState> = {
  id: 'oddone',
  title: 'Odd One In',
  tagline: 'One of you had a different question. It might be you.',
  minPlayers: 3,
  maxPlayers: MAX_PLAYERS,
  hosted: true,

  setup(players, ctx) {
    const s: OddState = {
      seats: players,
      teams: isCrowd(players.length, ctx) ? [] : null,
      plan: pickPairs(loadSeen(), ctx.rand).map((p) => {
        const [main, other] = ctx.rand() < 0.5 ? [p.a, p.b] : [p.b, p.a];
        return { id: p.a, kind: p.kind, main, odd: other };
      }),
      odds: [],
      round: 0,
      startedAt: ctx.now,
      last: false,
      phase: 'teams',
      step: 0,
      timer: null,
      ready: [],
      votes: {},
      caught: false,
      points: Object.fromEntries(players.map((p) => [p.key, 0])),
      gained: {},
    };
    deal(s, ctx.rand);
    return s;
  },

  onInput(s, who: Who, data) {
    const d = (data ?? {}) as { t?: string; target?: string; round?: number };
    if (d.round !== s.round || who.role !== 'player') return false;
    if (d.t === 'ready') return markReady(s, who.key);
    return d.t === 'vote' && vote(s, who.key, String(d.target));
  },

  tick: () => false,
  skip: advance,

  host: {
    step: 50,
    scores: (s) => s.seats.map((p) => ({ id: p.key, name: p.name, score: s.points[p.key] ?? 0 })),
    adjust(s, id, by) {
      if (isSeat(s, id)) s.points[id] = Math.max(0, (s.points[id] ?? 0) + by);
    },
    actions: (s) => (s.phase === 'teams' && s.teams ? [{ id: 'shuffle', label: '🔀 Shuffle teams' }] : []),
    act(s, id, ctx) {
      // From names on the host's own phone.
      const [what, key, target] = id.split(':');
      if (what === 'ready') return markReady(s, key);
      if (what === 'vote') return vote(s, key, target);
      if (what !== 'shuffle' || s.phase !== 'teams' || !s.teams) return false;
      deal(s, ctx.rand);
      return true;
    },
  },

  isOver: (s) => s.phase === 'done',
  results: (s) => ({ ...s.points }),

  // Nothing here may give away who's odd before the reveal.
  publicState(s) {
    const q = s.plan[s.round];
    const revealed = s.phase === 'reveal';
    return {
      phase: s.phase,
      step: s.step,
      round: s.round,
      timer: s.timer,
      last: s.last,
      seats: s.seats.map((p) => p.key),
      teams: s.teams,
      /** Which team is on the spot, when teams take turns. */
      team: s.teams ? s.round % s.teams.length : null,
      panel: panel(s),
      voters: voters(s),
      kind: q.kind,
      question: ['talk', 'vote', 'verdict', 'reveal'].includes(s.phase) ? q.main : null,
      ready: s.ready,
      voted: Object.keys(s.votes),
      votes: s.phase === 'verdict' || revealed ? s.votes : null,
      odd: revealed ? odd(s) : null,
      oddQuestion: revealed ? q.odd : null,
      caught: revealed ? s.caught : null,
      gained: revealed ? s.gained : null,
      points: s.phase === 'over' ? s.points : null,
    };
  },

  privateState(s, who) {
    const q = s.plan[s.round];
    // Held back until it's time to answer, in case the odd one changes hands at the start.
    const playing = ['answer', 'say', 'talk', 'vote', 'verdict', 'reveal'].includes(s.phase);
    const asked = (k: string) => (playing && panel(s).includes(k) ? (k === odd(s) ? q.odd : q.main) : null);
    if (who.role === 'host') {
      return {
        odd: playing ? odd(s) : null,
        main: playing ? q.main : null,
        oddQuestion: playing ? q.odd : null,
        handed: onHostPhone(s.seats).map((key) => ({ key, question: asked(key) })),
      };
    }
    if (who.role !== 'player' || !isSeat(s, who.key)) return { audience: true };
    return { question: asked(who.key), vote: s.votes[who.key] ?? null };
  },
};
