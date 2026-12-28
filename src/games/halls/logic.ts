/**
 * Jeopardy (Christmas Jeopardy and New Year's Jeopardy in those themes): a quiz for two or three
 * teams, run by a host. Six categories of five clues, worth 100 to 500. The team in control picks a
 * clue, the host reads it out and opens the buzzers. Whoever buzzes says the
 * answer out loud and the host, who can see it, says right or wrong: right
 * scores the clue, wrong costs half and lets the other teams buzz.
 *
 * Then comes Double Jeopardy: six new categories, worth twice as much, and the team that's
 * behind picks first. A Daily Double hides on the first board and two on the second. Whoever finds one
 * bets on it, and only their team answers. At the end every team bets on one last clue and
 * writes its answer on paper.
 *
 * Nothing moves on until the host taps. The clock only decides when each round's last
 * clue comes, to land between 20 and 30 minutes, so a slow table leaves some squares unopened.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { type Undo, remember, takeBack } from '../../core/hosted';
import { type Ledger, credit, movePlayer, newLedger, roundDone, share as shareOut } from '../../core/ledger';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { draftedTeams } from '../../core/draft';
import { buzzer, byPhone, dealTeams, phonesAreTeams, withoutPhone } from '../../core/share';
import { type Theme, theme, themed } from '../../core/theme';
import { loadSeen, saveSeen } from '../oddone/seen';
import christmas from './christmas.json';
import newyear from './newyear.json';
import normal from './normal.json';

export interface Clue {
  q: string;
  a: string;
  /** Other wordings that count: the host sees them too. */
  also?: string[];
  /** Something to talk about, shown with the answer. */
  note?: string;
}

export interface Category {
  id: string;
  name: string;
  /** Fits a phone. */
  short: string;
  icon: string;
  /** clues[row] is every clue that can fill that square. */
  clues: Clue[][];
}

/** What the first board's squares are worth. Double Jeopardy's are worth twice that. */
export const VALUES = [100, 200, 300, 400, 500];
/** Categories on a board. Each theme has enough for both rounds, or more, dealt in a new order every game. */
export const COLUMNS = 6;

interface Raw {
  categories: Array<Omit<Category, 'clues'> & { clues: Record<string, Clue[]> }>;
  finals: Clue[];
}
const read = (raw: Raw) => ({ categories: raw.categories.map((c): Category => ({ ...c, clues: VALUES.map((v) => c.clues[String(v)]) })), finals: raw.finals });
export const CONTENT: Record<Theme, { categories: Category[]; finals: Clue[] }> = { normal: read(normal as unknown as Raw), christmas: read(christmas as unknown as Raw), newyear: read(newyear as unknown as Raw) };
const content = () => CONTENT[theme()];

const TEAM_NAMES = { normal: ['Red', 'Green', 'Blue'], christmas: ['Holly', 'Ivy', 'Frost'], newyear: ['Fizz', 'Sparkle', 'Midnight'] };
export const teamNames = (): string[] => themed(TEAM_NAMES);

const MIN = 60_000;
/** The first clue picked after this is the last on the first board. Clearing the board gets there sooner. */
export const ROUND_ONE_UNTIL_MS = 11.5 * MIN;
/** And after this, the last before the final. */
export const LAST_CLUE_AFTER_MS = 22.5 * MIN;
/** Daily Doubles hiding on each board. */
export const DAILY_DOUBLES = [1, 2];
/** Teams with less than this can still bet up to it, so nobody sits out the final. */
export const MIN_BET_LIMIT = 1000;
/** Shares of the most a team may bet. */
export const BETS = [0, 0.25, 0.5, 1];
/** The same on a Daily Double, where a team has to bet something. */
export const DAILY_BETS = [0.25, 0.5, 0.75, 1];
const SEEN = 'halls';

/** teams → rules → (pick → read → (buzz → answer)* → reveal)* → bet → final → finalReveal → over → done. A Daily Double goes pick → daily → read → answer → reveal. */
export type Phase = 'teams' | 'rules' | 'pick' | 'daily' | 'read' | 'buzz' | 'answer' | 'reveal' | 'bet' | 'final' | 'finalReveal' | 'over' | 'done';

interface Try {
  team: number;
  /** Who said it, when they buzzed on a phone. */
  key: string | null;
  right: boolean;
  /** What this answer did to the score. */
  change: number;
}

export interface HallsState {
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
  /** 0 for the first round, 1 for Double Jeopardy. */
  boardNo: number;
  /** When this board was dealt. */
  boardAt: number;
  /** This game's categories, both boards of them, as indexes in the order they'll be dealt. */
  deck: number[];
  /** board[column][row] is an index into that square's clues. */
  board: number[][];
  used: boolean[][];
  /** The clue in play, as [column, row]. */
  at: [number, number] | null;
  /** Squares with a Daily Double nobody has found yet. */
  daily: Array<[number, number]>;
  /** The clue in play is a Daily Double. `bet` is null until they've decided. */
  wager: { bet: number | null } | null;
  /** The last clue of this round. */
  lastClue: boolean;
  /** The team that picks. */
  control: number;
  /** Position in each team's rotation of whoever picks next. */
  next: number[];
  /** Whoever picks the clue. */
  picker: string | null;
  /** Whoever buzzed. No key when the host tapped a team instead. */
  buzz: { team: number; key: string | null } | null;
  tries: Try[];
  final: number;
  bets: Array<number | null>;
  /** The host's ruling on each team's last answer. */
  marks: Array<boolean | null>;
  undo: Undo | null;
  ledger: Ledger;
}

const MAX_TEAMS = 3;
/** Every team needs at least two people to have somebody to argue with. */
export const teamLimit = (players: number) => Math.min(MAX_TEAMS, Math.floor(players / 2));

const teamName = (s: HallsState, t: number): string => s.crews?.[t] ?? teamNames()[t];
const teamOf = (s: HallsState, k: string) => s.teams.findIndex((t) => t.includes(k));
/** The categories on the board now. */
export const columns = (s: HallsState): Category[] => s.deck.slice(s.boardNo * COLUMNS, (s.boardNo + 1) * COLUMNS).map((i) => content().categories[i]);
export const clueOf = (s: HallsState): Clue => columns(s)[s.at![0]].clues[s.at![1]][s.board[s.at![0]][s.at![1]]];
const worth = (s: HallsState): number[] => VALUES.map((v) => v * (s.boardNo + 1));
const finalClue = (s: HallsState): Clue => content().finals[s.final];
const cleared = (s: HallsState) => s.used.every((c) => c.every(Boolean));
/** The clue in play is the last on this board. */
const roundOver = (s: HallsState) => s.lastClue || cleared(s);
export const betLimit = (s: HallsState, t: number) => Math.max(MIN_BET_LIMIT, s.scores[t]);
/** Bets go up in tens so the scores stay tidy. */
const betFor = (s: HallsState, t: number, share: number) => Math.round((betLimit(s, t) * share) / 10) * 10;
/** On a Daily Double: up to everything they have, or the board's top value if that's more. */
const dailyBet = (s: HallsState, share: number) => Math.round((Math.max(worth(s)[VALUES.length - 1], s.scores[s.control]) * share) / 50) * 50;
const fixed = (s: HallsState) => !!s.crews || phonesAreTeams(s.seats, MAX_TEAMS);

/** Index of the clue this TV hasn't asked, or asked longest ago. */
function freshest(pool: Clue[], seen: string[], rand: () => number): number {
  const order = shuffle(pool.map((_, i) => i), rand);
  return order.sort((a, b) => seen.lastIndexOf(pool[a].q) - seen.lastIndexOf(pool[b].q))[0];
}

/**
 * Two boards of categories, in a random order. A theme with more than that brings out the ones this TV
 * hasn't played, or played longest ago.
 */
function dealDeck(categories: Category[], seen: string[], rand: () => number): number[] {
  const last = categories.map((c) => Math.max(...c.clues.flat().map((clue) => seen.lastIndexOf(clue.q))));
  const fresh = shuffle(categories.map((_, i) => i), rand).sort((a, b) => last[a] - last[b]);
  return shuffle(fresh.slice(0, 2 * COLUMNS), rand);
}

function dealBoard(s: HallsState, no: number, ctx: GameCtx): void {
  s.boardNo = no;
  s.boardAt = ctx.now;
  const seen = loadSeen(SEEN);
  s.board = columns(s).map((col) => col.clues.map((pool) => freshest(pool, seen, ctx.rand)));
  s.used = s.board.map((col) => col.map(() => false));
  // Never in the cheapest row, and never two in a column.
  s.daily = shuffle(s.board.map((_, c) => c), ctx.rand)
    .slice(0, DAILY_DOUBLES[no])
    .map((c) => [c, 1 + Math.floor(ctx.rand() * (VALUES.length - 1))]);
}

/**
 * The clock can end a round before anyone finds a Daily Double, and there should always be one. So when
 * it's running out (or half gone, with two to find), the next clue picked turns out to be it.
 */
function dailyDue(s: HallsState, ctx: GameCtx): boolean {
  const halfway = (s.boardAt + s.startedAt + LAST_CLUE_AFTER_MS) / 2;
  return s.daily.length > 0 && (s.lastClue || (s.daily.length > 1 && ctx.now >= halfway));
}

function markSeen(q: string): void {
  saveSeen([...loadSeen(SEEN).filter((x) => x !== q), q], SEEN);
}

/** Next player in a team's rotation, passing over phones that have dropped out. */
function takeNext(s: HallsState, t: number, active: string[]): string {
  const team = s.teams[t];
  const from = s.next[t];
  const skip = team.findIndex((_, i) => active.includes(team[(from + i) % team.length]));
  const at = (from + Math.max(0, skip)) % team.length;
  s.next[t] = (at + 1) % team.length;
  return team[at];
}

function enter(s: HallsState, phase: Phase, ctx: GameCtx, countdown = 0): void {
  s.phase = phase;
  s.step++;
  s.timer = countdown ? inputDeadline(countdown, ctx) : null;
}

function toPick(s: HallsState, ctx: GameCtx): void {
  s.at = null;
  s.tries = [];
  s.undo = null;
  s.picker = takeNext(s, s.control, ctx.active);
  const elapsed = ctx.now - s.startedAt;
  s.wager = null;
  s.lastClue = elapsed >= (s.boardNo ? LAST_CLUE_AFTER_MS : ROUND_ONE_UNTIL_MS);
  enter(s, 'pick', ctx);
}

function openClue(s: HallsState, c: number, r: number, ctx: GameCtx): boolean {
  if (s.phase !== 'pick' || s.used[c]?.[r] !== false) return false;
  s.at = [c, r];
  s.used[c][r] = true;
  markSeen(clueOf(s).q);
  const hidden = s.daily.findIndex(([x, y]) => x === c && y === r);
  if (hidden >= 0 || dailyDue(s, ctx)) {
    s.daily.splice(Math.max(0, hidden), 1);
    s.wager = { bet: null };
    enter(s, 'daily', ctx);
  } else {
    s.picker = null;
    enter(s, 'read', ctx);
  }
  return true;
}

function placeDaily(s: HallsState, share: number, ctx: GameCtx): boolean {
  if (s.phase !== 'daily' || !DAILY_BETS.includes(share)) return false;
  s.wager = { bet: dailyBet(s, share) };
  enter(s, 'read', ctx);
  return true;
}

/** One player is up, but they may not have a phone, so any phone on their team can do it for them. */
const mayPick = (s: HallsState, team: number): boolean => !!s.picker && team === s.control;

/** Teams that haven't had a go at this clue. */
const teamsLeft = (s: HallsState) => s.teams.map((_, t) => t).filter((t) => !s.tries.some((x) => x.team === t));

function toBuzz(s: HallsState, ctx: GameCtx): void {
  s.buzz = null;
  enter(s, 'buzz', ctx, 15_000);
}

function toReveal(s: HallsState, ctx: GameCtx): void {
  s.buzz = null;
  enter(s, 'reveal', ctx);
}

function buzzIn(s: HallsState, team: number, key: string | null, ctx: GameCtx): boolean {
  if (s.phase !== 'buzz' || !teamsLeft(s).includes(team)) return false;
  s.buzz = { team, key };
  enter(s, 'answer', ctx, 20_000);
  return true;
}

function change(s: HallsState, team: number, by: number): number {
  const before = s.scores[team];
  s.scores[team] = Math.max(0, before + by);
  shareOut(s.ledger, s.teams[team], s.scores[team] - before);
  return s.scores[team] - before;
}

/** The host has heard the answer. */
function rule(s: HallsState, right: boolean, ctx: GameCtx): boolean {
  if (s.phase !== 'answer' || !s.buzz) return false;
  const { team, key } = s.buzz;
  const value = s.wager?.bet ?? worth(s)[s.at![1]];
  remember(s, `${right ? 'right' : 'wrong'} for ${teamName(s, team)}`);
  const by = change(s, team, right ? value : s.wager ? -value : -value / 2);
  credit(s.ledger, key, by);
  s.tries.push({ team, key, right, change: by });
  if (right) s.control = team;
  // Nobody else may answer a Daily Double.
  if (right || s.wager || !teamsLeft(s).length) toReveal(s, ctx);
  else toBuzz(s, ctx);
  return true;
}

function placeBet(s: HallsState, team: number, share: number): boolean {
  if (s.phase !== 'bet' || !s.teams[team] || !BETS.includes(share)) return false;
  s.bets[team] = betFor(s, team, share);
  return true;
}

function toFinalReveal(s: HallsState, ctx: GameCtx): void {
  s.tries = s.teams.map((_, team) => {
    const right = s.marks[team] === true;
    return { team, key: null, right, change: change(s, team, right ? s.bets[team]! : -s.bets[team]!) };
  });
  enter(s, 'finalReveal', ctx);
}

/** The host taps Next (or presses it on the laptop). */
function advance(s: HallsState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return enter(s, 'rules', ctx);
    case 'rules':
      s.startedAt = ctx.now;
      s.control = Math.floor(ctx.rand() * s.teams.length);
      s.scores = s.teams.map(() => 0);
      s.next = s.teams.map(() => 0);
      s.bets = s.teams.map(() => null);
      s.marks = s.teams.map(() => null);
      return toPick(s, ctx);
    case 'pick': {
      // Nobody chose: take the cheapest square left.
      const row = VALUES.findIndex((_, r) => s.used.some((col) => !col[r]));
      return void openClue(s, s.used.findIndex((col) => !col[row]), row, ctx);
    }
    case 'daily':
      // Nobody said: half.
      return void placeDaily(s, 0.5, ctx);
    case 'read':
      if (!s.wager) return toBuzz(s, ctx);
      s.buzz = { team: s.control, key: s.picker };
      s.picker = null;
      return enter(s, 'answer', ctx, 20_000);
    case 'buzz':
      return toReveal(s, ctx);
    case 'answer':
      return void rule(s, false, ctx);
    case 'reveal':
      roundDone(s.ledger, s.teams.flat());
      if (!roundOver(s)) return toPick(s, ctx);
      if (s.boardNo === 0) {
        dealBoard(s, 1, ctx);
        // Whoever is behind picks first. A tie leaves it with the team that had it, if they're in it.
        const least = Math.min(...s.scores);
        if (s.scores[s.control] !== least) s.control = s.scores.indexOf(least);
        return toPick(s, ctx);
      }
      s.at = null;
      s.tries = [];
      s.wager = null;
      s.undo = null;
      return enter(s, 'bet', ctx, 45_000);
    case 'bet':
      s.bets = s.bets.map((b) => b ?? 0);
      markSeen(finalClue(s).q);
      return enter(s, 'final', ctx, 60_000);
    case 'final':
      return toFinalReveal(s, ctx);
    case 'finalReveal':
      roundDone(s.ledger, s.teams.flat());
      return enter(s, 'over', ctx);
    case 'over':
      s.phase = 'done';
  }
}

const dailyOptions = (s: HallsState) => DAILY_BETS.map((share) => ({ share, points: dailyBet(s, share) }));

function deal(s: HallsState, count: number, ctx: GameCtx): boolean {
  // The captains' draft or one phone per team has settled it.
  if (s.phase !== 'teams' || fixed(s) || !Number.isInteger(count) || count < 2 || count > teamLimit(s.seats.length)) return false;
  s.teams = dealTeams(s.seats, count, ctx.rand, ctx.phones);
  return true;
}

export const hallsLogic: GameLogic<HallsState> = {
  id: 'halls',
  get title() {
    return themed({ normal: 'Jeopardy', christmas: 'Christmas Jeopardy', newyear: 'New Year’s Jeopardy' });
  },
  get tagline() {
    return themed({ normal: 'The quiz.', christmas: 'Christmas quiz.', newyear: 'The quiz.' }) + ' Pick a clue, buzz in, beat the other teams.';
  },
  minPlayers: 4,
  maxPlayers: MAX_PLAYERS,
  hosted: true,

  setup(players, ctx) {
    const seen = loadSeen(SEEN);
    const drafted = draftedTeams(players, ctx.crews);
    const s: HallsState = {
      seats: players,
      startedAt: ctx.now,
      crews: drafted?.names ?? null,
      teams: drafted?.teams ?? dealTeams(players, phonesAreTeams(players, MAX_TEAMS) ? byPhone(players).length : teamLimit(players.length), ctx.rand, ctx.phones),
      scores: [],
      phase: 'teams',
      step: 0,
      timer: null,
      boardNo: 0,
      boardAt: ctx.now,
      deck: dealDeck(content().categories, seen, ctx.rand),
      board: [],
      used: [],
      at: null,
      daily: [],
      wager: null,
      lastClue: false,
      control: 0,
      next: [],
      picker: null,
      buzz: null,
      tries: [],
      final: freshest(content().finals, seen, ctx.rand),
      bets: [],
      marks: [],
      undo: null,
      ledger: newLedger(),
    };
    dealBoard(s, 0, ctx);
    return s;
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; step?: number; c?: number; r?: number; n?: number };
    const team = teamOf(s, who.key);
    if (team < 0 || who.role !== 'player' || d.step !== s.step) return false;
    if (d.t === 'pick') return mayPick(s, team) && openClue(s, Number(d.c), Number(d.r), ctx);
    if (d.t === 'daily') return mayPick(s, team) && placeDaily(s, Number(d.n), ctx);
    if (d.t === 'buzz') return buzzIn(s, team, buzzer(s.teams[team], who.key, ctx), ctx);
    if (d.t === 'bet') return placeBet(s, team, Number(d.n));
    return false;
  },

  // Only the host moves the game on.
  tick: () => false,

  skip: advance,

  host: {
    step: 50,
    judging: (s) => s.phase === 'answer' || (s.phase === 'final' && s.marks.includes(null)),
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
      const [what, a, b] = id.split(':');
      switch (what) {
        case 'shuffle':
          return deal(s, s.teams.length, ctx);
        case 'teams':
          return deal(s, Number(a), ctx);
        case 'pick':
          return openClue(s, Number(a), Number(b), ctx);
        case 'buzz':
          return buzzIn(s, Number(a), null, ctx);
        case 'who':
          // The host tapped a team, and now says who's answering (or the wrong name buzzed).
          if (s.phase !== 'answer' || !s.teams[s.buzz!.team].includes(a)) return false;
          s.buzz!.key = a;
          return true;
        case 'right':
        case 'wrong':
          return rule(s, what === 'right', ctx);
        case 'reopen':
          // Somebody leant on the buzzer.
          return s.phase === 'answer' && !s.wager && (toBuzz(s, ctx), true);
        case 'bet':
          return placeBet(s, Number(a), Number(b));
        case 'daily':
          return placeDaily(s, Number(a), ctx);
        case 'mark':
          if (s.phase !== 'final' || !s.teams[Number(a)]) return false;
          s.marks[Number(a)] = b === '1';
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
      if (s.buzz?.key === seat.key) s.buzz.key = null;
      return null;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    return Object.fromEntries(s.teams.flatMap((team, t) => team.map((k) => [k, s.scores[t] ?? 0])));
  },

  publicState(s, ctx) {
    // They bet on a Daily Double before anyone sees it.
    const clue = s.phase === 'daily' ? null : s.at ? clueOf(s) : s.phase === 'final' || s.phase === 'finalReveal' ? finalClue(s) : null;
    const told = s.phase === 'reveal' || s.phase === 'finalReveal';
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
      boardNo: s.boardNo,
      columns: columns(s).map(({ name, short, icon }) => ({ name, short, icon })),
      values: worth(s),
      used: s.used,
      at: s.at,
      lastClue: s.lastClue,
      control: s.control,
      picker: s.picker,
      wager: s.wager,
      buzz: s.buzz,
      clue: clue?.q ?? null,
      answer: told ? clue!.a : null,
      note: told ? (clue!.note ?? null) : null,
      tries: s.tries,
      ready: s.bets.map((b) => b !== null),
      bets: s.phase === 'finalReveal' ? s.bets : null,
    };
  },

  privateState(s, who, ctx) {
    if (who.role === 'host') {
      const clue = s.phase === 'daily' ? null : s.at ? clueOf(s) : s.phase === 'final' ? finalClue(s) : null;
      return {
        answer: clue?.a ?? null,
        also: clue?.also ?? [],
        note: clue?.note ?? null,
        marks: s.marks,
        bets: s.phase === 'bet' ? s.teams.map((_, t) => BETS.map((share) => ({ share, points: betFor(s, t, share), on: s.bets[t] === betFor(s, t, share) }))) : null,
        daily: s.phase === 'daily' ? dailyOptions(s) : null,
        /** What comes after this clue. */
        then: !roundOver(s) ? 'clue' : s.boardNo ? 'final' : 'double',
        noPhone: withoutPhone(s.teams, ctx),
        undo: s.undo?.label ?? null,
      };
    }
    const team = teamOf(s, who.key);
    if (team < 0) return { team: null };
    return {
      team,
      bet: s.bets[team] ?? null,
      daily: s.phase === 'daily' && team === s.control ? dailyOptions(s) : null,
      options: s.phase === 'bet' ? BETS.map((share) => ({ share, points: betFor(s, team, share) })) : null,
    };
  },
};
