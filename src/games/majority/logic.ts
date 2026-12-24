/**
 * Family Feud: two teams, one question, six hidden answers ranked from most
 * to least popular. One player from each team races to name an answer, and the
 * team with the better one plays the board, taking turns on their phones.
 * Three misses and the other team huddles for one steal of the whole pot.
 *
 * The rankings are the pack's own opinion (content.json), not survey data, and
 * the TV says so. Every round ends on a talking point.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { displayMs, inputDeadline } from '../../core/game';
import { censor } from '../../core/profanity';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { crowdMs, dealTeams, handMs, passMs, phonesAreTeams } from '../../core/share';
import { store } from '../../ui/dom';
import content from './content.json';
import { type Answer, findAnswer, sameGuess } from './match';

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
/** Nine rounds is 20 to 30 minutes, and in a 3v3 everyone races three times. */
export const ROUNDS = 9;
/** The closing rounds are worth double, so a team that's behind can catch up. */
export const DOUBLE_ROUNDS = 3;
export const STRIKES = 3;
/** Points for each answer, most popular first. */
export const VALUES = [200, 160, 120, 90, 70, 50];
export const WIN_BONUS = 500;
export const ANSWER_MAX = 40;
/** Races where nobody hits the board before a coin flip decides who plays. */
const MAX_RACES = 2;
const SEEN_KEY = 'partypack.majority.seen';

type Team = 0 | 1;
/**
 * teams → (race → raceEnd → (turn → turnEnd)* → [steal → stealEnd] → reveal)* → over → done
 */
export type Phase = 'teams' | 'race' | 'raceEnd' | 'turn' | 'turnEnd' | 'steal' | 'stealEnd' | 'reveal' | 'over' | 'done';

interface Try {
  key: string;
  /** As typed. publicState stars out swearing when the filter is on. */
  text: string | null;
  /** Which answer it matched, or null for a miss. */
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
  stepEnds: number;
  timer: TimerInfo | null;
  /** Position in each team's rotation of whoever plays next. */
  next: [number, number];
  shown: boolean[];
  /** Who revealed each answer. */
  by: Array<string | null>;
  misses: string[];
  strikes: number;
  bank: number;
  /** Team playing the board. */
  control: Team | null;
  /** Whoever must answer right now (both racers during a race). */
  up: string[];
  races: number;
  tries: Try[];
  coinFlip: boolean;
  /** Team mates' whispered ideas during a steal. */
  tips: Record<string, string>;
  /** The miss the host can still take back. */
  lastMiss: { key: string; steal: boolean; text: string | null } | null;
  /** Told only to the player: that answer doesn't use up your go. */
  nope: { key: string; text: string; n: number } | null;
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

function enter(s: MajorityState, phase: Phase, ctx: GameCtx, o: { input?: number; show?: number }): void {
  s.phase = phase;
  s.step++;
  s.timer = o.input ? inputDeadline(o.input, ctx) : null;
  s.stepEnds = o.show ? ctx.now + displayMs(o.show, ctx) : 0;
  s.nope = null;
}

function toRace(s: MajorityState, ctx: GameCtx): void {
  s.up = [takeNext(s, 0, ctx.active), takeNext(s, 1, ctx.active)];
  s.tries = [];
  s.races++;
  enter(s, 'race', ctx, { input: 30_000 + passMs(s.seats, s.up, 20_000) });
}

function newRound(s: MajorityState, ctx: GameCtx): void {
  const n = question(s).answers.length;
  s.shown = Array(n).fill(false);
  s.by = Array(n).fill(null);
  s.misses = [];
  s.strikes = 0;
  s.bank = 0;
  s.control = null;
  s.races = 0;
  s.coinFlip = false;
  s.tips = {};
  s.lastMiss = null;
  markSeen(question(s).id);
  toRace(s, ctx);
}

function toTurn(s: MajorityState, ctx: GameCtx): void {
  s.up = [takeNext(s, s.control!, ctx.active)];
  s.tries = [];
  enter(s, 'turn', ctx, { input: 30_000 + handMs(s.seats, s.up[0], 8000) });
}

function toSteal(s: MajorityState, ctx: GameCtx): void {
  s.up = [takeNext(s, other(s.control!), ctx.active)];
  s.tries = [];
  s.tips = {};
  enter(s, 'steal', ctx, { input: 45_000 });
}

function endRound(s: MajorityState, team: Team, stolen: boolean, ctx: GameCtx): void {
  s.scores[team] += s.bank;
  s.history.push({ id: question(s).id, team, pot: s.bank, stolen });
  s.up = [];
  s.lastMiss = null;
  enter(s, 'reveal', ctx, { show: 20_000 });
}

const leader = (s: MajorityState): Team | null => (s.scores[0] === s.scores[1] ? null : s.scores[0] > s.scores[1] ? 0 : 1);

function toOver(s: MajorityState, ctx: GameCtx): void {
  s.winner = leader(s);
  enter(s, 'over', ctx, { show: 14_000 });
}

function show(s: MajorityState, i: number, key: string): void {
  if (s.shown[i]) return;
  s.shown[i] = true;
  s.by[i] = key;
  s.bank += valueOf(s, i);
}

function endRace(s: MajorityState, ctx: GameCtx): void {
  const hits = s.tries.filter((t) => t.hit !== null);
  // Better answer wins; for the same answer, whoever sent it first (tries are in order).
  const best = hits.reduce<Try | null>((a, b) => (!a || b.hit! < a.hit! ? b : a), null);
  for (const t of hits) show(s, t.hit!, t.key);
  for (const t of s.tries) if (t.hit === null && t.text) s.misses.push(t.text);
  if (best) s.control = teamOf(s, best.key);
  else if (s.races >= MAX_RACES) {
    s.control = ctx.rand() < 0.5 ? 0 : 1;
    s.coinFlip = true;
  }
  enter(s, 'raceEnd', ctx, { show: 5500 });
}

/** The player whose go it is answered, or ran out of time (text null). */
function answer(s: MajorityState, text: string | null, ctx: GameCtx): void {
  const key = s.up[0];
  const hit = text ? findAnswer(question(s).answers, text, s.shown) : null;
  s.tries = [{ key, text, hit }];
  if (hit !== null) show(s, hit, key);
  else if (text) s.misses.push(text);
  s.lastMiss = hit === null ? { key, steal: s.phase === 'steal', text } : null;
  if (s.phase === 'steal') return enter(s, 'stealEnd', ctx, { show: 5000 });
  if (hit === null) s.strikes++;
  enter(s, 'turnEnd', ctx, { show: hit === null ? 2800 : 2400 });
}

/** An answer that's already up, or already missed, doesn't cost a go. */
function wasted(s: MajorityState, key: string, text: string): boolean {
  const hit = findAnswer(question(s).answers, text, s.shown);
  const why = hit !== null ? (s.shown[hit] ? 'is already on the board' : '') : s.misses.some((m) => sameGuess(m, text)) ? 'has already missed' : '';
  if (!why) return false;
  s.nope = { key, text: `“${text}” ${why}. Try another!`, n: (s.nope?.n ?? 0) + 1 };
  return true;
}

/** The host takes back the last miss: no strike, and the same player goes again. */
function takeBack(s: MajorityState, ctx: GameCtx): boolean {
  const m = s.lastMiss;
  if (!m) return false;
  // Whoever has come up since loses that go, not their place in the line.
  if (waiting(s) && s.up[0]) rewind(s, s.up[0]);
  if (m.text) s.misses.splice(s.misses.lastIndexOf(m.text), 1);
  if (!m.steal) s.strikes--;
  s.lastMiss = null;
  s.up = [m.key];
  const team = teamOf(s, m.key)!;
  s.next[team] = (s.teams[team].indexOf(m.key) + 1) % s.teams[team].length;
  s.tries = [];
  if (m.steal) enter(s, 'steal', ctx, { input: 45_000 });
  else enter(s, 'turn', ctx, { input: 30_000 + handMs(s.seats, m.key, 8000) });
  return true;
}

/** Make this player next in their team's line. */
function rewind(s: MajorityState, key: string): void {
  const t = teamOf(s, key)!;
  s.next[t] = s.teams[t].indexOf(key);
}

/** Move on from a step that only shows something. */
function advance(s: MajorityState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return newRound(s, ctx);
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

/** Time's up, or Skip, on a step that waits for a player. */
function giveUp(s: MajorityState, ctx: GameCtx): void {
  if (s.phase === 'race') endRace(s, ctx);
  else answer(s, null, ctx);
}

const waiting = (s: MajorityState) => s.phase === 'race' || s.phase === 'turn' || s.phase === 'steal';

export const majorityLogic: GameLogic<MajorityState> = {
  id: 'majority',
  title: 'Family Feud',
  tagline: 'Two teams. Guess the most popular answers.',
  minPlayers: 4,
  maxPlayers: MAX_PLAYERS,

  setup(players, ctx) {
    const teams = dealTeams(players, 2, ctx.rand) as [string[], string[]];
    return {
      seats: players,
      teams,
      questions: pickQuestions(ctx.rand),
      round: 0,
      phase: 'teams',
      step: 0,
      stepEnds: ctx.now + displayMs(16_000 + crowdMs(players.length), ctx),
      timer: null,
      next: [0, 0],
      shown: [],
      by: [],
      misses: [],
      strikes: 0,
      bank: 0,
      control: null,
      up: [],
      races: 0,
      tries: [],
      coinFlip: false,
      tips: {},
      lastMiss: null,
      nope: null,
      winner: null,
      scores: [0, 0],
      history: [],
    };
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; text?: unknown; step?: number };
    const team = teamOf(s, who.key);
    if (team === null || who.role !== 'player' || d.step !== s.step) return false;
    const text = String(d.text ?? '').replace(/\s+/g, ' ').trim().slice(0, ANSWER_MAX);
    if (!text) return false;
    if (d.t === 'tip' && s.phase === 'steal' && team === other(s.control!) && !s.up.includes(who.key)) {
      s.tips[who.key] = text;
      return true;
    }
    if (d.t !== 'answer' || !waiting(s) || !s.up.includes(who.key)) return false;
    if (s.phase === 'race') {
      if (s.tries.some((t) => t.key === who.key) || wasted(s, who.key, text)) return s.nope?.key === who.key;
      const hit = findAnswer(question(s).answers, text, s.shown);
      s.tries.push({ key: who.key, text, hit });
      // Nothing beats the top answer, so there's no need to wait for the other racer.
      if (hit === 0 || s.up.every((k) => s.tries.some((t) => t.key === k))) endRace(s, ctx);
      return true;
    }
    if (!wasted(s, who.key, text)) answer(s, text, ctx);
    return true;
  },

  tick(s, ctx) {
    if (waiting(s)) {
      if (s.timer && ctx.now >= s.timer.endsAt) return giveUp(s, ctx), true;
      if (s.phase === 'race') {
        // A racer whose phone has gone doesn't hold up one who has answered.
        const left = s.up.filter((k) => !s.tries.some((t) => t.key === k));
        if (s.tries.length && !left.some((k) => ctx.active.includes(k))) return endRace(s, ctx), true;
        return false;
      }
      // The player up has dropped out: hand over to a team mate who's here.
      const team = s.teams[teamOf(s, s.up[0])!];
      if (!ctx.active.includes(s.up[0]) && team.some((k) => ctx.active.includes(k))) {
        s.up = [takeNext(s, teamOf(s, s.up[0])!, ctx.active)];
        s.step++;
        s.nope = null;
        return true;
      }
      return false;
    }
    if (s.phase === 'done' || ctx.now < s.stepEnds) return false;
    advance(s, ctx);
    return true;
  },

  skip(s, ctx) {
    if (waiting(s)) giveUp(s, ctx);
    else advance(s, ctx);
  },

  host: {
    step: 50,
    scores: (s) => TEAM_NAMES.map((name, t) => ({ id: String(t), name: `Team ${name}`, score: s.scores[t] })),
    adjust(s, id, by) {
      const t = Number(id);
      if (t !== 0 && t !== 1) return;
      s.scores[t] = Math.max(0, s.scores[t] + by);
      if (s.phase === 'over') s.winner = leader(s);
    },
    actions(s) {
      if (s.phase === 'teams') return phonesAreTeams(s.seats, 2) ? [] : [{ id: 'shuffle', label: '🔀 Shuffle teams' }];
      return s.lastMiss ? [{ id: 'back', label: '↩ Take back that miss' }] : [];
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
    for (const t of [0, 1] as const) for (const k of s.teams[t]) out[k] = s.scores[t] + (s.winner === t ? WIN_BONUS : 0);
    return out;
  },

  publicState(s, ctx) {
    const inRound = !['teams', 'over', 'done'].includes(s.phase);
    const q = inRound ? question(s) : null;
    const all = s.phase === 'reveal';
    const clean = (t: string | null) => (t && ctx.filter ? censor(t) : t);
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
      races: s.races,
      // Race answers stay secret until both are in.
      sent: s.phase === 'race' ? s.tries.map((t) => t.key) : [],
      tries: s.phase === 'race' ? [] : s.tries.map((t) => ({ ...t, text: clean(t.text) })),
      coinFlip: s.coinFlip,
      tipped: Object.keys(s.tips),
      last: all ? s.history[s.history.length - 1] : null,
      winner: s.winner,
    };
  },

  privateState(s, who, ctx) {
    const team = teamOf(s, who.key);
    const up = waiting(s) && s.up.includes(who.key);
    const stealing = s.phase === 'steal' && team === other(s.control!);
    return {
      team,
      up,
      sent: s.phase === 'race' ? (s.tries.find((t) => t.key === who.key)?.text ?? null) : null,
      nope: s.nope?.key === who.key ? s.nope : null,
      tips: stealing && up ? Object.entries(s.tips).map(([key, text]) => ({ key, text: ctx.filter ? censor(text) : text })) : null,
      myTip: stealing ? (s.tips[who.key] ?? null) : null,
    };
  },
};
