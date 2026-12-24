/**
 * Poster Child: draw-and-guess on real paper with a real marker. Only one phone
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
 */
import type { GameCtx, GameLogic, Seat, TimerInfo } from '../../core/game';
import { inputDeadline } from '../../core/game';
import { censor } from '../../core/profanity';
import { shuffle } from '../../core/rng';
import { cleanName } from '../../core/room';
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
export const MAX_NAMES = 10;
export const DRAW_MS = 90_000;
export const TARGET_MS = 25 * 60_000;

/** pick → ready → draw → (call, if time ran out) → result, then the next drawer. */
type Phase = 'names' | 'pick' | 'ready' | 'draw' | 'call' | 'result' | 'final' | 'done';

export interface Round {
  /** Index into names. */
  drawer: number;
  topic: Topic;
  /** Who got it, or null for nobody. */
  winner: number | null;
}

export interface PosterState {
  /** The one phone that runs the game. */
  phone: string;
  seats: Seat[];
  names: string[];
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

export const drawerOf = (s: PosterState): number => (s.names.length ? s.turn % s.names.length : 0);

/** Everyone's points, worked out from the rounds so a wrong tap can be undone. */
export function scores(names: string[], rounds: Round[]): number[] {
  const out = names.map(() => 0);
  for (const r of rounds) {
    if (r.winner === null) continue;
    out[r.winner] += r.topic.pts;
    out[r.drawer] += r.topic.pts;
  }
  return out;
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

function nextTurn(s: PosterState, ctx: GameCtx): void {
  s.turn++;
  if (s.turn % s.names.length === 0) {
    const spent = ctx.now - s.startedAt;
    const lap = spent / (s.turn / s.names.length);
    if (s.lastLap || spent + lap / 2 >= TARGET_MS) {
      s.phase = 'final';
      s.timer = null;
      return;
    }
    s.lastLap = spent + lap * 1.5 >= TARGET_MS;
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
  s.timer = null;
}

function toDraw(s: PosterState, ctx: GameCtx): void {
  s.phase = 'draw';
  s.timer = inputDeadline(DRAW_MS, ctx);
}

function addName(s: PosterState, raw: string, filter: boolean): boolean {
  let name = cleanName(raw);
  if (filter) name = censor(name);
  if (!name.replace(/[*\s]/g, '') || s.names.length >= MAX_NAMES) return false;
  if (s.names.some((n) => n.toLowerCase() === name.toLowerCase())) return false;
  s.names.push(name);
  return true;
}

export const posterLogic: GameLogic<PosterState> = {
  id: 'poster',
  title: 'Poster Child',
  tagline: 'Draw on real paper while everyone shouts. One phone runs it.',
  minPlayers: 1,
  maxPlayers: 8,
  needs: `${MIN_NAMES}–${MAX_NAMES} · 1 phone`,
  ownScoreboard: true,

  setup(players, ctx) {
    const s: PosterState = {
      phone: players[0].key,
      seats: players,
      names: [],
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
    const d = (data ?? {}) as { t?: string; name?: string; i?: number | null; turn?: number };
    if (s.phase === 'names') {
      if (d.t === 'add') return addName(s, String(d.name ?? ''), ctx.filter);
      if (d.t === 'remove') {
        const i = s.names.indexOf(String(d.name ?? ''));
        if (i < 0) return false;
        s.names.splice(i, 1);
        return true;
      }
      if (d.t === 'begin' && s.names.length >= MIN_NAMES) {
        saveSeen(s.names, 'poster-names');
        start(s, ctx);
        return true;
      }
      return false;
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
        if (!s.names[i] || i === drawerOf(s)) return false;
        finishRound(s, i);
      }
    } else if (d.t === 'fix' && s.phase === 'result') {
      s.rounds.pop();
      toCall(s);
    } else if (d.t === 'next' && s.phase === 'result') nextTurn(s, ctx);
    else if (d.t === 'finish' && s.phase === 'final') s.phase = 'done';
    else return false;
    return true;
  },

  tick(s, ctx) {
    if (s.phase !== 'draw' || !s.timer || ctx.now < s.timer.endsAt) return false;
    toCall(s);
    return true;
  },

  skip(s, ctx) {
    if (s.phase === 'names') {
      if (s.names.length >= MIN_NAMES) start(s, ctx);
    } else if (s.phase === 'pick' || s.phase === 'ready') nextTurn(s, ctx);
    else if (s.phase === 'draw') toCall(s);
    else if (s.phase === 'call') finishRound(s, null);
    else if (s.phase === 'result') nextTurn(s, ctx);
    else if (s.phase === 'final') s.phase = 'done';
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    const pts = scores(s.names, s.rounds);
    const of = (name: string) => pts[s.names.findIndex((n) => n.toLowerCase() === name.toLowerCase())] ?? 0;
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
      lap: s.names.length ? Math.floor(s.turn / s.names.length) + 1 : 1,
      lastLap: s.lastLap,
      drawer: drawerOf(s),
      scores: scores(s.names, s.rounds),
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
  return { drew: most(s, won.map((r) => r.drawer)), guessed: most(s, won.map((r) => r.winner!)) };
}

export type Award = { names: string[]; n: number };
function most(s: PosterState, who: number[]): Award {
  const n = s.names.map((_, i) => who.filter((w) => w === i).length);
  const top = Math.max(0, ...n);
  return { n: top, names: top ? s.names.filter((_, i) => n[i] === top) : [] };
}
