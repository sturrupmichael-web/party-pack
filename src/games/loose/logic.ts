/**
 * Wheel of Fortune (id `loose`): the wind has blown the letters off a washing line, and teams put a phrase back
 * together. Run by a host. Eight people play as four pairs.
 *
 * The wheel is a big parasol the wind spins. On its turn a team spins and calls a consonant, which adds
 * what the wheel landed on to its pot for every one that turns up, or buys a vowel out of the pot. It
 * keeps going until it misses. Whoever solves the phrase banks their pot; the other pots blow away.
 * Partners take turns at the wheel.
 *
 * Two things keep everyone else playing. Any other team can jump in and solve, once a puzzle, for a
 * penalty if they're wrong. And every third puzzle is a Flurry: letters blow back one at a time and
 * anyone can buzz, for less the longer it takes.
 *
 * Nothing moves on until the host taps. The clock only decides which puzzle is the last, for double.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { type Undo, remember, takeBack } from '../../core/hosted';
import { type Ledger, credit, movePlayer, newLedger, roundDone, share as shareOut } from '../../core/ledger';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { draftedTeams } from '../../core/draft';
import { byPhone, dealTeams, phonesAreTeams, standIn } from '../../core/share';
import { type Theme, theme, themed } from '../../core/theme';
import { loadSeen, saveSeen } from '../oddone/seen';
import christmas from './christmas.json';
import newyear from './newyear.json';
import normal from './normal.json';

export interface Puzzle {
  cat: string;
  text: string;
}

const read = (raw: Record<string, string[]>): Puzzle[] => Object.entries(raw).flatMap(([cat, list]) => list.map((text) => ({ cat, text })));
export const CONTENT: Record<Theme, Puzzle[]> = { normal: read(normal), christmas: read(christmas), newyear: read(newyear) };

const TEAM_NAMES = { normal: ['Pegs', 'Socks', 'Kites', 'Capes'], christmas: ['Mittens', 'Scarves', 'Snow Boots', 'Beanies'], newyear: ['Bow Ties', 'Sequins', 'Top Hats', 'Cufflinks'] };
export const teamNames = (): string[] => themed(TEAM_NAMES);

/** Where the wheel can stop, clockwise. A number is points for each letter found. */
export type Petal = number | 'magpie' | 'tangle' | 'gust' | 'tailwind' | 'double';
export const PETALS: Petal[] = [250, 400, 150, 'magpie', 650, 300, 200, 'gust', 450, 350, 'tailwind', 150, 1000, 'tangle', 250, 550, 300, 'double', 200, 750, 'gust', 350, 2000, 'tangle'];
/** What a letter is worth on the spaces without a number. The magpie also takes it from the biggest other pot. */
export const SPECIAL = 300;
export const VOWELS = [...'AEIOU'];
export const CONSONANTS = [...'BCDFGHJKLMNPQRSTVWXYZ'];
export const VOWEL_COST = 200;
/** The least a solve is worth, however small the pot. */
export const SOLVE = 1000;
export const JUMP_MISS = 500;
/** A Flurry is worth this before any letters are up, less for every letter after, down to the least. */
export const FLURRY = { from: 1500, less: 100, least: 500 };
/** The first puzzle, and every third one after it. */
const FLURRY_EVERY = 3;
/** The first puzzle to start after this is the last. */
export const LAST_AFTER_MS = 17 * 60_000;
/** The most letters on one row of the TV. The views wrap at this too. */
export const ROW = 14;
const MAX_TEAMS = 4;
const SEEN = 'loose';

/** teams → rules → (flurry | turn → letter or oops …, with answer whenever somebody solves) → reveal → … → over → done */
export type Phase = 'teams' | 'rules' | 'flurry' | 'turn' | 'letter' | 'oops' | 'answer' | 'reveal' | 'over' | 'done';

/** The last thing that happened, for the TV to say. */
export interface News {
  what: 'hit' | 'miss' | 'gust' | 'tangle' | 'wrong';
  team: number;
  letter?: string;
  count?: number;
  /** What it did to that team's pot, or to its score for a jump that missed. */
  points: number;
  /** The team whose pot the magpie raided. */
  from?: number;
}

export interface LooseState {
  seats: Seat[];
  startedAt: number;
  teams: string[][];
  /** The names of the teams the captains drafted, if they did. */
  crews: string[] | null;
  scores: number[];
  phase: Phase;
  /** Goes up at every new step, so a late message can't land on the next one. */
  step: number;
  /** A countdown to look at. Nothing happens when it runs out. */
  timer: TimerInfo | null;
  /** Puzzles in this theme, as indexes, in the order they'll come up. */
  deck: number[];
  /** The puzzle in play, counting from 0. */
  round: number;
  flurry: boolean;
  last: boolean;
  /** Letters called. */
  called: string[];
  /** In a Flurry, the letters still to blow back, in order. */
  drift: number[];
  /** Places in the text showing already. */
  shown: number[];
  /** Whose turn it is, and who starts the next puzzle. */
  control: number;
  /** Position in each team's rotation of whoever is up next. */
  next: number[];
  picker: string | null;
  /** What each team stands to bank if it solves this one. */
  pot: number[];
  /** Who put what in the pots, so they get the credit. */
  made: Record<string, number>;
  /** Teams that have used up their jump, or their go at a Flurry. */
  jumped: boolean[];
  vane: { spins: number; at: number };
  solver: { team: number; key: string | null; jump: boolean; from: Phase } | null;
  news: News | null;
  won: { team: number; key: string | null; points: number } | null;
  undo: Undo | null;
  ledger: Ledger;
}

/** Pairs, up to four of them. */
export const teamLimit = (players: number) => Math.min(MAX_TEAMS, Math.floor(players / 2));

const teamName = (s: LooseState, t: number): string => s.crews?.[t] ?? teamNames()[t];
const teamOf = (s: LooseState, k: string) => s.teams.findIndex((t) => t.includes(k));
const fixed = (s: LooseState) => !!s.crews || phonesAreTeams(s.seats, MAX_TEAMS);
export const puzzle = (s: LooseState): Puzzle => CONTENT[theme()][s.deck[s.round % s.deck.length]];
const chars = (s: LooseState): string[] => [...puzzle(s).text.toUpperCase()];
const isLetter = (c: string) => /[A-Z]/.test(c);
const left = (s: LooseState): number[] => chars(s).flatMap((c, i) => (isLetter(c) && !s.shown.includes(i) ? [i] : []));
const times = (s: LooseState) => (s.last ? 2 : 1);
export const flurryWorth = (s: LooseState) => Math.max(FLURRY.least, FLURRY.from - FLURRY.less * s.shown.length);
const consonantsLeft = (s: LooseState) => left(s).some((i) => !VOWELS.includes(chars(s)[i]));
const vowelPrice = (s: LooseState) => Math.min(VOWEL_COST, s.pot[s.control] ?? 0);

/** Unseen puzzles first, then the ones this TV asked longest ago. No two in a row from one category. */
function dealDeck(rand: () => number): number[] {
  const all = CONTENT[theme()];
  const seen = loadSeen(SEEN);
  const wait = shuffle(all.map((_, i) => i), rand).sort((a, b) => seen.lastIndexOf(all[a].text) - seen.lastIndexOf(all[b].text));
  const deck: number[] = [];
  while (wait.length) {
    const other = wait.findIndex((i) => !deck.length || all[i].cat !== all[deck[deck.length - 1]].cat);
    deck.push(...wait.splice(Math.max(0, other), 1));
  }
  return deck;
}

/** Next player in a team's rotation, passing over phones that have dropped out. */
function takeNext(s: LooseState, t: number, active: string[]): string {
  const team = s.teams[t];
  const from = s.next[t];
  const skip = team.findIndex((_, i) => active.includes(team[(from + i) % team.length]));
  const at = (from + Math.max(0, skip)) % team.length;
  s.next[t] = (at + 1) % team.length;
  return team[at];
}

function enter(s: LooseState, phase: Phase, ctx: GameCtx, countdown = 0): void {
  s.phase = phase;
  s.step++;
  s.timer = countdown ? inputDeadline(countdown, ctx) : null;
}

/** Scores never go below zero. Returns what really changed. */
function change(s: LooseState, team: number, by: number, key: string | null = null): number {
  const before = s.scores[team];
  s.scores[team] = Math.max(0, before + by);
  const made = s.scores[team] - before;
  shareOut(s.ledger, s.teams[team], made);
  credit(s.ledger, key, made);
  return made;
}

/** Pots never go below zero. Returns what really changed. */
function fill(s: LooseState, team: number, by: number, key: string | null = null): number {
  const before = s.pot[team];
  s.pot[team] = Math.max(0, before + by);
  const made = s.pot[team] - before;
  if (key) s.made[key] = (s.made[key] ?? 0) + made;
  return made;
}

/** What a team would bank by solving now. */
const prize = (s: LooseState, team: number) => (s.flurry ? flurryWorth(s) : Math.max(SOLVE * times(s), s.pot[team]));

function toTurn(s: LooseState, team: number, ctx: GameCtx): void {
  s.control = team;
  s.picker = takeNext(s, team, ctx.active);
  enter(s, 'turn', ctx, 30_000);
}

const passOn = (s: LooseState, ctx: GameCtx) => toTurn(s, (s.control + 1) % s.teams.length, ctx);

function toPuzzle(s: LooseState, round: number, ctx: GameCtx): void {
  s.round = round;
  s.last = ctx.now - s.startedAt >= LAST_AFTER_MS;
  s.flurry = !s.last && round % FLURRY_EVERY === 0;
  Object.assign(s, { called: [], shown: [], pot: s.teams.map(() => 0), made: {}, jumped: s.teams.map(() => false), solver: null, news: null, won: null, undo: null, picker: null });
  s.drift = s.flurry ? shuffle(left(s), ctx.rand) : [];
  const { text } = puzzle(s);
  saveSeen([...loadSeen(SEEN).filter((x) => x !== text), text], SEEN);
  if (s.flurry) enter(s, 'flurry', ctx);
  else toTurn(s, s.control, ctx);
}

/** The host blows the next letter back on. The last one gives it away. */
function blowIn(s: LooseState, ctx: GameCtx): void {
  s.news = null;
  s.undo = null;
  s.shown.push(s.drift.shift()!);
  if (s.drift.length) enter(s, 'flurry', ctx);
  else toReveal(s, ctx);
}

function toReveal(s: LooseState, ctx: GameCtx): void {
  s.solver = null;
  s.picker = null;
  enter(s, 'reveal', ctx);
}

function solved(s: LooseState, team: number, key: string | null, ctx: GameCtx): void {
  const points = prize(s, team);
  change(s, team, points);
  // Each partner is credited with what they put in the pot, and whoever solved it with the rest.
  let rest = points;
  for (const k of s.teams[team].filter((x) => x !== key && (s.made[x] ?? 0) > 0)) {
    const part = Math.min(rest, s.made[k]);
    credit(s.ledger, k, part);
    rest -= part;
  }
  credit(s.ledger, key, rest);
  s.won = { team, key, points };
  toReveal(s, ctx);
}

function spin(s: LooseState, ctx: GameCtx): boolean {
  if (s.phase !== 'turn' || !consonantsLeft(s)) return false;
  const at = Math.floor(ctx.rand() * PETALS.length);
  s.vane = { spins: s.vane.spins + 1, at };
  s.undo = null;
  s.news = null;
  const petal = PETALS[at];
  if (petal === 'gust' || petal === 'tangle') {
    const points = petal === 'gust' ? fill(s, s.control, -s.pot[s.control]) : 0;
    if (petal === 'gust') for (const k of s.teams[s.control]) delete s.made[k];
    s.news = { what: petal, team: s.control, points };
    enter(s, 'oops', ctx);
  } else enter(s, 'letter', ctx, 25_000);
  return true;
}

/** Hang a called letter everywhere it goes. */
function hang(s: LooseState, letter: string): number {
  const found = chars(s).flatMap((c, i) => (c === letter ? [i] : []));
  s.called.push(letter);
  s.shown.push(...found);
  return found.length;
}

/** After a letter: keep going, pass on, or it's finished. */
function afterLetter(s: LooseState, found: boolean, ctx: GameCtx): boolean {
  if (!left(s).length) solved(s, s.control, s.picker, ctx);
  else if (!found) passOn(s, ctx);
  else enter(s, 'turn', ctx, 30_000);
  return true;
}

function callLetter(s: LooseState, letter: string, ctx: GameCtx): boolean {
  if (s.phase !== 'letter' || !CONSONANTS.includes(letter) || s.called.includes(letter)) return false;
  remember(s, `the ${letter}`);
  const count = hang(s, letter);
  const petal = PETALS[s.vane.at];
  const team = s.control;
  let worth = (typeof petal === 'number' ? petal : SPECIAL) * times(s) * count;
  // Everything already in the pot, over again.
  if (petal === 'double' && count) worth += s.pot[team];
  const points = fill(s, team, worth, s.picker);
  s.news = { what: count ? 'hit' : 'miss', team, letter, count, points };
  if (petal === 'magpie' && count) {
    const from = s.scores.map((_, t) => t).filter((t) => t !== team).reduce((a, b) => (s.pot[b] > s.pot[a] ? b : a));
    fill(s, from, -points);
    s.news.from = from;
  }
  // A tailwind carries you past a miss.
  return afterLetter(s, count > 0 || petal === 'tailwind', ctx);
}

function buyVowel(s: LooseState, letter: string, ctx: GameCtx): boolean {
  if (s.phase !== 'turn' || !VOWELS.includes(letter) || s.called.includes(letter)) return false;
  remember(s, `the ${letter}`);
  const points = fill(s, s.control, -vowelPrice(s));
  const count = hang(s, letter);
  s.news = { what: count ? 'hit' : 'miss', team: s.control, letter, count, points };
  return afterLetter(s, count > 0, ctx);
}

/** Teams that could buzz right now: everyone in a Flurry, and the ones waiting for their turn otherwise. */
export function canBuzz(s: LooseState): number[] {
  if (!['flurry', 'turn', 'letter'].includes(s.phase)) return [];
  return s.teams.map((_, t) => t).filter((t) => !s.jumped[t] && (s.flurry || t !== s.control));
}

function trySolve(s: LooseState, team: number, key: string | null, jump: boolean, ctx: GameCtx): boolean {
  if (jump ? !canBuzz(s).includes(team) : s.phase !== 'turn' || team !== s.control) return false;
  s.solver = { team, key, jump, from: s.phase };
  s.undo = null;
  enter(s, 'answer', ctx, 15_000);
  return true;
}

/** Back to where things were before somebody buzzed. */
function resume(s: LooseState, ctx: GameCtx): void {
  const { from } = s.solver!;
  s.solver = null;
  enter(s, from, ctx, from === 'flurry' ? 0 : 25_000);
}

/** The host has heard the answer. */
function rule(s: LooseState, right: boolean, ctx: GameCtx): boolean {
  if (s.phase !== 'answer' || !s.solver) return false;
  const { team, key, jump } = s.solver;
  remember(s, `${right ? 'right' : 'wrong'} for ${teamName(s, team)}`);
  if (right) return solved(s, team, key, ctx), true;
  const points = jump && !s.flurry ? change(s, team, -JUMP_MISS, key) : 0;
  s.news = { what: 'wrong', team, points };
  if (jump) s.jumped[team] = true;
  if (!jump) {
    s.solver = null;
    passOn(s, ctx);
  } else if (s.flurry && s.jumped.every(Boolean)) toReveal(s, ctx);
  else resume(s, ctx);
  return true;
}

/** The host taps Next (or presses it on the laptop). */
function advance(s: LooseState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return enter(s, 'rules', ctx);
    case 'rules':
      s.startedAt = ctx.now;
      s.control = Math.floor(ctx.rand() * s.teams.length);
      s.scores = s.teams.map(() => 0);
      s.next = s.teams.map(() => 0);
      return toPuzzle(s, 0, ctx);
    case 'flurry':
      return blowIn(s, ctx);
    case 'turn':
    case 'letter':
      // Out of time.
      s.news = null;
      s.undo = null;
      return passOn(s, ctx);
    case 'oops':
      return passOn(s, ctx);
    case 'answer':
      return void rule(s, false, ctx);
    case 'reveal':
      roundDone(s.ledger, s.teams.flat());
      if (s.last) {
        s.undo = null;
        return enter(s, 'over', ctx);
      }
      // Whoever solved it starts the next one.
      s.control = s.won?.team ?? (s.control + 1) % s.teams.length;
      return toPuzzle(s, s.round + 1, ctx);
    case 'over':
      s.phase = 'done';
  }
}

function deal(s: LooseState, count: number, ctx: GameCtx): boolean {
  // The captains' draft or one phone per team has settled it.
  if (s.phase !== 'teams' || fixed(s) || !Number.isInteger(count) || count < 2 || count > teamLimit(s.seats.length)) return false;
  s.teams = dealTeams(s.seats, count, ctx.rand);
  return true;
}

/** Whoever may act for the team whose turn it is: the player who's up, or the phone they've been passed. */
const mayPick = (s: LooseState, key: string, ctx: GameCtx): boolean => !!s.picker && (key === s.picker || key === standIn(s.teams[s.control], s.picker, ctx));

export const looseLogic: GameLogic<LooseState> = {
  id: 'loose',
  title: 'Wheel of Fortune',
  get tagline() {
    return themed({ normal: '', christmas: 'Christmas phrases. ', newyear: 'New Year’s phrases. ' }) + 'Spin the wheel, find the letters, solve the phrase.';
  },
  minPlayers: 4,
  maxPlayers: MAX_PLAYERS,
  hosted: true,

  setup(players, ctx) {
    const drafted = draftedTeams(players, ctx.crews);
    return {
      seats: players,
      startedAt: ctx.now,
      crews: drafted?.names ?? null,
      teams: drafted?.teams ?? dealTeams(players, phonesAreTeams(players, MAX_TEAMS) ? byPhone(players).length : teamLimit(players.length), ctx.rand),
      scores: [],
      phase: 'teams',
      step: 0,
      timer: null,
      deck: dealDeck(ctx.rand),
      round: 0,
      flurry: false,
      last: false,
      called: [],
      drift: [],
      shown: [],
      control: 0,
      next: [],
      picker: null,
      pot: [],
      made: {},
      jumped: [],
      vane: { spins: 0, at: 0 },
      solver: null,
      news: null,
      won: null,
      undo: null,
      ledger: newLedger(),
    };
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; step?: number; l?: unknown };
    const team = teamOf(s, who.key);
    if (team < 0 || who.role !== 'player' || d.step !== s.step) return false;
    if (d.t === 'buzz') return trySolve(s, team, who.key, true, ctx);
    if (!mayPick(s, who.key, ctx)) return false;
    if (d.t === 'spin') return spin(s, ctx);
    if (d.t === 'letter') return callLetter(s, String(d.l), ctx);
    if (d.t === 'vowel') return buyVowel(s, String(d.l), ctx);
    if (d.t === 'solve') return trySolve(s, team, s.picker, false, ctx);
    if (d.t === 'pass') return s.phase === 'turn' && (passOn(s, ctx), true);
    return false;
  },

  // Only the host moves the game on.
  tick: () => false,

  skip: advance,

  host: {
    step: 50,
    judging: (s) => s.phase === 'answer',
    scores: (s) => s.scores.map((score, t) => ({ id: String(t), name: teamName(s, t), score })),
    adjust(s, id, by) {
      if (s.scores[Number(id)] !== undefined) change(s, Number(id), by);
    },
    actions(s) {
      const undo = s.undo ? [{ id: 'undo', label: `↩ Undo ${s.undo.label}` }] : [];
      if (s.phase === 'teams' && !fixed(s)) return [{ id: 'shuffle', label: '🔀 Shuffle teams' }];
      if (s.phase === 'answer') return [{ id: 'right', label: '✓ Right' }, { id: 'wrong', label: '✗ Wrong' }, ...undo];
      return undo;
    },
    act(s, id, ctx) {
      const [what, a] = id.split(':');
      switch (what) {
        case 'shuffle':
          return deal(s, s.teams.length, ctx);
        case 'teams':
          return deal(s, Number(a), ctx);
        case 'spin':
          return spin(s, ctx);
        case 'letter':
          return callLetter(s, a, ctx);
        case 'vowel':
          return buyVowel(s, a, ctx);
        case 'solve':
          return trySolve(s, s.control, s.picker, false, ctx);
        case 'pass':
          return s.phase === 'turn' && (passOn(s, ctx), true);
        case 'buzz':
          return trySolve(s, Number(a), null, true, ctx);
        case 'who':
          // The host tapped a team, and now says who's answering (or the wrong name buzzed).
          if (s.phase !== 'answer' || !s.teams[s.solver!.team].includes(a)) return false;
          s.solver!.key = a;
          return true;
        case 'right':
        case 'wrong':
          return rule(s, what === 'right', ctx);
        case 'reopen':
          // Somebody leant on the button.
          return s.phase === 'answer' && (resume(s, ctx), true);
        case 'giveup':
          // Everyone's stumped.
          if (s.phase !== 'turn' && s.phase !== 'flurry') return false;
          s.news = null;
          s.undo = null;
          toReveal(s, ctx);
          return true;
        case 'undo':
          return takeBack(s);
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
      if (s.picker === seat.key) s.picker = takeNext(s, s.control, ctx.active);
      if (s.solver?.key === seat.key) s.solver.key = null;
      if (s.won?.key === seat.key) s.won.key = null;
      return null;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    return Object.fromEntries(s.teams.flatMap((team, t) => team.map((k) => [k, s.scores[t] ?? 0])));
  },

  publicState(s, ctx) {
    const playing = !['teams', 'rules', 'over', 'done'].includes(s.phase);
    const told = s.phase === 'reveal';
    const { cat, text } = puzzle(s);
    let i = 0;
    return {
      phase: s.phase,
      step: s.step,
      timer: s.timer,
      teams: s.teams,
      crews: s.crews,
      teamLimit: teamLimit(s.seats.length),
      /** Drafted, or one phone per team, so there's nothing to shuffle. */
      fixed: fixed(s),
      scores: s.scores,
      round: s.round,
      flurry: s.flurry,
      last: s.last,
      times: times(s),
      worth: s.flurry ? flurryWorth(s) : SOLVE * times(s),
      /** What each team would bank by solving now. */
      prizes: playing ? s.teams.map((_, t) => prize(s, t)) : [],
      cat: playing ? cat : null,
      /** The phrase, word by word. A letter nobody has found yet is null, and never sent. */
      words: playing
        ? text
            .toUpperCase()
            .split(' ')
            .map((w) => {
              const from = i;
              i += w.length + 1;
              return [...w].map((c, j) => (told || !isLetter(c) || s.shown.includes(from + j) ? c : null));
            })
        : [],
      answer: told ? text : null,
      called: s.called,
      noConsonants: playing && !s.flurry && !consonantsLeft(s),
      control: s.control,
      pot: s.pot,
      picker: s.picker,
      /** The teammate whose phone the picker can use. */
      standIn: standIn(s.teams[s.control] ?? [], s.picker, ctx),
      vowelPrice: vowelPrice(s) || 0,
      canBuzz: canBuzz(s),
      jumped: s.jumped,
      vane: s.vane,
      solver: s.solver && { team: s.solver.team, key: s.solver.key, jump: s.solver.jump },
      news: s.news,
      won: s.won,
    };
  },

  privateState(s, who) {
    if (who.role === 'host') return { answer: ['teams', 'rules', 'over', 'done'].includes(s.phase) ? null : puzzle(s).text, undo: s.undo?.label ?? null };
    const team = teamOf(s, who.key);
    return { team: team < 0 ? null : team };
  },
};
