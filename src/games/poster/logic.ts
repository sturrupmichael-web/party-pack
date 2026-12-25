/**
 * Pictionary: draw-and-guess on real paper with a real marker. Only one phone
 * is used. The names are typed in on it, then it's passed to whoever is drawing:
 * it shows them three secret topics (worth 100, 200 or 300), they pick one, start
 * the clock and draw on the poster board while everyone else shouts guesses. The
 * drawer taps who got it first; that player and the drawer both score. The TV
 * keeps the clock and the scoreboard, and never gets the topic until the round
 * is over.
 *
 * So the players here are typed-in names, not seats in the room. Anyone whose
 * name matches a seat also gets their points on the pack's running scoreboard.
 *
 * Everyone draws the same number of times. After each lap (everyone has drawn
 * once) the game plays another only if that lands it closer to TARGET_MS.
 *
 * With a crowd (or by choice) it's a team game: two or three teams take turns
 * to send up an artist. Their own team has the first OPEN_AT share of the clock
 * to itself, then anyone can steal. The points go to the team that gets it.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { censor } from '../../core/profanity';
import { shuffle } from '../../core/rng';
import { MAX_PLAYERS, cleanName } from '../../core/room';
import { CREW_NAMES, CROWD, dealCrews, phoneOf } from '../../core/share';
import { loadSeen, saveSeen } from '../oddone/seen';
import content from './content.json';

export interface Topic {
  text: string;
  kind: string;
  pts: number;
}

const LEVELS: Array<[Record<string, string[]>, number]> = [
  [content.easy, 100],
  [content.medium, 200],
  [content.hard, 300],
];
/** One list per level, easiest first. */
export const TOPICS: Topic[][] = LEVELS.map(([kinds, pts]) => Object.entries(kinds).flatMap(([kind, list]) => list.map((text) => ({ text, kind, pts }))));

export const MIN_NAMES = 3;
export const MAX_NAMES = MAX_PLAYERS;
/** With more names than this it's always teams. Below it, teams are a choice. */
export const MAX_SOLO = 10;
export const MIN_TEAM_NAMES = 4;
export const DRAW_MS = 90_000;
export const TARGET_MS = 25 * 60_000;
/** In a team game the artist's team guesses alone for this share of a shorter clock, then it's open to all. */
export const TEAM_DRAW_MS = 75_000;
export const OPEN_AT = 0.6;
/** Everyone on a team gets to draw, unless that would run past this. */
const LATEST_MS = 30 * 60_000;

/** pick → ready → draw → (call, if time ran out) → result, then the next drawer. */
type Phase = 'names' | 'teams' | 'pick' | 'ready' | 'draw' | 'call' | 'result' | 'final' | 'done';

export interface Round {
  /** Index into names. */
  drawer: number;
  topic: Topic;
  /** Who got it (a team in a team game, or else an index into names), or null for nobody. */
  winner: number | null;
}

export interface PosterState {
  /** The one phone that runs the game. */
  phone: string;
  seats: Seat[];
  names: string[];
  /** Play in teams. Null until somebody chooses: then it goes by how many names there are. */
  wantTeams: boolean | null;
  /** Play-testing the big group's rules, so teams unless the switch says otherwise. */
  rehearse: boolean;
  /** Indexes into names, in drawing order. Null when it's everyone for themselves. */
  teams: number[][] | null;
  /** The clock has passed the point where any team can guess. */
  open: boolean;
  /** Points the host added or took off, per scorer. */
  fixes: number[];
  startedAt: number;
  phase: Phase;
  timer: TimerInfo | null;
  /** Counts every turn at the marker, skipped ones too. */
  turn: number;
  lastLap: boolean;
  /** Topic lists still to deal from, one per level, freshest first. */
  decks: Topic[][];
  choices: Topic[];
  topic: Topic | null;
  rounds: Round[];
}

export function drawerOf(s: PosterState): number {
  if (!s.teams) return s.names.length ? s.turn % s.names.length : 0;
  const team = s.teams[s.turn % s.teams.length];
  return team[Math.floor(s.turn / s.teams.length) % team.length];
}
/** The team whose artist is up. */
const drawTeam = (s: PosterState): number | null => (s.teams ? s.turn % s.teams.length : null);
/** Whoever takes turns: the teams, or everyone. */
const lapOf = (s: PosterState): number => s.teams?.length ?? s.names.length;
const byTeams = (s: PosterState): boolean => s.names.length > MAX_SOLO || (s.names.length >= MIN_TEAM_NAMES && (s.wantTeams ?? (s.rehearse || s.names.length >= CROWD)));

/** Each scorer's points, worked out from the rounds so a wrong tap can be undone. */
function scores(s: PosterState): number[] {
  const out = (s.teams ?? s.names).map((_, i) => s.fixes[i] ?? 0);
  for (const r of s.rounds) {
    if (r.winner === null) continue;
    out[r.winner] += r.topic.pts;
    if (!s.teams) out[r.drawer] += r.topic.pts;
  }
  return out;
}

/** Teams that follow the phones people joined on, as far as they can. */
function dealNames(s: PosterState, rand: () => number): void {
  const seats = s.names.map((name, i) => {
    const seat = s.seats.find((p) => p.name.toLowerCase() === name.toLowerCase());
    return { key: String(i), name, phone: seat ? phoneOf(seat) : undefined };
  });
  s.teams = dealCrews(seats, rand).map((t) => t.map(Number));
}

/** Topics this TV hasn't used come first, then the ones used longest ago. */
function freshDecks(rand: () => number): Topic[][] {
  const seen = loadSeen('poster');
  return TOPICS.map((list) => [
    ...shuffle(list.filter((t) => !seen.includes(t.text)), rand),
    ...list.filter((t) => seen.includes(t.text)).sort((a, b) => seen.indexOf(a.text) - seen.indexOf(b.text)),
  ]);
}

function toPick(s: PosterState): void {
  s.phase = 'pick';
  s.timer = null;
  s.topic = null;
  // Dealt topics go to the back, so a very long game wraps around instead of running out.
  s.choices = s.decks.map((d) => {
    const t = d.shift()!;
    d.push(t);
    return t;
  });
  const used = s.choices.map((t) => t.text);
  saveSeen([...loadSeen('poster').filter((t) => !used.includes(t)), ...used], 'poster');
}

function start(s: PosterState, ctx: GameCtx): void {
  s.startedAt = ctx.now;
  s.turn = 0;
  toPick(s);
}

/** Would stopping after this many turns, `spent` into the game, land closest to the target? */
function endsAt(s: PosterState, turns: number, spent: number, lap: number): boolean {
  const allDrew = !s.teams || turns >= s.teams.length * Math.max(...s.teams.map((t) => t.length));
  return spent + lap / 2 >= TARGET_MS && (allDrew || spent + lap > LATEST_MS);
}

function nextTurn(s: PosterState, ctx: GameCtx): void {
  s.turn++;
  const size = lapOf(s);
  if (s.turn % size === 0) {
    const spent = ctx.now - s.startedAt;
    const lap = spent / (s.turn / size);
    if (s.lastLap || endsAt(s, s.turn, spent, lap)) {
      s.phase = 'final';
      s.timer = null;
      return;
    }
    s.lastLap = endsAt(s, s.turn + size, spent + lap, lap);
  }
  toPick(s);
}

function finishRound(s: PosterState, winner: number | null): void {
  s.rounds.push({ drawer: drawerOf(s), topic: s.topic!, winner });
  s.phase = 'result';
  s.timer = null;
}

function toCall(s: PosterState): void {
  s.phase = 'call';
  s.open = true;
  s.timer = null;
}

function toDraw(s: PosterState, ctx: GameCtx): void {
  s.phase = 'draw';
  s.timer = inputDeadline(s.teams ? TEAM_DRAW_MS : DRAW_MS, ctx);
  // With no clock to split, the table settles who may guess when.
  s.open = !s.teams || !s.timer;
}

function addName(s: PosterState, raw: string, filter: boolean): boolean {
  let name = cleanName(raw);
  if (filter) name = censor(name);
  if (!name.replace(/[*\s]/g, '') || s.names.length >= MAX_NAMES) return false;
  if (s.names.some((n) => n.toLowerCase() === name.toLowerCase())) return false;
  s.names.push(name);
  return true;
}

/** Can this team (or player) be the one who got it? */
function canWin(s: PosterState, i: number): boolean {
  if (s.teams) return !!s.teams[i] && (s.open || i === drawTeam(s));
  return !!s.names[i] && i !== drawerOf(s);
}

/** The wrong winner was tapped: ask again. */
function undo(s: PosterState): void {
  s.rounds.pop();
  toCall(s);
}

/** Everyone's name is in. */
function begin(s: PosterState, ctx: GameCtx): void {
  saveSeen(s.names, 'poster-names');
  if (!byTeams(s)) return start(s, ctx);
  dealNames(s, ctx.rand);
  s.phase = 'teams';
}

export const posterLogic: GameLogic<PosterState> = {
  id: 'poster',
  title: 'Pictionary',
  tagline: 'Draw on real paper while everyone shouts. One phone runs it.',
  minPlayers: 1,
  maxPlayers: MAX_PLAYERS,
  needs: `${MIN_NAMES}–${MAX_NAMES} · 1 phone`,
  ownScoreboard: true,

  setup(players, ctx) {
    const s: PosterState = {
      phone: players[0].key,
      seats: players,
      names: [],
      wantTeams: null,
      rehearse: !!ctx.rehearse,
      teams: null,
      open: true,
      fixes: [],
      startedAt: ctx.now,
      phase: 'names',
      timer: null,
      turn: 0,
      lastLap: false,
      decks: freshDecks(ctx.rand),
      choices: [],
      topic: null,
      rounds: [],
    };
    // Start from who's in the room, then last game's names. Any of them can be taken off.
    for (const n of [...players.map((p) => p.name), ...loadSeen('poster-names')]) addName(s, n, ctx.filter);
    return s;
  },

  onInput(s, who, data, ctx) {
    if (who.key !== s.phone) return false;
    const d = (data ?? {}) as { t?: string; name?: string; on?: boolean; i?: number | null; turn?: number };
    if (s.phase === 'names') {
      if (d.t === 'add') return addName(s, String(d.name ?? ''), ctx.filter);
      if (d.t === 'remove') {
        const i = s.names.indexOf(String(d.name ?? ''));
        if (i < 0) return false;
        s.names.splice(i, 1);
        return true;
      }
      if (d.t === 'begin' && s.names.length >= MIN_NAMES) {
        begin(s, ctx);
        return true;
      }
      if (d.t === 'teams' && s.names.length >= MIN_TEAM_NAMES && s.names.length <= MAX_SOLO) {
        s.wantTeams = d.on === true;
        return true;
      }
      return false;
    }
    if (s.phase === 'teams') {
      if (d.t === 'shuffle') dealNames(s, ctx.rand);
      else if (d.t === 'names') {
        s.phase = 'names';
        s.teams = null;
      } else if (d.t === 'start') start(s, ctx);
      else return false;
      return true;
    }
    // A late or doubled tap from an earlier turn must not touch this one.
    if (d.turn !== s.turn) return false;
    if (d.t === 'choose' && s.phase === 'pick' && s.choices[Number(d.i)]) {
      s.topic = s.choices[Number(d.i)];
      s.phase = 'ready';
    } else if (d.t === 'back' && s.phase === 'ready') {
      s.topic = null;
      s.phase = 'pick';
    } else if (d.t === 'go' && s.phase === 'ready') toDraw(s, ctx);
    else if (d.t === 'won' && (s.phase === 'draw' || s.phase === 'call')) {
      if (d.i === null) {
        if (s.phase !== 'call' && s.timer) return false;
        finishRound(s, null);
      } else {
        const i = Number(d.i);
        if (!canWin(s, i)) return false;
        finishRound(s, i);
      }
    } else if (d.t === 'fix' && s.phase === 'result') {
      undo(s);
    } else if (d.t === 'next' && s.phase === 'result') nextTurn(s, ctx);
    else if (d.t === 'finish' && s.phase === 'final') s.phase = 'done';
    else return false;
    return true;
  },

  tick(s, ctx) {
    if (s.phase !== 'draw' || !s.timer) return false;
    if (ctx.now < s.timer.endsAt) {
      if (s.open || ctx.now < s.timer.endsAt - s.timer.total * (1 - OPEN_AT)) return false;
      s.open = true;
      return true;
    }
    toCall(s);
    return true;
  },

  skip(s, ctx) {
    if (s.phase === 'names') {
      if (s.names.length >= MIN_NAMES) begin(s, ctx);
    } else if (s.phase === 'teams') start(s, ctx);
    else if (s.phase === 'pick' || s.phase === 'ready') nextTurn(s, ctx);
    else if (s.phase === 'draw') toCall(s);
    else if (s.phase === 'call') finishRound(s, null);
    else if (s.phase === 'result') nextTurn(s, ctx);
    else if (s.phase === 'final') s.phase = 'done';
  },

  host: {
    step: 100,
    scores: (s) => (s.phase === 'names' || s.phase === 'teams' ? [] : scores(s).map((score, i) => ({ id: String(i), name: s.teams ? CREW_NAMES[i] : s.names[i], score }))),
    adjust(s, id, by) {
      const i = Number(id);
      const now = scores(s)[i];
      if (now !== undefined) s.fixes[i] = (s.fixes[i] ?? 0) + Math.max(-now, by);
    },
    actions(s) {
      if (s.phase === 'teams') return [{ id: 'shuffle', label: '🔀 Shuffle teams' }];
      if (s.phase === 'result') return [{ id: 'fix', label: '↩ Wrong winner' }];
      // One button a name would be too many, so without teams the phone does it.
      if (!s.teams || (s.phase !== 'draw' && s.phase !== 'call')) return [];
      return s.teams.map((_, i) => ({ id: `won${i}`, label: `✓ ${CREW_NAMES[i]} got it` })).filter((_, i) => canWin(s, i));
    },
    act(s, id, ctx) {
      const i = id.startsWith('won') ? Number(id.slice(3)) : -1;
      if (id === 'shuffle' && s.phase === 'teams') dealNames(s, ctx.rand);
      else if (id === 'fix' && s.phase === 'result') undo(s);
      else if (s.teams && (s.phase === 'draw' || s.phase === 'call') && canWin(s, i)) finishRound(s, i);
      else return false;
      return true;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    const pts = scores(s);
    const of = (name: string) => {
      const i = s.names.findIndex((n) => n.toLowerCase() === name.toLowerCase());
      return pts[s.teams ? s.teams.findIndex((t) => t.includes(i)) : i] ?? 0;
    };
    return Object.fromEntries(s.seats.map((p) => [p.key, of(p.name)]));
  },

  publicState(s) {
    const over = s.phase === 'result' || s.phase === 'final' || s.phase === 'done';
    return {
      phase: s.phase,
      phone: s.phone,
      names: s.names,
      timer: s.timer,
      turn: s.turn,
      byTeams: byTeams(s),
      teams: s.teams,
      drawTeam: drawTeam(s),
      open: s.open,
      nextDrawer: drawerOf({ ...s, turn: s.turn + 1 }),
      lapEnds: s.names.length > 0 && (s.turn + 1) % lapOf(s) === 0,
      lastLap: s.lastLap,
      drawer: drawerOf(s),
      scores: scores(s),
      // While they draw, the room gets the kind of thing, its length and its value, never the topic.
      hint: s.topic ? { kind: s.topic.kind, pts: s.topic.pts, words: s.topic.text.split(/\s+/).length } : null,
      last: over ? (s.rounds[s.rounds.length - 1] ?? null) : null,
      awards: s.phase === 'final' ? awards(s) : null,
    };
  },

  privateState(s, who) {
    if (who.key !== s.phone) return null;
    return { choices: s.phase === 'pick' ? s.choices : null, topic: s.topic };
  },
};

/** Who drew the most guessed posters, and who guessed the most. */
function awards(s: PosterState): { drew: Award; guessed: Award } {
  const won = s.rounds.filter((r) => r.winner !== null);
  // In a team game, the best artist is whoever's own team got their drawings.
  if (s.teams) return { drew: most(s, won.filter((r) => s.teams![r.winner!].includes(r.drawer)).map((r) => r.drawer)), guessed: { n: 0, names: [] } };
  return { drew: most(s, won.map((r) => r.drawer)), guessed: most(s, won.map((r) => r.winner!)) };
}

export type Award = { names: string[]; n: number };
function most(s: PosterState, who: number[]): Award {
  const n = s.names.map((_, i) => who.filter((w) => w === i).length);
  const top = Math.max(0, ...n);
  return { n: top, names: top ? s.names.filter((_, i) => n[i] === top) : [] };
}
