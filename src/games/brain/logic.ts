/**
 * Same Brain: one team at a time sends two people up. The host reads a prompt
 * from their phone, the pair think in silence, the host counts them in, and both
 * say their answer at the same moment. The host decides whether that was one
 * brain or two. Every third round asks "which of you two…?" and they point.
 *
 * Small groups play in pairs (with one team of three when the number is odd).
 * With a crowd, pairs would mean too many teams, so there are two or three big
 * ones, and each turn sends up the next two people.
 *
 * Nothing moves until the host taps. The clock only picks the last round: the
 * first to start after LAST_ROUND_AFTER_MS, for double points.
 */
import type { GameCtx, GameLogic, Seat } from '../../core/game';
import { type Undo, remember, takeBack } from '../../core/hosted';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { CREW_NAMES, dealCrews, dealPairs, isCrowd } from '../../core/share';
import { loadSeen, saveSeen } from '../oddone/seen';
import content from './content.json';

export const OPEN = content.open as string[];
export const DUO = content.duo as string[];
export const LAST_ROUND_AFTER_MS = 21 * 60_000;
/** Every third round asks "which of you two". */
const CYCLE = 3;
export const OPEN_POINTS = 300;
export const DUO_POINTS = 150;
export const WIN_BONUS = 500;

/** How in sync a team was, by percent of turns matched, best first: you get the first tier you reach. */
export const TIERS: Array<{ min: number; title: string; emoji: string }> = [
  { min: 90, title: 'Literally One Person', emoji: '🧬' },
  { min: 70, title: 'One Brain, Two Bodies', emoji: '🧠' },
  { min: 50, title: 'Suspiciously In Sync', emoji: '👯' },
  { min: 30, title: 'On Speaking Terms', emoji: '🤝' },
  { min: 10, title: 'Bad Reception', emoji: '📡' },
  { min: 0, title: 'Have You Two Met?', emoji: '👋' },
];

export function tierFor(percent: number): (typeof TIERS)[number] {
  return TIERS.find((t) => percent >= t.min) ?? TIERS[TIERS.length - 1];
}

/** teams → rules → (think → say → result, for each team)* → over → done */
type Phase = 'teams' | 'rules' | 'think' | 'say' | 'result' | 'over' | 'done';

export interface BrainState {
  seats: Seat[];
  teams: string[][];
  /** Big teams, rather than pairs. */
  crews: boolean;
  /** Prompts still to ask, freshest first. */
  open: string[];
  duo: string[];
  round: number;
  startedAt: number;
  /** This round is the last, for double points. */
  last: boolean;
  phase: Phase;
  step: number;
  timer: null;
  /** The team that's up, its two people, and what they're asked. */
  turn: number;
  up: string[];
  prompt: string;
  match: boolean;
  undo: Undo | null;
  hits: number[];
  score: number[];
}

/** Prompts in a random order, but any already asked go last, longest ago first. */
export function freshFirst(prompts: string[], seen: string[], rand: () => number): string[] {
  return shuffle(prompts, rand).sort((a, b) => seen.lastIndexOf(a) - seen.lastIndexOf(b));
}

const teamOf = (s: BrainState, k: string): number => s.teams.findIndex((t) => t.includes(k));
const isDuo = (s: BrainState): boolean => s.round % CYCLE === CYCLE - 1;
const worth = (s: BrainState): number => (isDuo(s) ? DUO_POINTS : OPEN_POINTS) * (s.last ? 2 : 1);
const best = (s: BrainState): number => Math.max(...s.score);

/** The next two from a team. In an even team the partners shift by one each time round, so nobody is stuck with the same person. */
export function pairAt(team: string[], round: number): string[] {
  const n = team.length;
  if (n <= 2) return team;
  const at = 2 * round + (n % 2 ? 0 : Math.floor((2 * round) / n));
  return [team[at % n], team[(at + 1) % n]];
}

function deal(s: BrainState, rand: () => number): void {
  s.teams = s.crews ? dealCrews(s.seats, rand) : dealPairs(s.seats, rand);
}

function toShow(s: BrainState, phase: Phase): void {
  s.phase = phase;
  s.step++;
}

function toThink(s: BrainState, turn: number, ctx: GameCtx): void {
  if (turn === 0) s.last = ctx.now - s.startedAt >= LAST_ROUND_AFTER_MS;
  s.turn = turn;
  s.undo = null;
  const here = s.teams[turn].filter((k) => ctx.active.includes(k));
  s.up = pairAt(here.length > 1 ? here : s.teams[turn], s.round);
  const list = isDuo(s) ? s.duo : s.open;
  const text = list.shift()!;
  // Back of the line, so a very long game wraps around instead of running out.
  list.push(text);
  s.prompt = text;
  saveSeen([...loadSeen('brain').filter((x) => x !== text), text], 'brain');
  toShow(s, 'think');
}

/** The host's call: one brain, or two? */
function rule(s: BrainState, match: boolean): boolean {
  if (s.phase !== 'say') return false;
  remember(s, match ? 'that match' : 'that miss');
  s.match = match;
  if (match) {
    s.hits[s.turn]++;
    s.score[s.turn] += worth(s);
  }
  toShow(s, 'result');
  return true;
}

function advance(s: BrainState, ctx: GameCtx): void {
  if (s.phase === 'teams') return toShow(s, 'rules');
  if (s.phase === 'rules') {
    s.startedAt = ctx.now;
    return toThink(s, 0, ctx);
  }
  if (s.phase === 'think') return toShow(s, 'say');
  if (s.phase === 'say') return void rule(s, false);
  if (s.phase === 'result') {
    if (s.turn + 1 < s.teams.length) return toThink(s, s.turn + 1, ctx);
    if (s.last) return toShow(s, 'over');
    s.round++;
    return toThink(s, 0, ctx);
  }
  s.phase = 'done';
}

export const brainLogic: GameLogic<BrainState> = {
  id: 'brain',
  title: 'Same Brain',
  tagline: 'Two of you, one question. Say the same thing at the same time.',
  minPlayers: 4,
  maxPlayers: MAX_PLAYERS,
  hosted: true,

  setup(players, ctx) {
    const seen = loadSeen('brain');
    const s: BrainState = {
      seats: players,
      teams: [],
      crews: isCrowd(players.length, ctx),
      open: freshFirst(OPEN, seen, ctx.rand),
      duo: freshFirst(DUO, seen, ctx.rand),
      round: 0,
      startedAt: ctx.now,
      last: false,
      phase: 'teams',
      step: 0,
      timer: null,
      turn: 0,
      up: [],
      prompt: '',
      match: false,
      undo: null,
      hits: [],
      score: [],
    };
    deal(s, ctx.rand);
    s.hits = s.teams.map(() => 0);
    s.score = s.teams.map(() => 0);
    return s;
  },

  // Answers are said out loud, so only the host's phone plays.
  onInput: () => false,
  tick: () => false,
  skip: advance,

  host: {
    step: 50,
    scores: (s) => s.teams.map((team, t) => ({ id: String(t), name: s.crews ? CREW_NAMES[t] : team.map((k) => s.seats.find((p) => p.key === k)?.name ?? '').join(' & '), score: s.score[t] })),
    adjust(s, id, by) {
      const t = Number(id);
      if (s.score[t] !== undefined) s.score[t] = Math.max(0, s.score[t] + by);
    },
    actions(s) {
      if (s.phase === 'teams') return [{ id: 'shuffle', label: '🔀 Shuffle teams' }];
      if (s.phase === 'say') return [{ id: 'right', label: '🧠 Same brain' }];
      return s.phase === 'result' ? [{ id: 'undo', label: '↩ Undo the last ruling' }] : [];
    },
    act(s, id, ctx) {
      if (id === 'right' || id === 'wrong') return rule(s, id === 'right');
      if (id === 'undo') return takeBack(s);
      if (id !== 'shuffle' || s.phase !== 'teams') return false;
      deal(s, ctx.rand);
      return true;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    const top = best(s);
    return Object.fromEntries(s.teams.flatMap((team, t) => team.map((k) => [k, s.score[t] + (top > 0 && s.score[t] === top ? WIN_BONUS : 0)])));
  },

  publicState(s) {
    const on = s.phase === 'think' || s.phase === 'say' || s.phase === 'result';
    return {
      phase: s.phase,
      step: s.step,
      timer: s.timer,
      round: s.round,
      worth: worth(s),
      last: s.last,
      crews: s.crews,
      duo: isDuo(s),
      prompt: on ? s.prompt : null,
      turn: on ? s.turn : null,
      up: on ? s.up : [],
      match: s.phase === 'result' ? s.match : null,
      teams: s.teams.map((members, t) => ({ members, hits: s.hits[t], score: s.score[t], won: best(s) > 0 && s.score[t] === best(s) })),
    };
  },

  privateState(s, who) {
    if (who.role === 'host') return { undo: s.undo?.label ?? null };
    const team = teamOf(s, who.key);
    return team < 0 ? null : { team };
  },
};
