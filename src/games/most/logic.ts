/**
 * Most Likely To: the TV shows a prompt ("…join a cult by accident") and
 * everyone secretly picks the person it fits best, themselves included. The
 * votes are then shown, names and all, and matching the most popular pick
 * scores. Matching a tied pick scores half. If nobody gets two votes there is
 * no majority, so nobody scores.
 *
 * Call Yourself Out: with their vote, a player can secretly bet that they'll be
 * the top pick. Nobody else hears about it until after the votes are shown,
 * when the bets get a screen of their own. Right wins big (half in a tie),
 * wrong costs points, but never takes anyone below zero.
 *
 * Nothing moves on until the host taps. The clock only picks the last round:
 * the first to start after LAST_ROUND_AFTER_MS.
 */
import type { GameCtx, GameLogic, Seat, Who } from '../../core/game';
import { onHostPhone } from '../../core/hosted';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { loadSeen, saveSeen } from '../oddone/seen';
import content from './content.json';

/** Each one finishes the sentence "Most likely to…". */
export const PROMPTS = content.prompts as string[];
export const LAST_ROUND_AFTER_MS = 20 * 60_000;
export const MATCH_POINTS = 300;
export const TIE_POINTS = 150;
export const BET_WIN = 500;
export const BET_TIE = 250;
export const BET_LOSS = 200;

/** teams → rules → (vote → reveal → bets?)* → over → done */
type Phase = 'teams' | 'rules' | 'vote' | 'reveal' | 'bets' | 'over' | 'done';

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
  /** voter → who they picked */
  votes: Record<string, string>;
  crowd: Record<string, string>;
  /** Who called themselves out, and what it won or cost them (0 until the bets are shown). */
  bets: Record<string, number>;
  /** The most-picked player, or players when tied. Empty when there's no majority. */
  picked: string[];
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

function toShow(s: MostState, phase: Phase): void {
  s.phase = phase;
  s.step++;
}

function toVote(s: MostState): void {
  const text = s.prompts[s.round];
  saveSeen([...loadSeen('most').filter((x) => x !== text), text], 'most');
  s.votes = {};
  s.crowd = {};
  s.bets = {};
  s.picked = [];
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

/** Pay the bets, and show who made them. */
function toBets(s: MostState): void {
  for (const k of Object.keys(s.bets)) {
    const right = s.picked.includes(k);
    s.bets[k] = !right ? 0 - Math.min(BET_LOSS, s.points[k]) : s.picked.length > 1 ? BET_TIE : BET_WIN;
    award(s, k, s.bets[k]);
  }
  toShow(s, 'bets');
}

function vote(s: MostState, k: string, pick: string, bet: boolean): boolean {
  if (s.phase !== 'vote' || k in s.votes || !isSeat(s, k) || !isSeat(s, pick)) return false;
  s.votes[k] = pick;
  if (bet) s.bets[k] = 0;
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
      return Object.keys(s.bets).length ? toBets(s) : next(s, ctx);
    case 'bets':
      return next(s, ctx);
    case 'over':
      s.phase = 'done';
  }
}

export const mostLogic: GameLogic<MostState> = {
  id: 'most',
  title: 'Most Likely To',
  tagline: 'Point the finger in secret, and bet on yourself if you dare.',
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
      votes: {},
      crowd: {},
      bets: {},
      picked: [],
      points: Object.fromEntries(players.map((p) => [p.key, 0])),
      last: {},
      titles: Object.fromEntries(players.map((p) => [p.key, []])),
    };
  },

  onInput(s, who: Who, data) {
    const d = (data ?? {}) as { t?: string; pick?: string; bet?: boolean; round?: number };
    if (d.round !== s.round || d.t !== 'vote') return false;
    const pick = String(d.pick ?? '');
    if (who.role === 'player' && isSeat(s, who.key)) return vote(s, who.key, pick, d.bet === true);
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
    act(s, id) {
      const [what, a, b, bet] = id.split(':');
      return what === 'vote' && vote(s, a, b, bet === 'bet');
    },
  },

  isOver: (s) => s.phase === 'done',
  results: (s) => ({ ...s.points }),

  publicState(s) {
    const revealed = s.phase === 'reveal' || s.phase === 'bets';
    return {
      phase: s.phase,
      step: s.step,
      round: s.round,
      lastRound: s.lastRound,
      seats: s.seats.map((p) => p.key),
      prompt: s.phase === 'vote' || revealed ? s.prompts[s.round] : null,
      voted: Object.keys(s.votes),
      votes: revealed ? s.votes : null,
      crowd: revealed ? Object.values(s.crowd) : null,
      picked: s.picked,
      // Not a word about bets until the votes are up, and no names until the bets are.
      anyBets: s.phase === 'reveal' && Object.keys(s.bets).length > 0,
      bets: s.phase === 'bets' ? s.bets : null,
      last: revealed ? s.last : null,
      titles: s.phase === 'over' || s.phase === 'done' ? s.titles : null,
    };
  },

  privateState(s, who) {
    if (who.role === 'host') return { handed: onHostPhone(s.seats) };
    return {
      vote: s.votes[who.key] ?? s.crowd[who.key] ?? null,
      bet: who.key in s.bets,
      audience: who.role === 'audience' || !isSeat(s, who.key),
    };
  },
};
