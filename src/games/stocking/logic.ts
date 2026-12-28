/**
 * Family Feud (Christmas Family Feud and New Year's Family Feud in those themes): two or
 * three teams, with a host who has the answers on their phone. Five popular answers hide on a
 * board, or in stockings on the mantel at Christmas, or in balloons at New Year's. The code
 * calls them stockings, and a miss coal.
 *
 * One player from each team steps up, the host reads the question and opens the
 * buzzers, and the first to buzz with an answer that's in there wins the
 * stockings for their team. Any phone on the team can buzz for whoever is up. That team takes turns
 * guessing, out loud, until it has them all or has three lumps of coal. Then
 * the other teams get one guess each, whoever is behind first, and the first
 * right one steals the pot.
 *
 * Nothing moves on until the host taps. The clock only decides which question is
 * the last: the first to start after LAST_CALL_MS. It's worth double.
 *
 * Normal and Christmas questions were all really asked on Family Feud, and score the show's own
 * points for its top five answers. New Year's mixes some of those with our own. Only the real ones
 * have `aired`, and only those say so on the TV.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { type Undo, remember, takeBack } from '../../core/hosted';
import { type Ledger, credit, movePlayer, newLedger, roundDone, share as shareOut } from '../../core/ledger';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { draftedTeams } from '../../core/draft';
import { byPhone, dealTeams, phonesAreTeams, withoutPhone } from '../../core/share';
import { type Theme, THEMES, theme, themed } from '../../core/theme';
import { store } from '../../ui/dom';
import type { Answer } from '../majority/logic';
import christmas from './christmas.json';
import newyear from './newyear.json';
import normal from './normal.json';

export interface Question {
  id: string;
  q: string;
  talk: string;
  /** The season of the TV show that asked it. Null for one of ours. */
  aired: number | null;
  points: number[];
  answers: Answer[];
}

interface Raw {
  approved: number[];
  questions: Array<{ id: string; aired?: number; q: string; talk: string; p: number[]; a: string[][] }>;
}
const RAW: Record<Theme, Raw> = { normal, christmas, newyear };
const byTheme = <T>(f: (t: Theme) => T) => Object.fromEntries(THEMES.map((t) => [t, f(t)])) as Record<Theme, T>;

export const QUESTIONS = byTheme((t): Question[] =>
  RAW[t].questions.map((x) => ({
    id: x.id,
    q: x.q,
    talk: x.talk,
    aired: x.aired ?? null,
    points: x.p,
    answers: x.a.map(([text, ...also]) => ({ text, also })),
  })),
);
const ALL = Object.values(QUESTIONS).flat();

/** The question numbers in a file's `approved` list. Only these come up; with none listed, they all do. */
export const IN_PLAY = byTheme((t) => {
  const ok = RAW[t].approved;
  return ok.length ? QUESTIONS[t].filter((q) => ok.includes(Number(q.id.replace(/^\D+/, '')))) : QUESTIONS[t];
});

const TEAM_NAMES = { normal: ['Red', 'Green', 'Blue'], christmas: ['Naughty', 'Nice', 'Jolly'], newyear: ['Fizz', 'Sparkle', 'Midnight'] };
export const teamNames = (): string[] => themed(TEAM_NAMES);
const MAX_TEAMS = 3;
/** Lumps of coal that end a team's go at the stockings. */
export const COAL_MAX = 3;
/** Face-offs nobody gets right before the stockings go to the team that's behind. */
export const MAX_RACES = 2;
/** With this, a game lasts 20 to 30 minutes however fast the table plays. */
export const LAST_CALL_MS = 19 * 60_000;
/** The board shows small numbers; the pack's scoreboard counts in hundreds. */
export const SCORE_SCALE = 5;
export const WIN_BONUS = 500;
const SEEN_KEY = 'partypack.stocking.seen';

/** teams → rules → (read → (race → face)* → raceEnd → (turn → turnEnd)* → (steal → stealEnd)* → reveal)* → over → done */
export type Phase = 'teams' | 'rules' | 'read' | 'race' | 'face' | 'raceEnd' | 'turn' | 'turnEnd' | 'steal' | 'stealEnd' | 'reveal' | 'over' | 'done';

export interface StockingState {
  seats: Seat[];
  teams: string[][];
  /** The names of the teams the captains drafted, if they did. */
  crews: string[] | null;
  /** Most teams there can be with this many players. */
  teamLimit: number;
  /** The teams are the ones from Jeopardy. */
  carried: boolean;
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
  /** Position in each team's rotation of whoever goes next. */
  next: number[];
  shown: boolean[];
  /** The team that found each answer. */
  by: Array<number | null>;
  /** What the found stockings are worth. */
  pot: number;
  /** Who's facing off, one for each team. */
  racers: string[];
  races: number;
  /** Teams that have had their guess, in this face-off or at stealing. */
  tried: number[];
  /** The team playing the stockings, once the face-off is won. */
  control: number | null;
  /** Nobody won a face-off, so the stockings went to the team that's behind. */
  gifted: boolean;
  /** The playing team's lumps on this question. */
  coal: number;
  /** Whose go it is. */
  turn: number;
  up: string | null;
  /** The guess just made: the answer it matched, or null for a miss. */
  guess: { hit: number | null } | null;
  /** Who got the pot, and whether they stole it. */
  won: { team: number; pot: number; stolen: boolean } | null;
  undo: Undo | null;
  scores: number[];
  /** Null for a tie at the top. */
  winner: number | null;
  /** For the final screen: answers found and coal earned by each player. */
  found: Record<string, number>;
  lumps: Record<string, number>;
  ledger: Ledger;
}

export const question = (s: StockingState): Question => ALL.find((q) => q.id === s.questions[s.round])!;
const teamName = (s: StockingState, t: number): string => s.crews?.[t] ?? `Team ${teamNames()[t]}`;
const teamOf = (s: StockingState, k: string): number => s.teams.findIndex((t) => t.includes(k));
const valueOf = (s: StockingState, i: number) => question(s).points[i] * (s.last ? 2 : 1);
const fixed = (s: StockingState) => !!s.crews || phonesAreTeams(s.seats, MAX_TEAMS);
const inRound = (s: StockingState) => !['teams', 'rules', 'over', 'done'].includes(s.phase);
const judging = (s: StockingState) => s.phase === 'face' || s.phase === 'turn' || s.phase === 'steal';
/** Three teams from six players up. A play-test makes three as soon as it can, to rehearse the real thing. */
const limitFor = (players: number, ctx: GameCtx) => Math.min(MAX_TEAMS, Math.max(2, ctx.rehearse ? players : Math.floor(players / 2)));

/** Last game's teams with whoever is playing now, and newcomers on the smallest. Null if that leaves a team empty. */
function carryOver(players: Seat[], before: string[][] | undefined, limit: number): string[][] | null {
  if (!before || before.length < 2 || before.length > limit) return null;
  const teams = before.map((t) => t.filter((k) => players.some((p) => p.key === k)));
  if (teams.some((t) => !t.length)) return null;
  for (const p of players) if (!teams.some((t) => t.includes(p.key))) teams.reduce((a, b) => (b.length < a.length ? b : a)).push(p.key);
  return teams;
}

function seatTeams(s: StockingState, teams: string[][]): void {
  s.teams = teams;
  s.next = teams.map(() => 0);
  s.scores = teams.map(() => 0);
}

function loadSeen(): string[] {
  try {
    const v: unknown = JSON.parse(store.get(SEEN_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => ALL.some((q) => q.id === x)) : [];
  } catch {
    return [];
  }
}

/** Questions this TV hasn't asked come first, then the ones it has, each in a new random order every game. */
function orderQuestions(rand: () => number): string[] {
  const ids = IN_PLAY[theme()].map((q) => q.id);
  const seen = loadSeen().filter((id) => ids.includes(id));
  const fresh = ids.filter((id) => !seen.includes(id));
  return [...shuffle(fresh, rand), ...shuffle(seen, rand)];
}

function markSeen(id: string): void {
  store.set(SEEN_KEY, JSON.stringify([...loadSeen().filter((x) => x !== id), id]));
}

/** Next player in a team's rotation, passing over phones that have dropped out. */
function takeNext(s: StockingState, t: number, active: string[]): string {
  const team = s.teams[t];
  const start = s.next[t];
  const here = team.findIndex((_, i) => active.includes(team[(start + i) % team.length]));
  const at = (start + Math.max(0, here)) % team.length;
  s.next[t] = (at + 1) % team.length;
  return team[at];
}

function leader(s: StockingState): number | null {
  const best = Math.max(...s.scores);
  const top = s.scores.flatMap((x, t) => (x === best ? [t] : []));
  return top.length === 1 ? top[0] : null;
}

/** These teams, whoever is furthest behind first. A tie goes to the next one round from the team in play. */
function trailing(s: StockingState, teams: number[]): number[] {
  const n = s.teams.length;
  const from = (t: number) => (t - (s.control ?? s.round % n) + n) % n;
  return [...teams].sort((a, b) => s.scores[a] - s.scores[b] || from(a) - from(b));
}
const allTeams = (s: StockingState) => s.teams.map((_, t) => t);
/** Who may steal, in order. */
const stealers = (s: StockingState) => trailing(s, allTeams(s).filter((t) => t !== s.control && !s.tried.includes(t)));

function enter(s: StockingState, phase: Phase, ctx: GameCtx, countdown = 0): void {
  s.phase = phase;
  s.step++;
  s.timer = countdown ? inputDeadline(countdown, ctx) : null;
}

/** A new face-off: the next player from every team. The buzzers stay shut until the host opens them. */
function toRace(s: StockingState, ctx: GameCtx): void {
  s.racers = allTeams(s).map((t) => takeNext(s, t, ctx.active));
  s.races++;
  s.tried = [];
  s.up = null;
  s.guess = null;
  enter(s, 'read', ctx);
}

function buzz(s: StockingState, key: string, ctx: GameCtx): boolean {
  const t = s.racers.indexOf(key);
  if (s.phase !== 'race' || t < 0 || s.tried.includes(t)) return false;
  s.turn = t;
  s.up = key;
  s.guess = null;
  enter(s, 'face', ctx, 10_000);
  return true;
}

function endRace(s: StockingState, ctx: GameCtx): void {
  if (s.control === null && s.races >= MAX_RACES) {
    s.control = trailing(s, allTeams(s))[0];
    s.gifted = true;
  }
  enter(s, 'raceEnd', ctx);
}

/** The next guess, by the team in control or one that's stealing. */
function toGuess(s: StockingState, phase: 'turn' | 'steal', team: number, ctx: GameCtx): void {
  s.turn = team;
  s.up = takeNext(s, team, ctx.active);
  s.guess = null;
  enter(s, phase, ctx, 30_000);
}

function endRound(s: StockingState, team: number, stolen: boolean, ctx: GameCtx): void {
  s.scores[team] += s.pot;
  shareOut(s.ledger, s.teams[team], s.pot);
  s.won = { team, pot: s.pot, stolen };
  s.up = null;
  enter(s, 'reveal', ctx);
}

function newRound(s: StockingState, ctx: GameCtx): void {
  const n = question(s).answers.length;
  s.last = ctx.now - s.startedAt >= LAST_CALL_MS || s.round + 1 >= s.questions.length;
  s.shown = Array(n).fill(false);
  s.by = Array(n).fill(null);
  s.pot = 0;
  s.coal = 0;
  s.races = 0;
  s.control = null;
  s.gifted = false;
  s.won = null;
  s.undo = null;
  markSeen(question(s).id);
  toRace(s, ctx);
}

/** The host heard a guess: the answer it matches, or null for a miss. */
function rule(s: StockingState, hit: number | null, ctx: GameCtx): boolean {
  if (!judging(s) || (hit !== null && s.shown[hit] !== false)) return false;
  const key = s.up!;
  remember(s, hit === null ? 'that miss' : `“${question(s).answers[hit].text}”`);
  s.guess = { hit };
  if (hit !== null) {
    const pts = valueOf(s, hit);
    s.shown[hit] = true;
    s.by[hit] = s.turn;
    s.pot += pts;
    // Whoever finds it keeps the credit, even if the pot is stolen.
    credit(s.ledger, key, pts);
    s.found[key] = (s.found[key] ?? 0) + 1;
  }
  if (s.phase === 'face') {
    s.tried.push(s.turn);
    if (hit !== null) s.control = s.turn;
    if (hit !== null || s.tried.length === s.teams.length) endRace(s, ctx);
    else {
      // The rest can still buzz.
      s.up = null;
      enter(s, 'race', ctx);
    }
  } else if (s.phase === 'turn') {
    if (hit === null) {
      s.coal++;
      s.lumps[key] = (s.lumps[key] ?? 0) + 1;
    }
    enter(s, 'turnEnd', ctx);
  } else {
    s.tried.push(s.turn);
    enter(s, 'stealEnd', ctx);
  }
  return true;
}

/** The host taps Next (or presses it on the laptop). */
function advance(s: StockingState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return enter(s, 'rules', ctx);
    case 'rules':
      s.startedAt = ctx.now;
      return newRound(s, ctx);
    case 'read':
      return enter(s, 'race', ctx);
    case 'race':
      // None of them knows.
      return endRace(s, ctx);
    case 'face':
    case 'turn':
    case 'steal':
      return void rule(s, null, ctx);
    case 'raceEnd':
      return s.control === null ? toRace(s, ctx) : toGuess(s, 'turn', s.control, ctx);
    case 'turnEnd':
      if (s.shown.every(Boolean)) return endRound(s, s.control!, false, ctx);
      if (s.coal < COAL_MAX) return toGuess(s, 'turn', s.control!, ctx);
      s.tried = [];
      // With nothing found there's no pot to steal, but a right guess still earns its points.
      return toGuess(s, 'steal', stealers(s)[0], ctx);
    case 'stealEnd': {
      if (s.guess!.hit !== null) return endRound(s, s.turn, true, ctx);
      const [thief] = stealers(s);
      return thief === undefined ? endRound(s, s.control!, false, ctx) : toGuess(s, 'steal', thief, ctx);
    }
    case 'reveal':
      roundDone(s.ledger, s.teams.flat());
      if (s.last) {
        s.winner = leader(s);
        return enter(s, 'over', ctx);
      }
      s.round++;
      return newRound(s, ctx);
    case 'over':
      s.phase = 'done';
  }
}

function deal(s: StockingState, count: number, ctx: GameCtx): boolean {
  // The captains' draft or one phone per team has settled it.
  if (s.phase !== 'teams' || fixed(s) || !Number.isInteger(count) || count < 2 || count > s.teamLimit) return false;
  seatTeams(s, dealTeams(s.seats, count, ctx.rand, ctx.phones));
  s.carried = false;
  return true;
}

export const stockingLogic: GameLogic<StockingState> = {
  id: 'stocking',
  get title() {
    return themed({ normal: 'Family Feud', christmas: 'Christmas Family Feud', newyear: 'New Year’s Family Feud' });
  },
  get tagline() {
    return `Three teams. Guess the top ${themed({ normal: 'answers', christmas: 'Christmas answers', newyear: 'party answers' })}, or steal them.`;
  },
  minPlayers: 2,
  maxPlayers: MAX_PLAYERS,
  hosted: true,

  setup(players, ctx) {
    const teamLimit = limitFor(players.length, ctx);
    const drafted = draftedTeams(players, ctx.crews);
    const byPhones = phonesAreTeams(players, MAX_TEAMS);
    const kept = byPhones ? null : carryOver(players, ctx.lastTeams, teamLimit);
    const s: StockingState = {
      seats: players,
      teams: [],
      crews: drafted?.names ?? null,
      teamLimit,
      carried: !drafted && !!kept,
      questions: orderQuestions(ctx.rand),
      round: 0,
      startedAt: ctx.now,
      last: false,
      phase: 'teams',
      step: 0,
      timer: null,
      next: [],
      shown: [],
      by: [],
      pot: 0,
      racers: [],
      races: 0,
      tried: [],
      control: null,
      gifted: false,
      coal: 0,
      turn: 0,
      up: null,
      guess: null,
      won: null,
      undo: null,
      scores: [],
      winner: null,
      found: {},
      lumps: {},
      ledger: newLedger(),
    };
    seatTeams(s, drafted?.teams ?? kept ?? dealTeams(players, byPhones ? byPhone(players).length : teamLimit, ctx.rand, ctx.phones));
    return s;
  },

  // Guesses are said out loud, so buzzing is all a player's phone does. Whoever is up may not
  // have a phone, so any phone on their team buzzes for them.
  onInput(s, who, data, ctx) {
    const d = (data ?? {}) as { t?: string; step?: number };
    return who.role === 'player' && d.step === s.step && d.t === 'buzz' && buzz(s, s.racers[teamOf(s, who.key)], ctx);
  },

  // Only the host moves the game on.
  tick: () => false,

  skip: advance,

  host: {
    step: 5,
    judging,
    scores: (s) => s.scores.map((score, t) => ({ id: String(t), name: teamName(s, t), score })),
    adjust(s, id, by) {
      const t = Number(id);
      const before = s.scores[t];
      if (before === undefined) return;
      s.scores[t] = Math.max(0, before + by);
      shareOut(s.ledger, s.teams[t], s.scores[t] - before);
      if (s.phase === 'over') s.winner = leader(s);
    },
    actions(s) {
      if (s.phase === 'teams') return fixed(s) ? [] : [{ id: 'shuffle', label: '🔀 Shuffle teams' }];
      return s.undo ? [{ id: 'undo', label: '↩ Undo the last ruling' }] : [];
    },
    act(s, id, ctx) {
      const [what, a] = id.split(':');
      switch (what) {
        case 'hit':
          return rule(s, Number(a), ctx);
        case 'miss':
          return rule(s, null, ctx);
        case 'buzz':
          return buzz(s, a, ctx);
        case 'reopen':
          // Somebody leant on the buzzer, or the wrong name was tapped.
          if (s.phase !== 'face') return false;
          s.up = null;
          enter(s, 'race', ctx);
          return true;
        case 'undo':
          return takeBack(s);
        case 'shuffle':
          return deal(s, s.teams.length, ctx);
        case 'teams':
          return deal(s, Number(a), ctx);
      }
      return false;
    },
  },

  night: {
    teams: (s) => s.teams.map((keys, t) => ({ name: teamName(s, t), keys })),
    ledger: (s) => s.ledger,
    place(s, seat, team, ctx) {
      if (s.phase === 'over' || s.phase === 'done') return 'This game is over.';
      const from = teamOf(s, seat.key);
      const wrong = movePlayer(s.teams, s.next, seat.key, team);
      if (wrong || from === (team ?? -1)) return wrong;
      if (team === null) s.ledger.was[seat.key] = from;
      s.seats = [...s.seats.filter((p) => p.key !== seat.key), ...(team === null ? [] : [seat])];
      // Undoing would bring the old teams back.
      s.undo = null;
      const facing = s.phase === 'read' || s.phase === 'race' || s.phase === 'face';
      if (s.up === seat.key || (facing && s.racers[from] === seat.key)) {
        const sub = takeNext(s, from, ctx.active);
        if (facing) s.racers[from] = sub;
        if (s.up === seat.key) s.up = sub;
      }
      return null;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    return Object.fromEntries(s.teams.flatMap((team, t) => team.map((k) => [k, s.scores[t] * SCORE_SCALE + (s.winner === t ? WIN_BONUS : 0)])));
  },

  publicState(s) {
    const q = inRound(s) ? question(s) : null;
    const all = s.phase === 'reveal';
    return {
      phase: s.phase,
      step: s.step,
      timer: s.timer,
      round: s.round,
      last: s.last,
      teams: s.teams,
      crews: s.crews,
      scores: s.scores,
      question: q?.q ?? null,
      aired: q?.aired ?? null,
      talk: all ? q!.talk : null,
      board: q ? q.answers.map((a, i) => (s.shown[i] || all ? { text: a.text, value: valueOf(s, i), by: s.by[i] } : null)) : [],
      pot: s.pot,
      racers: s.racers,
      tried: s.tried,
      control: s.control,
      gifted: s.gifted,
      coal: s.coal,
      turn: s.turn,
      up: s.up,
      guess: s.guess,
      /** Teams still to try stealing, after this one. */
      thieves: s.phase === 'steal' || s.phase === 'stealEnd' ? stealers(s).filter((t) => t !== s.turn) : [],
      won: s.won,
      winner: s.winner,
      found: s.phase === 'over' ? s.found : null,
      lumps: s.phase === 'over' ? s.lumps : null,
    };
  },

  privateState(s, who, ctx) {
    if (who.role !== 'host') {
      const t = teamOf(s, who.key);
      const racing = t >= 0 && (s.phase === 'read' || s.phase === 'race') && !s.tried.includes(t);
      return { team: t < 0 ? null : t, up: racing || (judging(s) && s.up === who.key) };
    }
    return {
      answers: inRound(s) ? question(s).answers.map((a, i) => ({ text: a.text, also: a.also, value: valueOf(s, i), shown: s.shown[i] })) : [],
      judging: judging(s),
      fixed: fixed(s),
      noPhone: withoutPhone(s.teams, ctx),
      carried: s.carried,
      teamLimit: s.teamLimit,
      undo: s.undo?.label ?? null,
    };
  },
};
