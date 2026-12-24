/**
 * Christmas Family Feud: Team Naughty against Team Nice. Five stockings hang on the
 * mantel, each hiding a popular answer to a Christmas question. The teams take
 * turns: one player sends the guess, team mates whisper ideas to their phone.
 * A right answer scores its points on the spot. A wrong one earns a lump of
 * coal, and a team with two lumps sits out the rest of the question while the
 * other team keeps guessing.
 *
 * It runs by the clock: the first question to start after LAST_CALL_MS is the
 * last one, worth double, and the team that's behind guesses first.
 *
 * The answers and points are made up (content.json), and the TV says so.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { displayMs, inputDeadline } from '../../core/game';
import { censor } from '../../core/profanity';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { crowdMs, dealTeams, handMs, phonesAreTeams } from '../../core/share';
import { store } from '../../ui/dom';
import { type Answer, findAnswer, sameGuess } from '../majority/match';
import content from './content.json';

export interface Question {
  id: string;
  q: string;
  talk: string;
  points: number[];
  answers: Answer[];
}

export const QUESTIONS: Question[] = content.questions.map((x) => ({
  id: x.id,
  q: x.q,
  talk: x.talk,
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
export const ANSWER_MAX = 40;
const SEEN_KEY = 'partypack.stocking.seen';

type Team = 0 | 1;
/** teams → ((turn → turnEnd)* → reveal)* → over → done */
export type Phase = 'teams' | 'turn' | 'turnEnd' | 'reveal' | 'over' | 'done';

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
  stepEnds: number;
  timer: TimerInfo | null;
  /** Position in each team's rotation of whoever guesses next. */
  next: [number, number];
  shown: boolean[];
  /** Who found each answer. */
  by: Array<string | null>;
  misses: string[];
  coal: [number, number];
  /** Points each team has made on this question. */
  gained: [number, number];
  /** Whose go it is. */
  turn: Team;
  up: string | null;
  /** The guess just made. text is null when time ran out. */
  guess: { key: string; text: string | null; hit: number | null } | null;
  tips: Record<string, string>;
  /** The miss the host can still take back. */
  lastMiss: { key: string; text: string | null } | null;
  /** Told only to the player: that answer doesn't use up your go. */
  nope: { key: string; text: string; n: number } | null;
  scores: [number, number];
  winner: Team | null;
  /** For the final screen: answers found and coal earned by each player. */
  found: Record<string, number>;
  lumps: Record<string, number>;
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
  return [...shuffle(QUESTIONS.map((q) => q.id).filter((id) => !seen.includes(id)), rand), ...seen];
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

/** The host takes back the last miss: no coal, and the same player goes again. */
function takeBack(s: StockingState, ctx: GameCtx): boolean {
  const m = s.lastMiss;
  if (!m || (s.phase !== 'turn' && s.phase !== 'turnEnd')) return false;
  const t = teamOf(s, m.key)!;
  // Whoever has come up since keeps their place in the line.
  if (s.phase === 'turn') s.next[s.turn] = s.teams[s.turn].indexOf(s.up!);
  if (m.text) s.misses.splice(s.misses.lastIndexOf(m.text), 1);
  s.coal[t]--;
  s.lumps[m.key]--;
  s.lastMiss = null;
  s.next[t] = s.teams[t].indexOf(m.key);
  toTurn(s, t, ctx);
  return true;
}

const leader = (s: StockingState): Team | null => (s.scores[0] === s.scores[1] ? null : s.scores[0] > s.scores[1] ? 0 : 1);

function toTurn(s: StockingState, team: Team, ctx: GameCtx): void {
  s.phase = 'turn';
  s.step++;
  s.turn = team;
  s.up = takeNext(s, team, ctx.active);
  s.guess = null;
  s.tips = {};
  s.nope = null;
  s.timer = inputDeadline(40_000 + handMs(s.seats, s.up, 8000), ctx);
}

function toShow(s: StockingState, phase: 'turnEnd' | 'reveal' | 'over', ms: number, ctx: GameCtx): void {
  s.phase = phase;
  s.step++;
  s.timer = null;
  s.nope = null;
  s.stepEnds = ctx.now + displayMs(ms, ctx);
}

function newRound(s: StockingState, ctx: GameCtx): void {
  const n = question(s).answers.length;
  s.last = ctx.now - s.startedAt >= LAST_CALL_MS || s.round + 1 >= s.questions.length;
  s.shown = Array(n).fill(false);
  s.by = Array(n).fill(null);
  s.misses = [];
  s.coal = [0, 0];
  s.gained = [0, 0];
  s.lastMiss = null;
  markSeen(question(s).id);
  const [a, b] = s.scores;
  // The first guess is the easiest, so it alternates; the last one goes to whoever's behind.
  const first = s.last && a !== b ? (a < b ? 0 : 1) : ((s.round % 2) as Team);
  toTurn(s, first, ctx);
}

/** The player up sent a guess, or ran out of time (null). */
function guess(s: StockingState, text: string | null, ctx: GameCtx): void {
  const key = s.up!;
  const hit = text ? findAnswer(question(s).answers, text, s.shown) : null;
  s.guess = { key, text, hit };
  if (hit !== null) {
    const pts = valueOf(s, hit);
    s.shown[hit] = true;
    s.by[hit] = key;
    s.scores[s.turn] += pts;
    s.gained[s.turn] += pts;
    s.found[key] = (s.found[key] ?? 0) + 1;
  } else {
    if (text) s.misses.push(text);
    s.coal[s.turn]++;
    s.lumps[key] = (s.lumps[key] ?? 0) + 1;
  }
  s.lastMiss = hit === null ? { key, text } : null;
  toShow(s, 'turnEnd', 3500, ctx);
}

/** An answer that's already up, or already missed, doesn't cost a go. */
function wasted(s: StockingState, key: string, text: string): boolean {
  const hit = findAnswer(question(s).answers, text, s.shown);
  const why = hit !== null ? (s.shown[hit] ? 'is already in a stocking' : '') : s.misses.some((m) => sameGuess(m, text)) ? 'has already missed' : '';
  if (!why) return false;
  s.nope = { key, text: `“${text}” ${why}. Try another!`, n: (s.nope?.n ?? 0) + 1 };
  return true;
}

/** Move on from a step that only shows something. */
function advance(s: StockingState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return newRound(s, ctx);
    case 'turnEnd': {
      if (s.shown.every(Boolean) || s.coal.every((c) => c >= COAL_MAX)) return toShow(s, 'reveal', 22_000, ctx);
      const rival = other(s.turn);
      return toTurn(s, s.coal[rival] < COAL_MAX ? rival : s.turn, ctx);
    }
    case 'reveal':
      if (s.last) {
        s.winner = leader(s);
        return toShow(s, 'over', 18_000, ctx);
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
      stepEnds: ctx.now + displayMs(20_000 + crowdMs(players.length), ctx),
      timer: null,
      next: [0, 0],
      shown: [],
      by: [],
      misses: [],
      coal: [0, 0],
      gained: [0, 0],
      turn: 0,
      up: null,
      guess: null,
      tips: {},
      lastMiss: null,
      nope: null,
      scores: [0, 0],
      winner: null,
      found: {},
      lumps: {},
    };
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; text?: unknown; step?: number };
    if (s.phase !== 'turn' || who.role !== 'player' || d.step !== s.step || teamOf(s, who.key) !== s.turn) return false;
    const text = String(d.text ?? '').replace(/\s+/g, ' ').trim().slice(0, ANSWER_MAX);
    if (!text) return false;
    if (d.t === 'tip' && who.key !== s.up) {
      s.tips[who.key] = text;
      return true;
    }
    if (d.t !== 'answer' || who.key !== s.up) return false;
    if (!wasted(s, who.key, text)) guess(s, text, ctx);
    return true;
  },

  tick(s, ctx) {
    if (s.phase === 'done') return false;
    if (s.phase === 'turn') {
      if (s.timer && ctx.now >= s.timer.endsAt) return guess(s, null, ctx), true;
      // The player up has dropped out: hand over to a team mate who's here.
      if (!ctx.active.includes(s.up!) && s.teams[s.turn].some((k) => ctx.active.includes(k))) {
        s.up = takeNext(s, s.turn, ctx.active);
        delete s.tips[s.up];
        s.step++;
        s.nope = null;
        return true;
      }
      return false;
    }
    if (ctx.now < s.stepEnds) return false;
    advance(s, ctx);
    return true;
  },

  skip(s, ctx) {
    if (s.phase === 'turn') guess(s, null, ctx);
    else advance(s, ctx);
  },

  host: {
    step: 5,
    scores: (s) => TEAM_NAMES.map((name, t) => ({ id: String(t), name: `Team ${name}`, score: s.scores[t] })),
    adjust(s, id, by) {
      const t = Number(id);
      if (t !== 0 && t !== 1) return;
      s.scores[t] = Math.max(0, s.scores[t] + by);
      if (s.phase === 'over') s.winner = leader(s);
    },
    actions(s) {
      if (s.phase === 'teams') return phonesAreTeams(s.seats, 2) ? [] : [{ id: 'shuffle', label: '🔀 Shuffle teams' }];
      return s.lastMiss && (s.phase === 'turn' || s.phase === 'turnEnd') ? [{ id: 'back', label: '↩ Take back that miss' }] : [];
    },
    act(s, id, ctx) {
      if (id === 'back') return takeBack(s, ctx);
      if (id !== 'shuffle' || s.phase !== 'teams' || phonesAreTeams(s.seats, 2)) return false;
      s.teams = dealTeams(s.seats, 2, ctx.rand) as [string[], string[]];
      s.stepEnds = Math.max(s.stepEnds, ctx.now + 12_000);
      return true;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    const out: Record<string, number> = {};
    for (const t of [0, 1] as const) for (const k of s.teams[t]) out[k] = s.scores[t] * SCORE_SCALE + (s.winner === t ? WIN_BONUS : 0);
    return out;
  },

  publicState(s, ctx) {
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
      talk: all ? q!.talk : null,
      board: q ? q.answers.map((a, i) => (s.shown[i] || all ? { text: a.text, value: valueOf(s, i), by: s.by[i] } : null)) : [],
      coal: s.coal,
      gained: s.gained,
      turn: s.turn,
      up: s.phase === 'turn' ? s.up : null,
      tipped: Object.keys(s.tips).length,
      guess: s.guess && { ...s.guess, text: s.guess.text && ctx.filter ? censor(s.guess.text) : s.guess.text },
      winner: s.winner,
      found: s.phase === 'over' ? s.found : null,
      lumps: s.phase === 'over' ? s.lumps : null,
    };
  },

  privateState(s, who, ctx) {
    const team = teamOf(s, who.key);
    const mine = s.phase === 'turn' && team === s.turn;
    const up = mine && s.up === who.key;
    return {
      team,
      up,
      nope: s.nope?.key === who.key ? s.nope : null,
      tips: up ? Object.entries(s.tips).map(([key, text]) => ({ key, text: ctx.filter ? censor(text) : text })) : null,
      myTip: mine ? (s.tips[who.key] ?? null) : null,
    };
  },
};
