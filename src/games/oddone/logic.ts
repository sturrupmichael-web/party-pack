/**
 * Odd One In: everyone answers the same question on their phone, except one
 * player whose question was slightly different. Nobody is told, not even them.
 * The answers go up on the TV, then the question most people had. That's the
 * moment the odd one finds out, and has to explain their answer as if they'd
 * been asked it all along. Everyone argues, then votes.
 *
 * A right vote scores for the voter. The odd one scores for every player who
 * voted for someone else, plus a bonus if the room didn't single them out.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { displayMs, inputDeadline } from '../../core/game';
import { censor } from '../../core/profanity';
import { shuffle } from '../../core/rng';
import { busiest, passMs } from '../../core/share';
import content from './content.json';
import { loadSeen, saveSeen } from './seen';

export type Kind = 'number' | 'text' | 'who';
export interface Pair {
  kind: Kind;
  a: string;
  b: string;
  /** Shown before a number, e.g. "$". */
  pre?: string;
}
export const PAIRS = content.pairs as Pair[];
/** How many rounds of each kind of question. 9 rounds is 20 to 30 minutes with six people. */
export const MIX: Record<Kind, number> = { number: 3, text: 3, who: 3 };
export const ROUNDS = MIX.number + MIX.text + MIX.who;
/**
 * Passing a phone round takes time, so the more names share one, the fewer
 * rounds fit in the same 20 to 30 minutes.
 */
export function roundsFor(seats: Seat[]): number {
  const most = busiest(seats, seats.map((p) => p.key));
  // Seconds: 135 of talk and reveals, then about 32 a player to answer and vote.
  return Math.min(ROUNDS, Math.round((26 * 60) / (135 + 32 * most)));
}
/** That many rounds, spread over the kinds of question. */
export function mixFor(rounds: number): Record<Kind, number> {
  const kinds = Object.keys(MIX) as Kind[];
  return Object.fromEntries(kinds.map((k, i) => [k, Math.floor(rounds / 3) + (i < rounds % 3 ? 1 : 0)])) as Record<Kind, number>;
}
export const ANSWER_MAX = 40;
export const TALK_MS = 100_000;
export const POINTS = { spot: 300, fool: 100, escape: 500 };

type Phase = 'ready' | 'answer' | 'show' | 'talk' | 'vote' | 'verdict' | 'reveal' | 'done';

export interface OddState {
  seats: Seat[];
  /** The question most people get, and the odd one's. */
  plan: Array<{ kind: Kind; pre: string; main: string; odd: string }>;
  /** Who has the odd question each round. */
  odds: string[];
  round: number;
  phase: Phase;
  stepEnds: number;
  timer: TimerInfo | null;
  /** Display text, or a player key for "who" questions. */
  answers: Record<string, string>;
  /** Done talking. */
  ready: string[];
  votes: Record<string, string>;
  /** The room singled out the odd one. */
  caught: boolean;
  /** Not enough answers to play the round; nobody scores. */
  void: boolean;
  points: Record<string, number>;
  last: Record<string, number>;
}

const isSeat = (s: OddState, k: string) => s.seats.some((p) => p.key === k);
const odd = (s: OddState) => s.odds[s.round];
const activeSeats = (s: OddState, ctx: GameCtx) => ctx.active.filter((k) => isSeat(s, k));
const everyone = (s: OddState, ctx: GameCtx, done: (k: string) => boolean) => {
  const on = activeSeats(s, ctx);
  return on.length > 0 && on.every(done);
};

/** Fresh pairs first; once a kind runs low, the longest-unseen come back round. */
export function pickPairs(seen: string[], rand: () => number, mix = MIX): Pair[] {
  const out: Pair[] = [];
  for (const kind of Object.keys(mix) as Kind[]) {
    const pool = shuffle(PAIRS.filter((p) => p.kind === kind), rand);
    pool.sort((x, y) => seen.lastIndexOf(x.a) - seen.lastIndexOf(y.a));
    out.push(...pool.slice(0, mix[kind]));
  }
  return shuffle(out, rand);
}

/** Tidy an answer from a phone, or null if it isn't one. */
export function cleanAnswer(s: OddState, raw: unknown, filter: boolean): string | null {
  const q = s.plan[s.round];
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (q.kind === 'who') return isSeat(s, text) ? text : null;
  if (q.kind === 'number') {
    if (!/^\d{1,9}$/.test(text)) return null;
    return q.pre + Number(text).toLocaleString('en-US');
  }
  const cut = text.slice(0, ANSWER_MAX).trim();
  return cut ? (filter ? censor(cut) : cut) : null;
}

/** Votes against each player. */
export function tally(votes: Record<string, string>): Record<string, number> {
  const n: Record<string, number> = {};
  for (const t of Object.values(votes)) n[t] = (n[t] ?? 0) + 1;
  return n;
}

function startRound(s: OddState, ctx: GameCtx): void {
  s.phase = 'ready';
  s.stepEnds = ctx.now + displayMs(s.round === 0 ? 14_000 : 3500, ctx);
  s.timer = null;
  s.answers = {};
  s.ready = [];
  s.votes = {};
  s.caught = false;
  s.void = false;
  s.last = {};
}

function toAnswer(s: OddState, ctx: GameCtx): void {
  // Someone whose phone is away can't be the odd one: the round would be wasted.
  const on = activeSeats(s, ctx);
  if (on.length && !on.includes(odd(s))) s.odds[s.round] = on[Math.floor(ctx.rand() * on.length)];
  s.phase = 'answer';
  s.timer = inputDeadline(75_000 + passMs(s.seats, on, 30_000), ctx);
}

function toShow(s: OddState, ctx: GameCtx): void {
  if (!s.answers[odd(s)] || Object.keys(s.answers).length < 3) {
    s.void = true;
    s.phase = 'reveal';
    s.timer = null;
    s.stepEnds = ctx.now + displayMs(8000, ctx);
    return;
  }
  s.phase = 'show';
  s.timer = null;
  s.stepEnds = ctx.now + displayMs(9000, ctx);
}

function toTalk(s: OddState, ctx: GameCtx): void {
  s.phase = 'talk';
  s.timer = inputDeadline(TALK_MS, ctx);
}

function toVote(s: OddState, ctx: GameCtx): void {
  s.phase = 'vote';
  s.timer = inputDeadline(40_000 + passMs(s.seats, activeSeats(s, ctx), 12_000), ctx);
}

function toVerdict(s: OddState, ctx: GameCtx): void {
  s.phase = 'verdict';
  s.timer = null;
  s.stepEnds = ctx.now + displayMs(6000, ctx);
  const o = odd(s);
  const n = tally(s.votes);
  // They have to be out in front on their own: a tie lets them off.
  s.caught = (n[o] ?? 0) > 0 && Object.entries(n).every(([k, v]) => k === o || v < n[o]);
  let fooled = 0;
  for (const [k, t] of Object.entries(s.votes)) {
    if (k === o) continue;
    if (t === o) s.last[k] = POINTS.spot;
    else fooled++;
  }
  // If nobody else voted there was nobody to escape from.
  const others = Object.keys(s.votes).some((k) => k !== o);
  const got = fooled * POINTS.fool + (others && !s.caught ? POINTS.escape : 0);
  if (got) s.last[o] = got;
  for (const [k, v] of Object.entries(s.last)) s.points[k] = (s.points[k] ?? 0) + v;
}

function toReveal(s: OddState, ctx: GameCtx): void {
  s.phase = 'reveal';
  s.stepEnds = ctx.now + displayMs(20_000, ctx);
}

function next(s: OddState, ctx: GameCtx): void {
  if (s.round + 1 >= s.plan.length) s.phase = 'done';
  else {
    s.round++;
    startRound(s, ctx);
  }
}

/** End the current step. */
function advance(s: OddState, ctx: GameCtx): void {
  const step: Partial<Record<Phase, (s: OddState, ctx: GameCtx) => void>> = {
    ready: toAnswer,
    answer: toShow,
    show: toTalk,
    talk: toVote,
    vote: toVerdict,
    verdict: toReveal,
    reveal: next,
  };
  step[s.phase]?.(s, ctx);
}

/** Everyone who's here has done what this step asks. */
function allDone(s: OddState, ctx: GameCtx): boolean {
  if (s.phase === 'answer') return everyone(s, ctx, (k) => k in s.answers);
  if (s.phase === 'talk') return everyone(s, ctx, (k) => s.ready.includes(k));
  if (s.phase === 'vote') return everyone(s, ctx, (k) => k in s.votes);
  return false;
}

export const oddoneLogic: GameLogic<OddState> = {
  id: 'oddone',
  title: 'Odd One In',
  tagline: 'One of you answered a different question. It might be you.',
  minPlayers: 3,
  maxPlayers: 8,

  setup(players, ctx) {
    const seen = loadSeen();
    const rounds = roundsFor(players);
    const pairs = pickPairs(seen, ctx.rand, mixFor(rounds));
    const used = pairs.map((p) => p.a);
    saveSeen([...seen.filter((x) => !used.includes(x)), ...used]);
    // Everyone is in the bag more often than needed, so nobody can work out whose turn it must be.
    const keys = players.map((p) => p.key);
    const copies = Math.max(2, Math.ceil(rounds / keys.length) + 1);
    const s: OddState = {
      seats: players,
      plan: pairs.map((p) => {
        const [main, other] = ctx.rand() < 0.5 ? [p.a, p.b] : [p.b, p.a];
        return { kind: p.kind, pre: p.pre ?? '', main, odd: other };
      }),
      odds: shuffle(Array.from({ length: copies }, () => keys).flat(), ctx.rand).slice(0, rounds),
      round: 0,
      phase: 'ready',
      stepEnds: 0,
      timer: null,
      answers: {},
      ready: [],
      votes: {},
      caught: false,
      void: false,
      points: Object.fromEntries(keys.map((k) => [k, 0])),
      last: {},
    };
    startRound(s, ctx);
    return s;
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; text?: unknown; target?: string; round?: number };
    const me = who.key;
    if (d.round !== s.round || who.role !== 'player' || !isSeat(s, me)) return false;
    if (d.t === 'answer' && s.phase === 'answer' && !(me in s.answers)) {
      const a = cleanAnswer(s, d.text, ctx.filter);
      if (a == null) return false;
      s.answers[me] = a;
    } else if (d.t === 'ready' && s.phase === 'talk' && !s.ready.includes(me)) {
      s.ready.push(me);
    } else if (d.t === 'vote' && s.phase === 'vote' && !(me in s.votes) && d.target && d.target !== me && isSeat(s, d.target)) {
      s.votes[me] = d.target;
    } else return false;
    if (allDone(s, ctx)) advance(s, ctx);
    return true;
  },

  tick(s, ctx) {
    if (s.phase === 'done') return false;
    const playersAct = s.phase === 'answer' || s.phase === 'talk' || s.phase === 'vote';
    const over = playersAct ? (!!s.timer && ctx.now >= s.timer.endsAt) || allDone(s, ctx) : ctx.now >= s.stepEnds;
    if (over) advance(s, ctx);
    return over;
  },

  skip: advance,

  isOver: (s) => s.phase === 'done',
  results: (s) => ({ ...s.points }),

  // Nothing here may give away who's odd before the reveal.
  publicState(s) {
    const q = s.plan[s.round];
    const board = ['show', 'talk', 'vote', 'verdict', 'reveal'].includes(s.phase);
    const revealed = s.phase === 'reveal';
    return {
      phase: s.phase,
      round: s.round,
      rounds: s.plan.length,
      timer: s.timer,
      seats: s.seats.map((p) => p.key),
      kind: q.kind,
      pre: q.pre,
      sent: Object.keys(s.answers),
      answers: board ? s.answers : null,
      question: board && s.phase !== 'show' ? q.main : null,
      ready: s.ready,
      voted: Object.keys(s.votes),
      votes: s.phase === 'verdict' || revealed ? s.votes : null,
      odd: revealed ? odd(s) : null,
      oddQuestion: revealed ? q.odd : null,
      caught: revealed ? s.caught : null,
      void: revealed && s.void,
      last: revealed ? s.last : null,
    };
  },

  privateState(s, who) {
    if (who.role !== 'player' || !isSeat(s, who.key)) return { audience: true };
    const q = s.plan[s.round];
    return {
      // Held back until it's time to answer, in case the odd one changes hands at the start.
      question: s.phase === 'ready' ? null : who.key === odd(s) ? q.odd : q.main,
      answer: s.answers[who.key] ?? null,
      ready: s.ready.includes(who.key),
      vote: s.votes[who.key] ?? null,
    };
  },
};
