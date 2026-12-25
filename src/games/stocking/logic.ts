/**
 * Christmas Family Feud: Team Naughty against Team Nice, with a host who has the
 * answers on their phone. Five stockings hang on the mantel, each hiding a
 * popular answer to a Christmas question. The teams take turns: one player says
 * a guess out loud, team mates whisper ideas, and the host taps the answer it
 * matches or a miss. A right answer scores its points on the spot. A wrong one
 * earns a lump of coal, and a team with two lumps sits out the rest of the
 * question while the other team keeps guessing.
 *
 * Nothing moves on until the host taps. The clock only decides which question is
 * the last: the first to start after LAST_CALL_MS. It's worth double, and the
 * team that's behind guesses first.
 *
 * Every question was really asked on Family Feud, and scores the show's own
 * points for its top five answers (content.json).
 */
import type { GameCtx, GameLogic, Seat, TimerInfo } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { type Undo, remember, takeBack } from '../../core/hosted';
import { type Ledger, credit, movePlayer, newLedger, roundDone, share as shareOut } from '../../core/ledger';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { dealTeams, phonesAreTeams } from '../../core/share';
import { store } from '../../ui/dom';
import type { Answer } from '../majority/logic';
import content from './content.json';

export interface Question {
  id: string;
  q: string;
  talk: string;
  /** The season of the TV show that asked it. */
  aired: number;
  points: number[];
  answers: Answer[];
}

export const QUESTIONS: Question[] = (content.questions as Array<{ id: string; aired: number; q: string; talk: string; p: number[]; a: string[][] }>).map((x) => ({
  id: x.id,
  q: x.q,
  talk: x.talk,
  aired: x.aired,
  points: x.p,
  answers: x.a.map(([text, ...also]) => ({ text, also })),
}));

export const TEAM_NAMES = ['Naughty', 'Nice'] as const;
/** Lumps of coal that put a team out of the question. */
export const COAL_MAX = 2;
/** With this, a game lasts 20 to 30 minutes however fast the table plays. */
export const LAST_CALL_MS = 21 * 60_000;
/** The board shows small numbers; the pack's scoreboard counts in hundreds. */
export const SCORE_SCALE = 5;
export const WIN_BONUS = 500;
const SEEN_KEY = 'partypack.stocking.seen';

type Team = 0 | 1;
/** teams → rules → ((turn → turnEnd)* → reveal)* → over → done */
export type Phase = 'teams' | 'rules' | 'turn' | 'turnEnd' | 'reveal' | 'over' | 'done';

export interface StockingState {
  seats: Seat[];
  teams: [string[], string[]];
  /** Every question, in the order they'll be asked. */
  questions: string[];
  round: number;
  startedAt: number;
  last: boolean;
  phase: Phase;
  /** Goes up at every new step, so a late message can't land on the next one. */
  step: number;
  /** A countdown to look at. Nothing happens when it runs out. */
  timer: TimerInfo | null;
  /** Position in each team's rotation of whoever guesses next. */
  next: [number, number];
  shown: boolean[];
  /** Who found each answer. */
  by: Array<string | null>;
  coal: [number, number];
  /** Points each team has made on this question. */
  gained: [number, number];
  /** Whose go it is. */
  turn: Team;
  up: string | null;
  /** The guess just made: the answer it matched, or null for a miss. */
  guess: { key: string; hit: number | null } | null;
  undo: Undo | null;
  scores: [number, number];
  winner: Team | null;
  /** For the final screen: answers found and coal earned by each player. */
  found: Record<string, number>;
  lumps: Record<string, number>;
  ledger: Ledger;
}

const other = (t: Team): Team => (1 - t) as Team;
export const question = (s: StockingState): Question => QUESTIONS.find((q) => q.id === s.questions[s.round])!;
const teamOf = (s: StockingState, k: string): Team | null => (s.teams[0].includes(k) ? 0 : s.teams[1].includes(k) ? 1 : null);
const valueOf = (s: StockingState, i: number) => question(s).points[i] * (s.last ? 2 : 1);

function loadSeen(): string[] {
  try {
    const v: unknown = JSON.parse(store.get(SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => QUESTIONS.some((q) => q.id === x)) : [];
  } catch {
    return [];
  }
}

/** Questions this TV hasn't asked come first, then the ones it asked longest ago. */
function orderQuestions(rand: () => number): string[] {
  const seen = loadSeen();
  const fresh = QUESTIONS.map((q) => q.id).filter((id) => !seen.includes(id));
  return [...shuffle(fresh, rand), ...seen];
}

function markSeen(id: string): void {
  store.set(SEEN_KEY, JSON.stringify([...loadSeen().filter((x) => x !== id), id]));
}

/** Next player in a team's rotation, passing over phones that have dropped out. */
function takeNext(s: StockingState, t: Team, active: string[]): string {
  const team = s.teams[t];
  const start = s.next[t];
  const here = team.findIndex((_, i) => active.includes(team[(start + i) % team.length]));
  const at = (start + Math.max(0, here)) % team.length;
  s.next[t] = (at + 1) % team.length;
  return team[at];
}

const leader = (s: StockingState): Team | null => (s.scores[0] === s.scores[1] ? null : s.scores[0] > s.scores[1] ? 0 : 1);

function toTurn(s: StockingState, team: Team, ctx: GameCtx): void {
  s.phase = 'turn';
  s.step++;
  s.turn = team;
  s.up = takeNext(s, team, ctx.active);
  s.guess = null;
  s.timer = inputDeadline(30_000, ctx);
}

function toShow(s: StockingState, phase: 'rules' | 'turnEnd' | 'reveal' | 'over'): void {
  s.phase = phase;
  s.step++;
  s.timer = null;
}

function newRound(s: StockingState, ctx: GameCtx): void {
  const n = question(s).answers.length;
  s.last = ctx.now - s.startedAt >= LAST_CALL_MS || s.round + 1 >= s.questions.length;
  s.shown = Array(n).fill(false);
  s.by = Array(n).fill(null);
  s.coal = [0, 0];
  s.gained = [0, 0];
  s.undo = null;
  markSeen(question(s).id);
  const [a, b] = s.scores;
  // The first guess is the easiest, so it alternates; the last one goes to whoever's behind.
  const first = s.last && a !== b ? (a < b ? 0 : 1) : ((s.round % 2) as Team);
  toTurn(s, first, ctx);
}

/** The host heard a guess: the answer it matches, or null for a miss. */
function rule(s: StockingState, hit: number | null, ctx: GameCtx): boolean {
  if (s.phase !== 'turn' || (hit !== null && s.shown[hit] !== false)) return false;
  const key = s.up!;
  remember(s, hit === null ? 'that miss' : `“${question(s).answers[hit].text}”`);
  s.guess = { key, hit };
  if (hit !== null) {
    const pts = valueOf(s, hit);
    s.shown[hit] = true;
    s.by[hit] = key;
    s.scores[s.turn] += pts;
    s.gained[s.turn] += pts;
    credit(s.ledger, key, pts);
    shareOut(s.ledger, s.teams[s.turn], pts);
    s.found[key] = (s.found[key] ?? 0) + 1;
  } else {
    s.coal[s.turn]++;
    s.lumps[key] = (s.lumps[key] ?? 0) + 1;
  }
  toShow(s, 'turnEnd');
  return true;
}

/** The host taps Next (or presses it on the laptop). */
function advance(s: StockingState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return toShow(s, 'rules');
    case 'rules':
      s.startedAt = ctx.now;
      return newRound(s, ctx);
    case 'turn':
      return void rule(s, null, ctx);
    case 'turnEnd': {
      if (s.shown.every(Boolean) || s.coal.every((c) => c >= COAL_MAX)) return toShow(s, 'reveal');
      const rival = other(s.turn);
      return toTurn(s, s.coal[rival] < COAL_MAX ? rival : s.turn, ctx);
    }
    case 'reveal':
      roundDone(s.ledger, s.teams.flat());
      if (s.last) {
        s.winner = leader(s);
        return toShow(s, 'over');
      }
      s.round++;
      return newRound(s, ctx);
    case 'over':
      s.phase = 'done';
  }
}

export const stockingLogic: GameLogic<StockingState> = {
  id: 'stocking',
  title: 'Christmas Family Feud',
  tagline: 'Naughty vs Nice. Guess the top Christmas answers.',
  minPlayers: 2,
  maxPlayers: MAX_PLAYERS,
  hosted: true,

  setup(players, ctx) {
    const teams = dealTeams(players, 2, ctx.rand) as [string[], string[]];
    return {
      seats: players,
      teams,
      questions: orderQuestions(ctx.rand),
      round: 0,
      startedAt: ctx.now,
      last: false,
      phase: 'teams',
      step: 0,
      timer: null,
      next: [0, 0],
      shown: [],
      by: [],
      coal: [0, 0],
      gained: [0, 0],
      turn: 0,
      up: null,
      guess: null,
      undo: null,
      scores: [0, 0],
      winner: null,
      found: {},
      lumps: {},
      ledger: newLedger(),
    };
  },

  // Guesses are said out loud, so only the host's phone plays.
  onInput: () => false,
  tick: () => false,

  skip: advance,

  host: {
    step: 5,
    scores: (s) => TEAM_NAMES.map((name, t) => ({ id: String(t), name: `Team ${name}`, score: s.scores[t] })),
    adjust(s, id, by) {
      const t = Number(id);
      if (t !== 0 && t !== 1) return;
      const before = s.scores[t];
      s.scores[t] = Math.max(0, before + by);
      shareOut(s.ledger, s.teams[t], s.scores[t] - before);
      if (s.phase === 'over') s.winner = leader(s);
    },
    actions(s) {
      if (s.phase === 'teams') return phonesAreTeams(s.seats, 2) ? [] : [{ id: 'shuffle', label: '🔀 Shuffle teams' }];
      return s.undo ? [{ id: 'undo', label: '↩ Undo the last ruling' }] : [];
    },
    act(s, id, ctx) {
      const [what, a] = id.split(':');
      if (what === 'hit') return rule(s, Number(a), ctx);
      if (what === 'miss') return rule(s, null, ctx);
      if (what === 'undo') return takeBack(s);
      if (what !== 'shuffle' || s.phase !== 'teams' || phonesAreTeams(s.seats, 2)) return false;
      s.teams = dealTeams(s.seats, 2, ctx.rand) as [string[], string[]];
      return true;
    },
  },

  night: {
    teams: (s) => s.teams.map((keys, t) => ({ name: `Team ${TEAM_NAMES[t]}`, keys })),
    ledger: (s) => s.ledger,
    place(s, seat, team, ctx) {
      if (s.phase === 'over' || s.phase === 'done') return 'This game is over.';
      const from = teamOf(s, seat.key);
      const wrong = movePlayer(s.teams, s.next, seat.key, team);
      if (wrong || from === team) return wrong;
      if (team === null) s.ledger.was[seat.key] = from!;
      s.seats = [...s.seats.filter((p) => p.key !== seat.key), ...(team === null ? [] : [seat])];
      // Undoing would bring the old teams back.
      s.undo = null;
      if (s.phase === 'turn' && s.up === seat.key) s.up = takeNext(s, s.turn, ctx.active);
      return null;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    const out: Record<string, number> = {};
    for (const t of [0, 1] as const) for (const k of s.teams[t]) out[k] = s.scores[t] * SCORE_SCALE + (s.winner === t ? WIN_BONUS : 0);
    return out;
  },

  publicState(s) {
    const inRound = s.phase === 'turn' || s.phase === 'turnEnd' || s.phase === 'reveal';
    const q = inRound ? question(s) : null;
    const all = s.phase === 'reveal';
    return {
      phase: s.phase,
      step: s.step,
      timer: s.timer,
      round: s.round,
      last: s.last,
      teams: s.teams,
      scores: s.scores,
      question: q?.q ?? null,
      aired: q?.aired ?? null,
      talk: all ? q!.talk : null,
      board: q ? q.answers.map((a, i) => (s.shown[i] || all ? { text: a.text, value: valueOf(s, i), by: s.by[i] } : null)) : [],
      coal: s.coal,
      gained: s.gained,
      turn: s.turn,
      up: s.phase === 'turn' ? s.up : null,
      guess: s.guess,
      winner: s.winner,
      found: s.phase === 'over' ? s.found : null,
      lumps: s.phase === 'over' ? s.lumps : null,
    };
  },

  privateState(s, who) {
    if (who.role !== 'host') return { team: teamOf(s, who.key), up: s.phase === 'turn' && s.up === who.key };
    const inRound = s.phase === 'turn' || s.phase === 'turnEnd' || s.phase === 'reveal';
    return {
      answers: inRound ? question(s).answers.map((a, i) => ({ text: a.text, also: a.also, value: valueOf(s, i), shown: s.shown[i] })) : [],
      judging: s.phase === 'turn',
      fixed: phonesAreTeams(s.seats, 2),
      undo: s.undo?.label ?? null,
    };
  },
};
