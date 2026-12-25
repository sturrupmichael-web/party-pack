/**
 * Pictionary: draw-and-guess on real paper with a real marker. The artist sees
 * three secret topics (worth 100, 200 or 300) on their phone, or on the host's
 * if they have none, and picks one. The host starts the clock, the artist draws
 * on the poster board while everyone else shouts, and the host, who can see the
 * topic, taps who got it first. That player and the artist both score. The TV
 * keeps the clock and the scoreboard, and never gets the topic until the round
 * is over.
 *
 * Everyone draws the same number of times. After each lap (everyone has drawn
 * once) the game plays another only if that lands it closer to TARGET_MS.
 *
 * With a crowd (or by choice) it's a team game: two or three teams take turns
 * to send up an artist. Only their own team may guess until the host opens it to
 * steals. The points go to the team that gets it.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { type Undo, remember, takeBack } from '../../core/hosted';
import { shuffle } from '../../core/rng';
import { MAX_PLAYERS } from '../../core/room';
import { CREW_NAMES, CROWD, dealCrews } from '../../core/share';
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

/** With more players than this it's always teams. Below it, teams are a choice. */
export const MAX_SOLO = 10;
export const MIN_TEAM_PLAYERS = 4;
export const DRAW_MS = 90_000;
export const TARGET_MS = 25 * 60_000;
/** In a team game: the artist's own team, then steals. */
export const TEAM_DRAW_MS = 45_000;
export const STEAL_MS = 30_000;
/** Everyone on a team gets to draw, unless that would run past this. */
const LATEST_MS = 30 * 60_000;

/** teams → rules → (pick → ready → draw → result)* → over → done */
type Phase = 'teams' | 'rules' | 'pick' | 'ready' | 'draw' | 'result' | 'over' | 'done';

export interface Round {
  /** Index into seats. */
  drawer: number;
  topic: Topic;
  /** Who got it (a team in a team game, or else an index into seats), or null for nobody. */
  winner: number | null;
}

export interface PosterState {
  seats: Seat[];
  /** Play in teams. Null until somebody chooses: then it goes by how many players there are. */
  wantTeams: boolean | null;
  /** Play-testing the big group's rules, so teams unless the switch says otherwise. */
  rehearse: boolean;
  /** Indexes into seats, in drawing order. Null when it's everyone for themselves. */
  teams: number[][] | null;
  /** Any team can guess, not just the artist's. */
  open: boolean;
  /** Points the host added or took off, per scorer. */
  fixes: number[];
  startedAt: number;
  phase: Phase;
  step: number;
  /** A countdown to look at. Nothing happens when it runs out. */
  timer: TimerInfo | null;
  undo: Undo | null;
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
  if (!s.teams) return s.turn % s.seats.length;
  const team = s.teams[s.turn % s.teams.length];
  return team[Math.floor(s.turn / s.teams.length) % team.length];
}
/** The team whose artist is up. */
const drawTeam = (s: PosterState): number | null => (s.teams ? s.turn % s.teams.length : null);
/** Whoever takes turns: the teams, or everyone. */
const lapOf = (s: PosterState): number => s.teams?.length ?? s.seats.length;
/** Few enough to play either way, and enough for teams. */
const canChoose = (s: PosterState): boolean => s.seats.length <= MAX_SOLO && s.seats.length >= MIN_TEAM_PLAYERS;
const byTeams = (s: PosterState): boolean => s.seats.length > MAX_SOLO || (canChoose(s) && (s.wantTeams ?? (s.rehearse || s.seats.length >= CROWD)));

/** Each scorer's points, worked out from the rounds so a wrong tap can be undone. */
function scores(s: PosterState): number[] {
  const out = (s.teams ?? s.seats).map((_, i) => s.fixes[i] ?? 0);
  for (const r of s.rounds) {
    if (r.winner === null) continue;
    out[r.winner] += r.topic.pts;
    if (!s.teams) out[r.drawer] += r.topic.pts;
  }
  return out;
}

/** Teams that follow the phones people joined on, as far as they can. Or none, when it's everyone for themselves. */
function deal(s: PosterState, rand: () => number): void {
  s.teams = byTeams(s) ? dealCrews(s.seats, rand).map((t) => t.map((k) => s.seats.findIndex((p) => p.key === k))) : null;
}

/** Topics this TV hasn't used come first, then the ones used longest ago. */
function freshDecks(rand: () => number): Topic[][] {
  const seen = loadSeen('poster');
  return TOPICS.map((list) => [
    ...shuffle(list.filter((t) => !seen.includes(t.text)), rand),
    ...list.filter((t) => seen.includes(t.text)).sort((a, b) => seen.indexOf(a.text) - seen.indexOf(b.text)),
  ]);
}

function toShow(s: PosterState, phase: Phase, timer: TimerInfo | null = null): void {
  s.phase = phase;
  s.step++;
  s.timer = timer;
}

function toPick(s: PosterState): void {
  toShow(s, 'pick');
  s.topic = null;
  s.undo = null;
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
      return toShow(s, 'over');
    }
    s.lastLap = endsAt(s, s.turn + size, spent + lap, lap);
  }
  toPick(s);
}

/** Null when nobody got it. */
function finishRound(s: PosterState, winner: number | null): boolean {
  if (s.phase !== 'draw' || (winner !== null && !canWin(s, winner))) return false;
  remember(s, winner === null ? '“nobody got it”' : `“${s.teams ? CREW_NAMES[winner] : s.seats[winner].name}”`);
  s.rounds.push({ drawer: drawerOf(s), topic: s.topic!, winner });
  toShow(s, 'result');
  return true;
}

function toDraw(s: PosterState, ctx: GameCtx): void {
  s.open = !s.teams;
  toShow(s, 'draw', inputDeadline(s.teams ? TEAM_DRAW_MS : DRAW_MS, ctx));
}

function choose(s: PosterState, i: number): boolean {
  if (s.phase !== 'pick' || !s.choices[i]) return false;
  s.topic = s.choices[i];
  toShow(s, 'ready');
  return true;
}

/** Can this team (or player) be the one who got it? */
function canWin(s: PosterState, i: number): boolean {
  if (s.teams) return !!s.teams[i] && (s.open || i === drawTeam(s));
  return !!s.seats[i] && i !== drawerOf(s);
}

function advance(s: PosterState, ctx: GameCtx): void {
  switch (s.phase) {
    case 'teams':
      return toShow(s, 'rules');
    case 'rules':
      return start(s, ctx);
    case 'pick':
      return nextTurn(s, ctx);
    case 'ready':
      return toDraw(s, ctx);
    case 'draw':
      if (s.open) return void finishRound(s, null);
      s.open = true;
      return toShow(s, 'draw', inputDeadline(STEAL_MS, ctx));
    case 'result':
      return nextTurn(s, ctx);
    case 'over':
      s.phase = 'done';
  }
}

export const posterLogic: GameLogic<PosterState> = {
  id: 'poster',
  title: 'Pictionary',
  tagline: 'Draw on real paper while everyone shouts.',
  minPlayers: 3,
  maxPlayers: MAX_PLAYERS,
  hosted: true,
  ownScoreboard: true,

  setup(players, ctx) {
    const s: PosterState = {
      seats: players,
      wantTeams: null,
      rehearse: !!ctx.rehearse,
      teams: null,
      open: true,
      fixes: [],
      startedAt: ctx.now,
      phase: 'teams',
      step: 0,
      timer: null,
      undo: null,
      turn: 0,
      lastLap: false,
      decks: freshDecks(ctx.rand),
      choices: [],
      topic: null,
      rounds: [],
    };
    deal(s, ctx.rand);
    return s;
  },

  // The artist picks a topic on their own phone. Guesses are shouted.
  onInput(s, who, data) {
    const d = (data ?? {}) as { t?: string; i?: number; turn?: number };
    return d.t === 'choose' && d.turn === s.turn && who.key === s.seats[drawerOf(s)].key && choose(s, Number(d.i));
  },

  tick: () => false,
  skip: advance,

  host: {
    step: 100,
    scores: (s) => (s.phase === 'teams' ? [] : scores(s).map((score, i) => ({ id: String(i), name: s.teams ? CREW_NAMES[i] : s.seats[i].name, score }))),
    adjust(s, id, by) {
      const i = Number(id);
      const now = scores(s)[i];
      if (now !== undefined) s.fixes[i] = (s.fixes[i] ?? 0) + Math.max(-now, by);
    },
    actions(s) {
      if (s.phase === 'teams') return s.teams ? [{ id: 'shuffle', label: '🔀 Shuffle teams' }] : [];
      if (s.phase === 'result') return [{ id: 'undo', label: '↩ Wrong winner' }];
      // One button a name would be too many, so without teams the host's phone does it.
      if (!s.teams || s.phase !== 'draw') return [];
      return s.teams.map((_, i) => ({ id: `won:${i}`, label: `✓ ${CREW_NAMES[i]} got it` })).filter((_, i) => canWin(s, i));
    },
    act(s, id, ctx) {
      const [what, i] = id.split(':');
      if (what === 'won') return finishRound(s, Number(i));
      if (what === 'pick') return choose(s, Number(i));
      if (what === 'undo') return takeBack(s);
      if (what === 'back' && s.phase === 'ready') {
        s.topic = null;
        toShow(s, 'pick');
      } else if (what === 'skip' && s.phase === 'pick') nextTurn(s, ctx);
      else if (what === 'mode' && s.phase === 'teams' && canChoose(s)) {
        s.wantTeams = !byTeams(s);
        deal(s, ctx.rand);
      } else if (what === 'shuffle' && s.phase === 'teams' && s.teams) deal(s, ctx.rand);
      else return false;
      return true;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    const pts = scores(s);
    return Object.fromEntries(s.seats.map((p, i) => [p.key, pts[s.teams ? s.teams.findIndex((t) => t.includes(i)) : i]]));
  },

  publicState(s) {
    const over = s.phase === 'result' || s.phase === 'over' || s.phase === 'done';
    return {
      phase: s.phase,
      step: s.step,
      names: s.seats.map((p) => p.name),
      seats: s.seats.map((p) => p.key),
      timer: s.timer,
      turn: s.turn,
      teams: s.teams,
      drawTeam: drawTeam(s),
      open: s.open,
      nextDrawer: drawerOf({ ...s, turn: s.turn + 1 }),
      lapEnds: (s.turn + 1) % lapOf(s) === 0,
      lastLap: s.lastLap,
      drawer: drawerOf(s),
      scores: scores(s),
      // While they draw, the room gets the kind of thing, its length and its value, never the topic.
      hint: s.topic ? { kind: s.topic.kind, pts: s.topic.pts, words: s.topic.text.split(/\s+/).length } : null,
      last: over ? (s.rounds[s.rounds.length - 1] ?? null) : null,
      awards: s.phase === 'over' ? awards(s) : null,
    };
  },

  privateState(s, who) {
    const secret = { choices: s.phase === 'pick' ? s.choices : null, topic: s.topic };
    if (who.role === 'host') return { ...secret, canChoose: canChoose(s), undo: s.undo?.label ?? null };
    return s.seats[drawerOf(s)].key === who.key ? secret : null;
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
  const n = s.seats.map((_, i) => who.filter((w) => w === i).length);
  const top = Math.max(0, ...n);
  return { n: top, names: top ? s.seats.filter((_, i) => n[i] === top).map((p) => p.name) : [] };
}
