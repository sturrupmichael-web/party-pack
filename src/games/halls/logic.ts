/**
 * Christmas Jeopardy: a Christmas quiz for two or three teams. Six categories of
 * five clues, worth 100 to 500. The team in control picks a clue, everyone
 * reads it, then the buzzers open. Whoever buzzes types their team's answer: right
 * scores the clue, wrong costs half and lets the other teams buzz. At the end
 * every team bets on one last clue.
 *
 * Typed answers are matched generously, but people word things in ways no list
 * covers. So while the answer is up, the other teams can overrule a miss from
 * their phones ("Give it to them").
 *
 * The game runs by the clock to land between 20 and 30 minutes: a table that
 * clears the board early gets a fresh one, and a slow one goes to the last
 * clue with a few still up.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { displayMs, inputDeadline } from '../../core/game';
import { censor } from '../../core/profanity';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { byPhone, crowdMs, dealTeams, handMs, passMs, phonesAreTeams } from '../../core/share';
import { findAnswer } from '../majority/match';
import { loadSeen, saveSeen } from '../oddone/seen';
import content from './content.json';

export interface Clue {
  q: string;
  a: string;
  /** Other wordings that count. */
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
export const ANSWER_MAX = 50;
const SEEN = 'halls';

/**
 * teams → (pick → read → buzz → [answer → (miss → buzz)] → reveal)* → bet → final → finalReveal → over → done
 */
export type Phase = 'teams' | 'pick' | 'read' | 'buzz' | 'answer' | 'miss' | 'reveal' | 'bet' | 'final' | 'finalReveal' | 'over' | 'done';

interface Try {
  team: number;
  key: string;
  /** As typed, or null if time ran out. publicState stars out swearing when the filter is on. */
  text: string | null;
  right: boolean;
  /** What this answer did to the score. */
  change: number;
  /** Players on other teams who say it should count. */
  grants: string[];
  granted: boolean;
}

export interface HallsState {
  seats: Seat[];
  startedAt: number;
  teams: string[][];
  scores: number[];
  phase: Phase;
  /** Goes up at every new step, so a late message can't land on the next one. */
  step: number;
  stepEnds: number;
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
  /** Position in each team's rotation of whoever picks, bets or writes next. */
  next: number[];
  /** Whoever must act now: the picker, the buzzer, or one player per team in the final. */
  up: string[];
  tries: Try[];
  final: number;
  bets: Array<number | null>;
}

const MAX_TEAMS = TEAM_NAMES.length;
/** Every team needs at least two people to have somebody to argue with. */
export const teamLimit = (players: number) => Math.min(MAX_TEAMS, Math.floor(players / 2));

const teamOf = (s: HallsState, k: string) => s.teams.findIndex((t) => t.includes(k));
export const clueOf = (s: HallsState): Clue => CLUES[s.at![0]][s.at![1]][s.board[s.at![0]][s.at![1]]];
const cleared = (s: HallsState) => s.used.every((c) => c.every(Boolean));
const inFinal = (s: HallsState) => s.phase === 'bet' || s.phase === 'final' || s.phase === 'finalReveal';
export const betLimit = (s: HallsState, t: number) => Math.max(MIN_BET_LIMIT, s.scores[t]);
/** Bets go up in tens so the scores stay tidy. */
const betFor = (s: HallsState, t: number, share: number) => Math.round((betLimit(s, t) * share) / 10) * 10;

/** People answer the way the big quiz shows do, so "What is a…" is allowed but never needed. */
export function isRight(clue: Clue, text: string): boolean {
  const bare = text.replace(/^\s*(what|who|where)(\s+(is|are|was|were)|['’]?s)\s+/i, '');
  return findAnswer([{ text: clue.a, also: clue.also ?? [] }], bare) !== null;
}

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

function enter(s: HallsState, phase: Phase, ctx: GameCtx, o: { input?: number; show?: number }): void {
  s.phase = phase;
  s.step++;
  s.timer = o.input ? inputDeadline(o.input, ctx) : null;
  s.stepEnds = o.show ? ctx.now + displayMs(o.show, ctx) : 0;
}

/** Time to read a clue out loud before the buzzers open. */
export const readMs = (q: string) => 2500 + q.length * 50;

function toPick(s: HallsState, ctx: GameCtx): void {
  s.at = null;
  s.tries = [];
  s.up = [takeNext(s, s.control, ctx.active)];
  const elapsed = ctx.now - s.startedAt;
  s.lastClue = elapsed >= (s.boardNo ? LAST_CLUE_AFTER_FRESH_MS : LAST_CLUE_AFTER_MS);
  enter(s, 'pick', ctx, { input: 20_000 + handMs(s.seats, s.up[0], 5000) });
}

function openClue(s: HallsState, c: number, r: number, ctx: GameCtx): void {
  s.at = [c, r];
  s.used[c][r] = true;
  s.up = [];
  markSeen(clueOf(s).q);
  enter(s, 'read', ctx, { show: readMs(clueOf(s).q) });
}

/** Teams that haven't had a go at this clue. */
const teamsLeft = (s: HallsState) => s.teams.map((_, t) => t).filter((t) => !s.tries.some((x) => x.team === t));

function toBuzz(s: HallsState, ctx: GameCtx): void {
  s.up = [];
  enter(s, 'buzz', ctx, { input: s.tries.length ? 12_000 : 15_000 });
}

function toReveal(s: HallsState, ctx: GameCtx): void {
  s.up = [];
  const slow = clueOf(s).note || s.tries.some((t) => !t.right);
  enter(s, 'reveal', ctx, { show: slow ? 12_000 : 8000 });
}

function change(s: HallsState, team: number, by: number): number {
  const before = s.scores[team];
  s.scores[team] = Math.max(0, before + by);
  return s.scores[team] - before;
}

function answer(s: HallsState, text: string | null, ctx: GameCtx): void {
  const key = s.up[0];
  const team = teamOf(s, key);
  const value = VALUES[s.at![1]];
  const right = text !== null && isRight(clueOf(s), text);
  s.tries.push({ team, key, text, right, change: change(s, team, right ? value : -value / 2), grants: [], granted: false });
  if (right) s.control = team;
  if (right || !teamsLeft(s).length) return toReveal(s, ctx);
  s.up = [];
  enter(s, 'miss', ctx, { show: 3000 });
}

/** The other teams overruled a miss: put back what it cost and pay it in full. */
function grant(s: HallsState, t: Try): void {
  t.granted = true;
  const worth = s.phase === 'finalReveal' ? (s.bets[t.team] ?? 0) : VALUES[s.at![1]];
  s.scores[t.team] += worth - t.change;
  t.change = worth;
  if (s.phase === 'reveal' && !s.tries.some((x) => x.right)) s.control = t.team;
}

/** The host says a counted answer was wrong after all: it costs what a miss does. */
function deny(s: HallsState, t: Try): void {
  const cost = s.phase === 'finalReveal' ? (s.bets[t.team] ?? 0) : VALUES[s.at![1]] / 2;
  s.scores[t.team] = Math.max(0, s.scores[t.team] - t.change);
  t.change = change(s, t.team, -cost);
  t.right = t.granted = false;
}

function toBet(s: HallsState, ctx: GameCtx): void {
  s.at = null;
  s.tries = [];
  s.up = s.teams.map((_, t) => takeNext(s, t, ctx.active));
  enter(s, 'bet', ctx, { input: 30_000 + passMs(s.seats, s.up, 15_000) });
}

function toFinal(s: HallsState, ctx: GameCtx): void {
  s.bets = s.bets.map((b) => b ?? 0);
  s.up = s.teams.map((_, t) => takeNext(s, t, ctx.active));
  markSeen(FINALS[s.final].q);
  enter(s, 'final', ctx, { input: 60_000 + passMs(s.seats, s.up, 45_000) });
}

function toFinalReveal(s: HallsState, ctx: GameCtx): void {
  s.teams.forEach((_, team) => {
    let t = s.tries.find((x) => x.team === team);
    if (!t) s.tries.push((t = { team, key: s.up[team], text: null, right: false, change: 0, grants: [], granted: false }));
    t.change = change(s, team, t.right ? s.bets[team]! : -s.bets[team]!);
  });
  s.tries.sort((a, b) => a.team - b.team);
  s.up = [];
  enter(s, 'finalReveal', ctx, { show: 18_000 });
}

/** End the current step and go to the one after it. Skip lands here too. */
function advance(s: HallsState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      s.startedAt = ctx.now;
      s.control = Math.floor(ctx.rand() * s.teams.length);
      s.scores = s.teams.map(() => 0);
      s.next = s.teams.map(() => 0);
      s.bets = s.teams.map(() => null);
      return toPick(s, ctx);
    case 'pick': {
      // Nobody chose: take the cheapest square left.
      const row = VALUES.findIndex((_, r) => s.used.some((col) => !col[r]));
      return openClue(s, s.used.findIndex((col) => !col[row]), row, ctx);
    }
    case 'read':
    case 'miss':
      return toBuzz(s, ctx);
    case 'buzz':
      return toReveal(s, ctx);
    case 'answer':
      return answer(s, null, ctx);
    case 'reveal':
      if (s.lastClue) return toBet(s, ctx);
      if (cleared(s)) {
        if (ctx.now - s.startedAt >= FRESH_BOARD_BEFORE_MS) return toBet(s, ctx);
        s.boardNo++;
        dealBoard(s, ctx);
      }
      return toPick(s, ctx);
    case 'bet':
      return toFinal(s, ctx);
    case 'final':
      return toFinalReveal(s, ctx);
    case 'finalReveal':
      return enter(s, 'over', ctx, { show: 14_000 });
    case 'over':
      s.phase = 'done';
  }
}

const INPUT_PHASES: Phase[] = ['pick', 'buzz', 'answer', 'bet', 'final'];

/** The final waits for every team that still has somebody here. */
function finalDone(s: HallsState, active: string[]): boolean {
  return s.teams.every((team, t) => {
    const done = s.phase === 'bet' ? s.bets[t] !== null : s.tries.some((x) => x.team === t);
    return done || !team.some((k) => active.includes(k));
  });
}

/** Hand over from anyone who dropped out to a team mate who's here. */
function replaceGone(s: HallsState, active: string[]): boolean {
  let changed = false;
  s.up = s.up.map((k) => {
    const t = teamOf(s, k);
    if (active.includes(k) || !s.teams[t].some((x) => active.includes(x))) return k;
    changed = true;
    return takeNext(s, t, active);
  });
  return changed;
}

export const hallsLogic: GameLogic<HallsState> = {
  id: 'halls',
  title: 'Christmas Jeopardy',
  tagline: 'Christmas quiz. Pick a clue, buzz in, beat the other teams.',
  minPlayers: 4,
  maxPlayers: MAX_PLAYERS,

  setup(players, ctx) {
    const seen = loadSeen(SEEN);
    const s: HallsState = {
      seats: players,
      startedAt: ctx.now,
      teams: dealTeams(players, phonesAreTeams(players, MAX_TEAMS) ? byPhone(players).length : teamLimit(players.length), ctx.rand),
      scores: [],
      phase: 'teams',
      step: 0,
      stepEnds: 0,
      timer: null,
      boardNo: 0,
      board: [],
      used: [],
      at: null,
      lastClue: false,
      control: 0,
      next: [],
      up: [],
      tries: [],
      final: freshest(FINALS, seen, ctx.rand),
      bets: [],
    };
    dealBoard(s, ctx);
    enter(s, 'teams', ctx, { show: 30_000 + crowdMs(players.length) });
    return s;
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; step?: number; c?: number; r?: number; n?: number; text?: unknown; team?: number };
    const team = teamOf(s, who.key);
    if (team < 0 || who.role !== 'player' || d.step !== s.step) return false;
    const isUp = s.up.includes(who.key);
    const text = String(d.text ?? '').replace(/\s+/g, ' ').trim().slice(0, ANSWER_MAX);

    if (s.phase === 'teams') {
      // Only the VIP's phone shows these buttons.
      if (d.t === 'go') return advance(s, ctx), true;
      const count = d.t === 'shuffle' ? s.teams.length : d.t === 'teams' ? Number(d.n) : 0;
      // One phone per team: the phones settle it.
      if (phonesAreTeams(s.seats, MAX_TEAMS)) return false;
      if (!Number.isInteger(count) || count < 2 || count > teamLimit(s.seats.length)) return false;
      s.teams = dealTeams(s.seats, count, ctx.rand);
      // Give people time to find their new team.
      s.stepEnds = Math.max(s.stepEnds, ctx.now + 15_000);
      return true;
    }
    if (d.t === 'pick' && s.phase === 'pick' && isUp) {
      const [c, r] = [Number(d.c), Number(d.r)];
      if (s.used[c]?.[r] !== false) return false;
      openClue(s, c, r, ctx);
      return true;
    }
    if (d.t === 'buzz' && s.phase === 'buzz' && teamsLeft(s).includes(team)) {
      s.up = [who.key];
      enter(s, 'answer', ctx, { input: 30_000 + handMs(s.seats, who.key, 5000) });
      return true;
    }
    if (d.t === 'answer' && s.phase === 'answer' && isUp && text) {
      answer(s, text, ctx);
      return true;
    }
    if (d.t === 'bet' && s.phase === 'bet' && isUp && s.bets[team] === null && BETS.includes(Number(d.n))) {
      s.bets[team] = betFor(s, team, Number(d.n));
      if (finalDone(s, ctx.active)) advance(s, ctx);
      return true;
    }
    if (d.t === 'answer' && s.phase === 'final' && isUp && text && !s.tries.some((t) => t.team === team)) {
      s.tries.push({ team, key: who.key, text, right: isRight(FINALS[s.final], text), change: 0, grants: [], granted: false });
      if (finalDone(s, ctx.active)) advance(s, ctx);
      return true;
    }
    if (d.t === 'grant' && (s.phase === 'reveal' || s.phase === 'finalReveal')) {
      const t = s.tries.find((x) => x.team === d.team);
      if (!t || t.right || t.granted || t.team === team || t.grants.includes(who.key)) return false;
      t.grants.push(who.key);
      const others = s.teams.flat().filter((k) => teamOf(s, k) !== t.team && ctx.active.includes(k)).length;
      if (t.grants.length * 2 > others) grant(s, t);
      return true;
    }
    return false;
  },

  tick(s, ctx) {
    if (s.phase === 'done') return false;
    if (!INPUT_PHASES.includes(s.phase)) {
      if (ctx.now < s.stepEnds) return false;
      advance(s, ctx);
      return true;
    }
    if (s.timer && ctx.now >= s.timer.endsAt) return advance(s, ctx), true;
    if ((s.phase === 'bet' || s.phase === 'final') && ctx.active.length && finalDone(s, ctx.active)) return advance(s, ctx), true;
    return replaceGone(s, ctx.active);
  },

  skip: advance,

  host: {
    step: 50,
    scores: (s) => (s.phase === 'teams' ? [] : s.teams.map((_, t) => ({ id: String(t), name: TEAM_NAMES[t], score: s.scores[t] }))),
    adjust(s, id, by) {
      if (s.scores[Number(id)] !== undefined) change(s, Number(id), by);
    },
    actions(s) {
      if (s.phase === 'teams') return phonesAreTeams(s.seats, MAX_TEAMS) ? [] : [{ id: 'shuffle', label: '🔀 Shuffle teams' }];
      if (s.phase !== 'reveal' && s.phase !== 'finalReveal') return [];
      return s.tries
        .filter((t) => t.text)
        .map((t) => (t.right || t.granted ? { id: `no${t.team}`, label: `✗ ${TEAM_NAMES[t.team]} was wrong` } : { id: `ok${t.team}`, label: `✓ Allow ${TEAM_NAMES[t.team]}` }));
    },
    act(s, id, ctx) {
      if (s.phase === 'teams') {
        if (id !== 'shuffle' || phonesAreTeams(s.seats, MAX_TEAMS)) return false;
        s.teams = dealTeams(s.seats, s.teams.length, ctx.rand);
        s.stepEnds = Math.max(s.stepEnds, ctx.now + 15_000);
        return true;
      }
      const t = s.phase === 'reveal' || s.phase === 'finalReveal' ? s.tries.find((x) => x.text && String(x.team) === id.slice(2)) : undefined;
      const counted = !!t && (t.right || t.granted);
      if (!t || counted !== id.startsWith('no')) return false;
      if (counted) deny(s, t);
      else grant(s, t);
      // Leave time to read the ruling, and to change it back.
      s.stepEnds = Math.max(s.stepEnds, ctx.now + 6000);
      return true;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    return Object.fromEntries(s.teams.flatMap((team, t) => team.map((k) => [k, s.scores[t]])));
  },

  publicState(s, ctx) {
    const clue = s.at ? clueOf(s) : s.phase === 'final' || s.phase === 'finalReveal' ? FINALS[s.final] : null;
    const told = s.phase === 'reveal' || s.phase === 'finalReveal';
    const clean = (t: string | null) => (t && ctx.filter ? censor(t) : t);
    return {
      phase: s.phase,
      step: s.step,
      timer: s.timer,
      teams: s.teams,
      teamLimit: teamLimit(s.seats.length),
      /** One phone per team, so there's nothing to shuffle. */
      fixed: phonesAreTeams(s.seats, MAX_TEAMS),
      scores: s.scores,
      boardNo: s.boardNo,
      used: s.used,
      at: s.at,
      lastClue: s.lastClue,
      control: s.control,
      up: s.up,
      clue: clue?.q ?? null,
      answer: told ? clue!.a : null,
      note: told ? (clue!.note ?? null) : null,
      // Final answers stay secret until every team is in.
      tries: s.phase === 'final' ? [] : s.tries.map((t) => ({ ...t, text: clean(t.text) })),
      ready: s.teams.map((_, t) => (s.phase === 'bet' ? s.bets[t] !== null : s.tries.some((x) => x.team === t))),
      bets: s.phase === 'finalReveal' ? s.bets : null,
    };
  },

  privateState(s, who, ctx) {
    const team = teamOf(s, who.key);
    if (team < 0) return { team: null };
    const mine = s.phase === 'final' ? s.tries.find((t) => t.team === team)?.text : null;
    return {
      team,
      up: s.up.includes(who.key),
      bet: inFinal(s) ? s.bets[team] : null,
      options: s.phase === 'bet' ? BETS.map((share) => ({ share, points: betFor(s, team, share) })) : null,
      sent: mine && ctx.filter ? censor(mine) : (mine ?? null),
    };
  },
};
