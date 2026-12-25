/**
 * Christmas Jeopardy: a Christmas quiz for two or three teams, run by a host.
 * Six categories of five clues, worth 100 to 500. The team in control picks a
 * clue, the host reads it out and opens the buzzers. Whoever buzzes says the
 * answer out loud and the host, who can see it, says right or wrong: right
 * scores the clue, wrong costs half and lets the other teams buzz. At the end
 * every team bets on one last clue and writes its answer on paper.
 *
 * Nothing moves on until the host taps. The clock only decides when the last
 * clue comes, to land between 20 and 30 minutes: a table that clears the board
 * early gets a fresh one, and a slow one goes to the last clue with a few still up.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { type Undo, remember, takeBack } from '../../core/hosted';
import { type Ledger, credit, movePlayer, newLedger, roundDone, share as shareOut } from '../../core/ledger';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { draftedTeams } from '../../core/draft';
import { byPhone, dealTeams, phonesAreTeams } from '../../core/share';
import { loadSeen, saveSeen } from '../oddone/seen';
import content from './content.json';

export interface Clue {
  q: string;
  a: string;
  /** Other wordings that count: the host sees them too. */
  also?: string[];
  /** Something to talk about, shown with the answer. */
  note?: string;
}

export const VALUES = [100, 200, 300, 400, 500];
export const CATEGORIES = content.categories.map(({ id, name, short, icon }) => ({ id, name, short, icon }));
/** CLUES[category][row] is every clue that can fill that square. */
export const CLUES: Clue[][][] = content.categories.map((c) => VALUES.map((v) => (c.clues as Record<string, Clue[]>)[String(v)]));
export const FINALS = content.finals as Clue[];
export const TEAM_NAMES = ['Holly', 'Ivy', 'Frost'] as const;

const MIN = 60_000;
/** Clearing the board before this deals a fresh one. */
export const FRESH_BOARD_BEFORE_MS = 18.5 * MIN;
/** The first clue picked after this is the last before the final: on the first board, and on a fresh one. */
export const LAST_CLUE_AFTER_MS = 22 * MIN;
export const LAST_CLUE_AFTER_FRESH_MS = 20 * MIN;
/** Teams with less than this can still bet up to it, so nobody sits out the final. */
export const MIN_BET_LIMIT = 1000;
/** Shares of the most a team may bet. */
export const BETS = [0, 0.25, 0.5, 1];
const SEEN = 'halls';

/** teams → rules → (pick → read → (buzz → answer)* → reveal)* → bet → final → finalReveal → over → done */
export type Phase = 'teams' | 'rules' | 'pick' | 'read' | 'buzz' | 'answer' | 'reveal' | 'bet' | 'final' | 'finalReveal' | 'over' | 'done';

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
  /** Which board this is, from 0. */
  boardNo: number;
  /** board[category][row] is an index into CLUES[category][row]. */
  board: number[][];
  used: boolean[][];
  /** The clue in play, as [category, row]. */
  at: [number, number] | null;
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

const MAX_TEAMS = TEAM_NAMES.length;
/** Every team needs at least two people to have somebody to argue with. */
export const teamLimit = (players: number) => Math.min(MAX_TEAMS, Math.floor(players / 2));

const teamName = (s: HallsState, t: number): string => s.crews?.[t] ?? TEAM_NAMES[t];
const teamOf = (s: HallsState, k: string) => s.teams.findIndex((t) => t.includes(k));
export const clueOf = (s: HallsState): Clue => CLUES[s.at![0]][s.at![1]][s.board[s.at![0]][s.at![1]]];
const cleared = (s: HallsState) => s.used.every((c) => c.every(Boolean));
export const betLimit = (s: HallsState, t: number) => Math.max(MIN_BET_LIMIT, s.scores[t]);
/** Bets go up in tens so the scores stay tidy. */
const betFor = (s: HallsState, t: number, share: number) => Math.round((betLimit(s, t) * share) / 10) * 10;
const fixed = (s: HallsState) => !!s.crews || phonesAreTeams(s.seats, MAX_TEAMS);

/** Index of the clue this TV hasn't asked, or asked longest ago. */
function freshest(pool: Clue[], seen: string[], rand: () => number): number {
  const order = shuffle(pool.map((_, i) => i), rand);
  return order.sort((a, b) => seen.lastIndexOf(pool[a].q) - seen.lastIndexOf(pool[b].q))[0];
}

function dealBoard(s: HallsState, ctx: GameCtx): void {
  // A clue left out of `seen` because storage is blocked could come straight back, so add the last board.
  const last = s.board.flatMap((col, c) => col.map((i, r) => CLUES[c][r][i].q));
  const seen = [...loadSeen(SEEN), ...last];
  s.board = CLUES.map((col) => col.map((pool) => freshest(pool, seen, ctx.rand)));
  s.used = CLUES.map((col) => col.map(() => false));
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
  s.lastClue = elapsed >= (s.boardNo ? LAST_CLUE_AFTER_FRESH_MS : LAST_CLUE_AFTER_MS);
  enter(s, 'pick', ctx);
}

function openClue(s: HallsState, c: number, r: number, ctx: GameCtx): boolean {
  if (s.phase !== 'pick' || s.used[c]?.[r] !== false) return false;
  s.at = [c, r];
  s.used[c][r] = true;
  s.picker = null;
  markSeen(clueOf(s).q);
  enter(s, 'read', ctx);
  return true;
}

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
  const value = VALUES[s.at![1]];
  remember(s, `${right ? 'right' : 'wrong'} for ${teamName(s, team)}`);
  const by = change(s, team, right ? value : -value / 2);
  credit(s.ledger, key, by);
  s.tries.push({ team, key, right, change: by });
  if (right) s.control = team;
  if (right || !teamsLeft(s).length) toReveal(s, ctx);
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
    case 'read':
      return toBuzz(s, ctx);
    case 'buzz':
      return toReveal(s, ctx);
    case 'answer':
      return void rule(s, false, ctx);
    case 'reveal':
      roundDone(s.ledger, s.teams.flat());
      if (cleared(s) && !s.lastClue && ctx.now - s.startedAt < FRESH_BOARD_BEFORE_MS) {
        s.boardNo++;
        dealBoard(s, ctx);
      } else if (s.lastClue || cleared(s)) {
        s.at = null;
        s.tries = [];
        s.undo = null;
        return enter(s, 'bet', ctx, 45_000);
      }
      return toPick(s, ctx);
    case 'bet':
      s.bets = s.bets.map((b) => b ?? 0);
      markSeen(FINALS[s.final].q);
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

function deal(s: HallsState, count: number, ctx: GameCtx): boolean {
  // The captains' draft or one phone per team has settled it.
  if (s.phase !== 'teams' || fixed(s) || !Number.isInteger(count) || count < 2 || count > teamLimit(s.seats.length)) return false;
  s.teams = dealTeams(s.seats, count, ctx.rand);
  return true;
}

export const hallsLogic: GameLogic<HallsState> = {
  id: 'halls',
  title: 'Christmas Jeopardy',
  tagline: 'Christmas quiz. Pick a clue, buzz in, beat the other teams.',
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
      teams: drafted?.teams ?? dealTeams(players, phonesAreTeams(players, MAX_TEAMS) ? byPhone(players).length : teamLimit(players.length), ctx.rand),
      scores: [],
      phase: 'teams',
      step: 0,
      timer: null,
      boardNo: 0,
      board: [],
      used: [],
      at: null,
      lastClue: false,
      control: 0,
      next: [],
      picker: null,
      buzz: null,
      tries: [],
      final: freshest(FINALS, seen, ctx.rand),
      bets: [],
      marks: [],
      undo: null,
      ledger: newLedger(),
    };
    dealBoard(s, ctx);
    return s;
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; step?: number; c?: number; r?: number; n?: number };
    const team = teamOf(s, who.key);
    if (team < 0 || who.role !== 'player' || d.step !== s.step) return false;
    if (d.t === 'pick') return s.picker === who.key && openClue(s, Number(d.c), Number(d.r), ctx);
    if (d.t === 'buzz') return buzzIn(s, team, who.key, ctx);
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
          return s.phase === 'answer' && (toBuzz(s, ctx), true);
        case 'bet':
          return placeBet(s, Number(a), Number(b));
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

  publicState(s) {
    const clue = s.at ? clueOf(s) : s.phase === 'final' || s.phase === 'finalReveal' ? FINALS[s.final] : null;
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
      used: s.used,
      at: s.at,
      lastClue: s.lastClue,
      control: s.control,
      picker: s.picker,
      buzz: s.buzz,
      clue: clue?.q ?? null,
      answer: told ? clue!.a : null,
      note: told ? (clue!.note ?? null) : null,
      tries: s.tries,
      ready: s.bets.map((b) => b !== null),
      bets: s.phase === 'finalReveal' ? s.bets : null,
    };
  },

  privateState(s, who) {
    if (who.role === 'host') {
      const clue = s.at ? clueOf(s) : s.phase === 'final' ? FINALS[s.final] : null;
      return {
        answer: clue?.a ?? null,
        also: clue?.also ?? [],
        note: clue?.note ?? null,
        marks: s.marks,
        bets: s.phase === 'bet' ? s.teams.map((_, t) => BETS.map((share) => ({ share, points: betFor(s, t, share), on: s.bets[t] === betFor(s, t, share) }))) : null,
        /** The board is done, one way or another. */
        ending: s.lastClue || (cleared(s) && s.phase === 'reveal'),
        undo: s.undo?.label ?? null,
      };
    }
    const team = teamOf(s, who.key);
    if (team < 0) return { team: null };
    return {
      team,
      bet: s.bets[team] ?? null,
      options: s.phase === 'bet' ? BETS.map((share) => ({ share, points: betFor(s, team, share) })) : null,
    };
  },
};
