/**
 * Most Likely To: the TV shows a prompt ("…join a cult by accident") and
 * everyone secretly picks the person it fits best, themselves included. The
 * votes are then shown, names and all. Matching the most popular pick scores;
 * whoever got picked has the floor to defend themselves, and the rest of the
 * table decides whether they buy it.
 *
 * Ties: matching a tied pick scores half, and the tied players argue that it's
 * the other one. The table then picks who it really is. If nobody gets two
 * votes there is no majority, so nobody scores and the game moves on.
 *
 * Rounds vary a lot in length (some people talk), so the game runs by the
 * clock: the first round to start after LAST_ROUND_AFTER_MS is the last one.
 * That lands a game between 20 and 30 minutes.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { displayMs, inputDeadline } from '../../core/game';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { loadSeen, saveSeen } from '../oddone/seen';
import { passMs } from '../../core/share';
import content from './content.json';

/** Each one finishes the sentence "Most likely to…". */
export const PROMPTS = content.prompts as string[];
export const LAST_ROUND_AFTER_MS = 20 * 60_000;
export const MATCH_POINTS = 300;
export const TIE_POINTS = 150;
/** For talking your way out of it. */
export const DEFENCE_POINTS = 200;

type Phase = 'intro' | 'vote' | 'reveal' | 'defend' | 'verdict' | 'result' | 'final' | 'done';

export interface MostState {
  seats: Seat[];
  startedAt: number;
  /** This round is the last one. */
  lastRound: boolean;
  /** Shuffled; one per round, until time is up. */
  prompts: string[];
  round: number;
  phase: Phase;
  stepEnds: number;
  timer: TimerInfo | null;
  /** voter → who they picked */
  votes: Record<string, string>;
  crowd: Record<string, string>;
  /** The most-picked player, or players when tied. Empty when there's no majority. */
  picked: string[];
  /** Defenders who have finished talking. */
  rested: string[];
  /** One defender: 'yes' (we buy it) or 'no'. Tied: the key of who it really is. */
  jury: Record<string, string>;
  /** Defenders who talked their way out of it. */
  cleared: string[];
  points: Record<string, number>;
  last: Record<string, number>;
  /** Prompts each player was picked for, for the final screen. */
  titles: Record<string, string[]>;
}

/** Who got the most votes. Needs at least two votes to count as a majority. */
export function topPicks(votes: Record<string, string>): string[] {
  const n: Record<string, number> = {};
  for (const k of Object.values(votes)) n[k] = (n[k] ?? 0) + 1;
  const best = Math.max(0, ...Object.values(n));
  return best < 2 ? [] : Object.keys(n).filter((k) => n[k] === best);
}

/** Which defenders the jury let off. A split jury on one defender goes their way. */
export function clearedBy(picked: string[], jury: Record<string, string>): string[] {
  const votes = Object.values(jury);
  if (!votes.length) return [];
  const count = (v: string) => votes.filter((x) => x === v).length;
  if (picked.length === 1) return count('yes') >= count('no') ? picked : [];
  const worst = Math.max(...picked.map(count));
  return picked.filter((k) => count(k) < worst);
}

const isSeat = (s: MostState, k: string) => s.seats.some((p) => p.key === k);
const voters = (s: MostState, active: string[]) => active.filter((k) => isSeat(s, k));
const jurors = (s: MostState, active: string[]) => voters(s, active).filter((k) => !s.picked.includes(k));
const allIn = (keys: string[], done: Record<string, unknown>) => keys.length > 0 && keys.every((k) => k in done);

function award(s: MostState, key: string, n: number): void {
  s.last[key] = (s.last[key] ?? 0) + n;
  s.points[key] = (s.points[key] ?? 0) + n;
}

function show(s: MostState, phase: Phase, ms: number, ctx: GameCtx): void {
  s.phase = phase;
  s.timer = null;
  s.stepEnds = ctx.now + displayMs(ms, ctx);
}

function toVote(s: MostState, ctx: GameCtx): void {
  const text = s.prompts[s.round];
  saveSeen([...loadSeen('most').filter((x) => x !== text), text], 'most');
  s.phase = 'vote';
  s.timer = inputDeadline(35_000 + passMs(s.seats, voters(s, ctx.active), 14_000), ctx);
  s.votes = {};
  s.crowd = {};
  s.picked = [];
  s.rested = [];
  s.jury = {};
  s.cleared = [];
  s.last = {};
}

function toReveal(s: MostState, ctx: GameCtx): void {
  s.picked = topPicks(s.votes);
  const pts = s.picked.length > 1 ? TIE_POINTS : MATCH_POINTS;
  for (const [k, v] of Object.entries(s.votes)) if (s.picked.includes(v)) award(s, k, pts);
  for (const k of s.picked) s.titles[k].push(s.prompts[s.round]);
  show(s, 'reveal', 8000, ctx);
}

function toDefend(s: MostState, ctx: GameCtx): void {
  s.phase = 'defend';
  s.timer = inputDeadline(60_000, ctx);
}

function toVerdict(s: MostState, ctx: GameCtx): void {
  s.phase = 'verdict';
  s.timer = inputDeadline(20_000 + passMs(s.seats, jurors(s, ctx.active), 5000), ctx);
}

function toResult(s: MostState, ctx: GameCtx): void {
  s.cleared = clearedBy(s.picked, s.jury);
  for (const k of s.cleared) award(s, k, DEFENCE_POINTS);
  show(s, 'result', 7000, ctx);
}

function next(s: MostState, ctx: GameCtx): void {
  if (s.lastRound) return show(s, 'final', 25_000, ctx);
  s.round++;
  s.lastRound = ctx.now - s.startedAt >= LAST_ROUND_AFTER_MS || s.round + 1 >= s.prompts.length;
  toVote(s, ctx);
}

/** End the current step and go to the one after it. */
function advance(s: MostState, ctx: GameCtx): void {
  if (s.phase === 'intro') toVote(s, ctx);
  else if (s.phase === 'vote') toReveal(s, ctx);
  else if (s.phase === 'reveal') s.picked.length ? toDefend(s, ctx) : next(s, ctx);
  else if (s.phase === 'defend') toVerdict(s, ctx);
  else if (s.phase === 'verdict') toResult(s, ctx);
  else if (s.phase === 'result') next(s, ctx);
  else if (s.phase === 'final') s.phase = 'done';
}

/** Everyone this step is waiting for has answered. */
function stepDone(s: MostState, ctx: GameCtx): boolean {
  if (s.phase === 'vote') return allIn(voters(s, ctx.active), s.votes);
  if (s.phase === 'verdict') return allIn(jurors(s, ctx.active), s.jury);
  if (s.phase === 'defend') {
    const talking = s.picked.filter((k) => ctx.active.includes(k));
    return talking.length > 0 && talking.every((k) => s.rested.includes(k));
  }
  return false;
}

export const mostLogic: GameLogic<MostState> = {
  id: 'most',
  title: 'Most Likely To',
  tagline: 'Point the finger in secret, then make them defend themselves.',
  minPlayers: 3,
  maxPlayers: MAX_PLAYERS,

  setup(players, ctx) {
    const seen = loadSeen('most');
    const s: MostState = {
      seats: players,
      startedAt: ctx.now,
      lastRound: false,
      // Prompts this TV hasn't used come first, then the ones used longest ago.
      prompts: shuffle(PROMPTS, ctx.rand).sort((a, b) => seen.lastIndexOf(a) - seen.lastIndexOf(b)),
      round: 0,
      phase: 'intro',
      stepEnds: 0,
      timer: null,
      votes: {},
      crowd: {},
      picked: [],
      rested: [],
      jury: {},
      cleared: [],
      points: Object.fromEntries(players.map((p) => [p.key, 0])),
      last: {},
      titles: Object.fromEntries(players.map((p) => [p.key, []])),
    };
    show(s, 'intro', 14_000, ctx);
    return s;
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; pick?: string; round?: number };
    if (d.round !== s.round) return false;
    const seated = who.role === 'player' && isSeat(s, who.key);
    const pick = String(d.pick ?? '');
    if (d.t === 'vote' && s.phase === 'vote' && isSeat(s, pick)) {
      const box = seated ? s.votes : s.crowd;
      if (who.key in box) return false;
      box[who.key] = pick;
    } else if (d.t === 'rest' && s.phase === 'defend' && s.picked.includes(who.key)) {
      if (s.rested.includes(who.key)) return false;
      s.rested.push(who.key);
    } else if (d.t === 'jury' && s.phase === 'verdict' && seated && !s.picked.includes(who.key)) {
      const valid = s.picked.length > 1 ? s.picked : ['yes', 'no'];
      if (who.key in s.jury || !valid.includes(pick)) return false;
      s.jury[who.key] = pick;
    } else return false;
    if (stepDone(s, ctx)) advance(s, ctx);
    return true;
  },

  tick(s, ctx) {
    if (s.phase === 'done') return false;
    const waiting = s.phase === 'vote' || s.phase === 'defend' || s.phase === 'verdict';
    const due = waiting ? (s.timer !== null && ctx.now >= s.timer.endsAt) || stepDone(s, ctx) : ctx.now >= s.stepEnds;
    if (due) advance(s, ctx);
    return due;
  },

  skip: advance,

  host: {
    step: 50,
    scores: (s) => s.seats.map((p) => ({ id: p.key, name: p.name, score: s.points[p.key] ?? 0 })),
    adjust(s, id, by) {
      if (s.seats.some((p) => p.key === id)) s.points[id] = Math.max(0, (s.points[id] ?? 0) + by);
    },
  },

  isOver: (s) => s.phase === 'done',
  results: (s) => ({ ...s.points }),

  publicState(s) {
    const revealed = s.phase !== 'intro' && s.phase !== 'vote';
    const judged = s.phase === 'result';
    return {
      phase: s.phase,
      round: s.round,
      lastRound: s.lastRound,
      timer: s.timer,
      seats: s.seats.map((p) => p.key),
      prompt: s.phase === 'intro' ? null : s.prompts[s.round],
      voted: Object.keys(s.votes),
      votes: revealed ? s.votes : null,
      crowd: revealed ? Object.values(s.crowd) : null,
      picked: s.picked,
      rested: s.rested,
      judged: Object.keys(s.jury),
      jury: judged ? s.jury : null,
      cleared: judged ? s.cleared : null,
      last: revealed ? s.last : null,
      titles: s.phase === 'final' || s.phase === 'done' ? s.titles : null,
    };
  },

  privateState(s, who) {
    return {
      vote: s.votes[who.key] ?? s.crowd[who.key] ?? null,
      jury: s.jury[who.key] ?? null,
      audience: who.role === 'audience' || !isSeat(s, who.key),
    };
  },
};
