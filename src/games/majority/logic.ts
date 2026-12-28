/**
 * Family Feud: two teams, one question, six hidden answers ranked from most
 * to least popular, and a host who has the answers on their phone. One player
 * from each team races to buzz and say an answer out loud, and the team with the
 * better one plays the board, taking turns. Three misses and the other team
 * huddles for one steal of the whole pot.
 *
 * The host taps what was said, or a miss, and taps again to move on. Countdowns
 * are only for show.
 *
 * The rankings are the pack's own opinion (content.json), not survey data, and
 * the TV says so. Every round ends on a talking point.
 */
import { themed } from '../../core/theme';
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { type Undo, remember, takeBack } from '../../core/hosted';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { dealTeams, phonesAreTeams, withoutPhone } from '../../core/share';
import { store } from '../../ui/dom';
import content from './content.json';

export interface Answer {
  text: string;
  /** Other wordings that count: the host sees them too. */
  also: string[];
}

export interface Question {
  id: string;
  q: string;
  talk: string;
  answers: Answer[];
}

export const QUESTIONS: Question[] = content.questions.map((x) => ({
  id: x.id,
  q: x.q,
  talk: x.talk,
  answers: x.a.map(([text, ...also]) => ({ text, also })),
}));

export const TEAM_NAMES = ['Butter', 'Jam'] as const;
/** Eight rounds is 20 to 30 minutes with a host reading everything out. */
export const ROUNDS = 8;
/** The closing rounds are worth double, so a team that's behind can catch up. */
export const DOUBLE_ROUNDS = 3;
export const STRIKES = 3;
/** Points for each answer, most popular first. */
export const VALUES = [200, 160, 120, 90, 70, 50];
export const WIN_BONUS = 500;
/** Races where nobody hits the board before a coin flip decides who plays. */
const MAX_RACES = 2;
const SEEN_KEY = 'partypack.majority.seen';

type Team = 0 | 1;
/**
 * teams → rules → (race → face → [face] → raceEnd → (turn → turnEnd)* → [steal → stealEnd] → reveal)* → over → done
 */
export type Phase = 'teams' | 'rules' | 'race' | 'face' | 'raceEnd' | 'turn' | 'turnEnd' | 'steal' | 'stealEnd' | 'reveal' | 'over' | 'done';

interface Try {
  key: string;
  /** Which answer it was, or null for a miss. */
  hit: number | null;
}

export interface MajorityState {
  seats: Seat[];
  teams: [string[], string[]];
  questions: string[];
  round: number;
  phase: Phase;
  /** Goes up at every new step, so a late message can't land on the next one. */
  step: number;
  /** A countdown to look at. Nothing happens when it runs out. */
  timer: TimerInfo | null;
  /** Position in each team's rotation of whoever plays next. */
  next: [number, number];
  shown: boolean[];
  /** Who revealed each answer. */
  by: Array<string | null>;
  strikes: number;
  bank: number;
  /** Team playing the board. */
  control: Team | null;
  /** Whoever must answer right now (both racers until one buzzes). */
  up: string[];
  racers: string[];
  races: number;
  tries: Try[];
  coinFlip: boolean;
  undo: Undo | null;
  winner: Team | null;
  scores: [number, number];
  history: Array<{ id: string; team: Team | null; pot: number; stolen: boolean }>;
}

const other = (t: Team): Team => (1 - t) as Team;
export const question = (s: MajorityState): Question => QUESTIONS.find((q) => q.id === s.questions[s.round])!;
const teamOf = (s: MajorityState, k: string): Team | null => (s.teams[0].includes(k) ? 0 : s.teams[1].includes(k) ? 1 : null);
const multiplier = (s: MajorityState) => (s.round >= s.questions.length - DOUBLE_ROUNDS ? 2 : 1);
const valueOf = (s: MajorityState, i: number) => VALUES[i] * multiplier(s);

/** Questions this TV hasn't asked lately come first: known answers spoil the game. */
function pickQuestions(rand: () => number): string[] {
  let seen: string[] = [];
  try {
    const v = JSON.parse(store.get(SEEN_KEY) ?? '[]');
    if (Array.isArray(v)) seen = v.filter((x) => QUESTIONS.some((q) => q.id === x));
  } catch {
    /* start afresh */
  }
  const fresh = shuffle(QUESTIONS.map((q) => q.id).filter((id) => !seen.includes(id)), rand);
  // Oldest first once everything has been asked.
  return [...fresh, ...seen].slice(0, ROUNDS);
}

function markSeen(id: string): void {
  try {
    const seen = JSON.parse(store.get(SEEN_KEY) ?? '[]') as string[];
    store.set(SEEN_KEY, JSON.stringify([...seen.filter((x) => x !== id), id]));
  } catch {
    store.set(SEEN_KEY, JSON.stringify([id]));
  }
}

/** Next player in a team's rotation, passing over phones that have dropped out. */
function takeNext(s: MajorityState, t: Team, active: string[]): string {
  const team = s.teams[t];
  for (let i = 0; i < team.length; i++) {
    const k = team[(s.next[t] + i) % team.length];
    if (active.includes(k)) {
      s.next[t] = (s.next[t] + i + 1) % team.length;
      return k;
    }
  }
  const k = team[s.next[t] % team.length];
  s.next[t] = (s.next[t] + 1) % team.length;
  return k;
}

function enter(s: MajorityState, phase: Phase, ctx: GameCtx, countdown = 0): void {
  s.phase = phase;
  s.step++;
  s.timer = countdown ? inputDeadline(countdown, ctx) : null;
}

function toRace(s: MajorityState, ctx: GameCtx): void {
  s.racers = [takeNext(s, 0, ctx.active), takeNext(s, 1, ctx.active)];
  s.up = [...s.racers];
  s.tries = [];
  s.races++;
  enter(s, 'race', ctx);
}

function buzz(s: MajorityState, key: string, ctx: GameCtx): boolean {
  if (s.phase !== 'race' || !s.racers.includes(key)) return false;
  s.up = [key];
  enter(s, 'face', ctx, 10_000);
  return true;
}

function newRound(s: MajorityState, ctx: GameCtx): void {
  const n = question(s).answers.length;
  s.shown = Array(n).fill(false);
  s.by = Array(n).fill(null);
  s.strikes = 0;
  s.bank = 0;
  s.control = null;
  s.races = 0;
  s.coinFlip = false;
  s.undo = null;
  markSeen(question(s).id);
  toRace(s, ctx);
}

function toTurn(s: MajorityState, ctx: GameCtx): void {
  s.up = [takeNext(s, s.control!, ctx.active)];
  s.tries = [];
  enter(s, 'turn', ctx, 20_000);
}

function toSteal(s: MajorityState, ctx: GameCtx): void {
  s.up = [takeNext(s, other(s.control!), ctx.active)];
  s.tries = [];
  enter(s, 'steal', ctx, 30_000);
}

function endRound(s: MajorityState, team: Team, stolen: boolean, ctx: GameCtx): void {
  s.scores[team] += s.bank;
  s.history.push({ id: question(s).id, team, pot: s.bank, stolen });
  s.up = [];
  enter(s, 'reveal', ctx);
}

const leader = (s: MajorityState): Team | null => (s.scores[0] === s.scores[1] ? null : s.scores[0] > s.scores[1] ? 0 : 1);

function toOver(s: MajorityState, ctx: GameCtx): void {
  s.winner = leader(s);
  enter(s, 'over', ctx);
}

function show(s: MajorityState, i: number, key: string): void {
  if (s.shown[i]) return;
  s.shown[i] = true;
  s.by[i] = key;
  s.bank += valueOf(s, i);
}

function endRace(s: MajorityState, ctx: GameCtx): void {
  const hits = s.tries.filter((t) => t.hit !== null);
  const best = hits.reduce<Try | null>((a, b) => (!a || b.hit! < a.hit! ? b : a), null);
  if (best) s.control = teamOf(s, best.key);
  else if (s.races >= MAX_RACES) {
    s.control = ctx.rand() < 0.5 ? 0 : 1;
    s.coinFlip = true;
  }
  enter(s, 'raceEnd', ctx);
}

/** The host heard an answer: the one on the board it matches, or null for a miss. */
function rule(s: MajorityState, hit: number | null, ctx: GameCtx): boolean {
  if (!answering(s) || (hit !== null && s.shown[hit] !== false)) return false;
  const key = s.up[0];
  remember(s, hit === null ? 'that miss' : `“${question(s).answers[hit].text}”`);
  if (hit !== null) show(s, hit, key);
  if (s.phase === 'face') {
    s.tries.push({ key, hit });
    // Nothing beats the top answer. Otherwise the other racer gets a go at a better one.
    if (hit === 0 || s.tries.length === s.racers.length) endRace(s, ctx);
    else {
      s.up = s.racers.filter((k) => k !== key);
      enter(s, 'face', ctx, 10_000);
    }
    return true;
  }
  s.tries = [{ key, hit }];
  if (s.phase === 'steal') enter(s, 'stealEnd', ctx);
  else {
    if (hit === null) s.strikes++;
    enter(s, 'turnEnd', ctx);
  }
  return true;
}

/** The host taps Next (or presses it on the laptop). */
function advance(s: MajorityState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return enter(s, 'rules', ctx);
    case 'rules':
      return newRound(s, ctx);
    case 'race':
      // Neither of them knows.
      s.tries = s.racers.map((key) => ({ key, hit: null }));
      return endRace(s, ctx);
    case 'face':
    case 'turn':
    case 'steal':
      return void rule(s, null, ctx);
    case 'raceEnd':
      return s.control === null ? toRace(s, ctx) : toTurn(s, ctx);
    case 'turnEnd':
      if (s.shown.every(Boolean)) return endRound(s, s.control!, false, ctx);
      return s.strikes >= STRIKES ? toSteal(s, ctx) : toTurn(s, ctx);
    case 'stealEnd': {
      const stolen = s.tries[0].hit !== null;
      return endRound(s, stolen ? other(s.control!) : s.control!, stolen, ctx);
    }
    case 'reveal':
      if (s.round + 1 >= s.questions.length) return toOver(s, ctx);
      s.round++;
      return newRound(s, ctx);
    case 'over':
      s.phase = 'done';
  }
}

const answering = (s: MajorityState) => s.phase === 'face' || s.phase === 'turn' || s.phase === 'steal';

export const majorityLogic: GameLogic<MajorityState> = {
  id: 'majority',
  /** The themed Feud takes the plain name in Normal. */
  get title() {
    return themed({ normal: 'Two-Team Feud', christmas: 'Family Feud', newyear: 'Family Feud' });
  },
  tagline: 'Two teams. Guess the most popular answers.',
  minPlayers: 4,
  maxPlayers: MAX_PLAYERS,
  hosted: true,

  setup(players, ctx) {
    const teams = dealTeams(players, 2, ctx.rand, ctx.phones) as [string[], string[]];
    return {
      seats: players,
      teams,
      questions: pickQuestions(ctx.rand),
      round: 0,
      phase: 'teams',
      step: 0,
      timer: null,
      next: [0, 0],
      shown: [],
      by: [],
      strikes: 0,
      bank: 0,
      control: null,
      up: [],
      racers: [],
      races: 0,
      tries: [],
      coinFlip: false,
      undo: null,
      winner: null,
      scores: [0, 0],
      history: [],
    };
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; step?: number };
    const team = teamOf(s, who.key);
    // The racer may not have a phone, so any phone on their team buzzes for them.
    return who.role === 'player' && team !== null && d.step === s.step && d.t === 'buzz' && buzz(s, s.racers[team], ctx);
  },

  // Only the host moves the game on.
  tick: () => false,

  skip: advance,

  host: {
    step: 50,
    judging: answering,
    scores: (s) => TEAM_NAMES.map((name, t) => ({ id: String(t), name: `Team ${name}`, score: s.scores[t] })),
    adjust(s, id, by) {
      const t = Number(id);
      if (t !== 0 && t !== 1) return;
      s.scores[t] = Math.max(0, s.scores[t] + by);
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
      if (what === 'buzz') return buzz(s, a, ctx);
      if (what === 'undo') return takeBack(s);
      if (what !== 'shuffle' || s.phase !== 'teams' || phonesAreTeams(s.seats, 2)) return false;
      s.teams = dealTeams(s.seats, 2, ctx.rand, ctx.phones) as [string[], string[]];
      return true;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    const out: Record<string, number> = {};
    for (const t of [0, 1] as const) for (const k of s.teams[t]) out[k] = s.scores[t] + (s.winner === t ? WIN_BONUS : 0);
    return out;
  },

  publicState(s) {
    const inRound = !['teams', 'rules', 'over', 'done'].includes(s.phase);
    const q = inRound ? question(s) : null;
    const all = s.phase === 'reveal';
    return {
      phase: s.phase,
      step: s.step,
      timer: s.timer,
      round: s.round,
      rounds: s.questions.length,
      double: multiplier(s) === 2,
      teams: s.teams,
      scores: s.scores,
      question: q?.q ?? null,
      talk: all ? q!.talk : null,
      board: q ? q.answers.map((a, i) => (s.shown[i] || all ? { text: a.text, value: valueOf(s, i), found: s.shown[i], by: s.by[i] } : null)) : [],
      strikes: s.strikes,
      bank: s.bank,
      control: s.control,
      up: s.up,
      racers: s.racers,
      races: s.races,
      tries: s.tries,
      coinFlip: s.coinFlip,
      last: all ? s.history[s.history.length - 1] : null,
      winner: s.winner,
    };
  },

  privateState(s, who, ctx) {
    if (who.role !== 'host') {
      const team = teamOf(s, who.key);
      return { team, up: s.phase === 'race' ? team !== null : s.up.includes(who.key) };
    }
    const inRound = !['teams', 'rules', 'over', 'done'].includes(s.phase);
    return {
      answers: inRound ? question(s).answers.map((a, i) => ({ text: a.text, also: a.also, value: valueOf(s, i), shown: s.shown[i] })) : [],
      judging: answering(s),
      fixed: phonesAreTeams(s.seats, 2),
      noPhone: withoutPhone(s.teams, ctx),
      undo: s.undo?.label ?? null,
    };
  },
};
