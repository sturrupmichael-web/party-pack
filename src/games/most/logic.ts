/**
 * Most Likely To: the TV shows a prompt ("…join a cult by accident") and
 * everyone secretly picks the person it fits best, themselves included. The
 * votes are then shown, names and all. Matching the most popular pick scores;
 * whoever got picked has the floor to defend themselves, the rest of the table
 * votes with their hands, and the host taps what they decided.
 *
 * Ties: matching a tied pick scores half, and the tied players argue that it's
 * the other one. The table then picks who it really is. If nobody gets two
 * votes there is no majority, so nobody scores and the game moves on.
 *
 * Nothing moves on until the host taps. The clock only picks the last round:
 * the first to start after LAST_ROUND_AFTER_MS.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { type Undo, onHostPhone, remember, takeBack } from '../../core/hosted';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { loadSeen, saveSeen } from '../oddone/seen';
import content from './content.json';

/** Each one finishes the sentence "Most likely to…". */
export const PROMPTS = content.prompts as string[];
export const LAST_ROUND_AFTER_MS = 20 * 60_000;
export const MATCH_POINTS = 300;
export const TIE_POINTS = 150;
/** For talking your way out of it. */
export const DEFENCE_POINTS = 200;

/** teams → rules → (vote → reveal → (defend → result)?)* → over → done */
type Phase = 'teams' | 'rules' | 'vote' | 'reveal' | 'defend' | 'result' | 'over' | 'done';

export interface MostState {
  seats: Seat[];
  startedAt: number;
  /** This round is the last one. */
  lastRound: boolean;
  /** Shuffled; one per round, until time is up. */
  prompts: string[];
  round: number;
  phase: Phase;
  step: number;
  /** A countdown to look at. Nothing happens when it runs out. */
  timer: TimerInfo | null;
  /** voter → who they picked */
  votes: Record<string, string>;
  crowd: Record<string, string>;
  /** The most-picked player, or players when tied. Empty when there's no majority. */
  picked: string[];
  /** The table's verdict. One defender: bought or not. Tied: whoever it really is, or null if they're all as bad. */
  verdict: { bought: boolean } | { blamed: string | null } | null;
  /** Defenders who talked their way out of it. */
  cleared: string[];
  undo: Undo | null;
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

const isSeat = (s: MostState, k: string) => s.seats.some((p) => p.key === k);
function award(s: MostState, key: string, n: number): void {
  s.last[key] = (s.last[key] ?? 0) + n;
  s.points[key] = (s.points[key] ?? 0) + n;
}

function toShow(s: MostState, phase: Phase, timer: TimerInfo | null = null): void {
  s.phase = phase;
  s.step++;
  s.timer = timer;
}

function toVote(s: MostState): void {
  const text = s.prompts[s.round];
  saveSeen([...loadSeen('most').filter((x) => x !== text), text], 'most');
  s.votes = {};
  s.crowd = {};
  s.picked = [];
  s.verdict = null;
  s.cleared = [];
  s.undo = null;
  s.last = {};
  toShow(s, 'vote');
}

function toReveal(s: MostState): void {
  s.picked = topPicks(s.votes);
  const pts = s.picked.length > 1 ? TIE_POINTS : MATCH_POINTS;
  for (const [k, v] of Object.entries(s.votes)) if (s.picked.includes(v)) award(s, k, pts);
  for (const k of s.picked) s.titles[k].push(s.prompts[s.round]);
  toShow(s, 'reveal');
}

/** The host counted the hands. */
function judge(s: MostState, verdict: NonNullable<MostState['verdict']>): boolean {
  if (s.phase !== 'defend' || 'bought' in verdict !== (s.picked.length === 1)) return false;
  if ('blamed' in verdict && verdict.blamed !== null && !s.picked.includes(verdict.blamed)) return false;
  remember(s, 'that verdict');
  s.verdict = verdict;
  if ('bought' in verdict) s.cleared = verdict.bought ? s.picked : [];
  else s.cleared = verdict.blamed ? s.picked.filter((k) => k !== verdict.blamed) : [];
  for (const k of s.cleared) award(s, k, DEFENCE_POINTS);
  toShow(s, 'result');
  return true;
}

function vote(s: MostState, k: string, pick: string): boolean {
  if (s.phase !== 'vote' || k in s.votes || !isSeat(s, k) || !isSeat(s, pick)) return false;
  s.votes[k] = pick;
  return true;
}

function next(s: MostState, ctx: GameCtx): void {
  if (s.lastRound) return toShow(s, 'over');
  s.round++;
  s.lastRound = ctx.now - s.startedAt >= LAST_ROUND_AFTER_MS || s.round + 1 >= s.prompts.length;
  toVote(s);
}

function advance(s: MostState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return toShow(s, 'rules');
    case 'rules':
      s.startedAt = ctx.now;
      return toVote(s);
    case 'vote':
      return toReveal(s);
    case 'reveal':
      return s.picked.length ? toShow(s, 'defend', inputDeadline(60_000, ctx)) : next(s, ctx);
    case 'defend':
      return void judge(s, s.picked.length === 1 ? { bought: false } : { blamed: null });
    case 'result':
      return next(s, ctx);
    case 'over':
      s.phase = 'done';
  }
}

export const mostLogic: GameLogic<MostState> = {
  id: 'most',
  title: 'Most Likely To',
  tagline: 'Point the finger in secret, then make them defend themselves.',
  minPlayers: 3,
  maxPlayers: MAX_PLAYERS,
  hosted: true,

  setup(players, ctx) {
    const seen = loadSeen('most');
    return {
      seats: players,
      startedAt: ctx.now,
      lastRound: false,
      // Prompts this TV hasn't used come first, then the ones used longest ago.
      prompts: shuffle(PROMPTS, ctx.rand).sort((a, b) => seen.lastIndexOf(a) - seen.lastIndexOf(b)),
      round: 0,
      phase: 'teams',
      step: 0,
      timer: null,
      votes: {},
      crowd: {},
      picked: [],
      verdict: null,
      cleared: [],
      undo: null,
      points: Object.fromEntries(players.map((p) => [p.key, 0])),
      last: {},
      titles: Object.fromEntries(players.map((p) => [p.key, []])),
    };
  },

  onInput(s, who: Who, data) {
    const d = (data ?? {}) as { t?: string; pick?: string; round?: number };
    if (d.round !== s.round || d.t !== 'vote') return false;
    const pick = String(d.pick ?? '');
    if (who.role === 'player' && isSeat(s, who.key)) return vote(s, who.key, pick);
    if (s.phase !== 'vote' || who.key in s.crowd || !isSeat(s, pick)) return false;
    s.crowd[who.key] = pick;
    return true;
  },

  tick: () => false,
  skip: advance,

  host: {
    step: 50,
    scores: (s) => s.seats.map((p) => ({ id: p.key, name: p.name, score: s.points[p.key] ?? 0 })),
    adjust(s, id, by) {
      if (s.seats.some((p) => p.key === id)) s.points[id] = Math.max(0, (s.points[id] ?? 0) + by);
    },
    actions: (s) => (s.phase === 'result' ? [{ id: 'undo', label: '↩ Undo the verdict' }] : []),
    act(s, id) {
      const [what, a, b] = id.split(':');
      if (what === 'vote') return vote(s, a, b);
      if (what === 'undo') return takeBack(s);
      if (what === 'right' || what === 'wrong') return judge(s, { bought: what === 'right' });
      return what === 'blame' && judge(s, { blamed: a || null });
    },
  },

  isOver: (s) => s.phase === 'done',
  results: (s) => ({ ...s.points }),

  publicState(s) {
    const revealed = ['reveal', 'defend', 'result'].includes(s.phase);
    return {
      phase: s.phase,
      step: s.step,
      round: s.round,
      lastRound: s.lastRound,
      timer: s.timer,
      seats: s.seats.map((p) => p.key),
      prompt: s.phase === 'vote' || revealed ? s.prompts[s.round] : null,
      voted: Object.keys(s.votes),
      votes: revealed ? s.votes : null,
      crowd: revealed ? Object.values(s.crowd) : null,
      picked: s.picked,
      verdict: s.verdict,
      cleared: s.cleared,
      last: revealed ? s.last : null,
      titles: s.phase === 'over' || s.phase === 'done' ? s.titles : null,
    };
  },

  privateState(s, who) {
    if (who.role === 'host') return { handed: onHostPhone(s.seats), undo: s.undo?.label ?? null };
    return {
      vote: s.votes[who.key] ?? s.crowd[who.key] ?? null,
      audience: who.role === 'audience' || !isSeat(s, who.key),
    };
  },
};
