/**
 * Same Brain: teams of two. Partners answer the same prompt in secret on their
 * own phones and score when their answers match. Most prompts are typed; a few
 * ask "which of you two…?". The TV turns the teams over one at a time, then the
 * table argues: a pair that didn't match can plead their case ("soda" and "pop"
 * are the same thing!) and everyone on the other teams votes on it.
 *
 * With an odd number of players one team has three, and its members take turns
 * sitting a round out, so every team always has exactly two answers to match.
 *
 * With a crowd, pairs would mean too many teams. So there are two or three big
 * ones: each round one of them is the brain and answers in secret, then the rest
 * of the team agree on what they think the brain said, and one of them sends it.
 *
 * The game runs by the clock, not a round count: the first round to start after
 * 20 minutes is the last one (double points), so a game takes 20-30 minutes
 * however long the arguing goes on.
 */
import type { GameCtx, GameLogic, Seat, TimerInfo, Who } from '../../core/game';
import { displayMs, inputDeadline } from '../../core/game';
import { censor } from '../../core/profanity';
import { MAX_PLAYERS } from '../../core/room';
import { shuffle } from '../../core/rng';
import { CREW_NAMES, dealCrews, dealPairs, handMs, isCrowd, passMs } from '../../core/share';
import { norm } from '../echo/logic';
import { loadSeen, saveSeen } from '../oddone/seen';
import content from './content.json';

export const OPEN = content.open as string[];
export const DUO = content.duo as string[];
/** The first round to start this long into the game is the last. */
export const LAST_ROUND_AFTER_MS = 20 * 60_000;
/** Every third round asks "which of you two". */
const CYCLE = 3;
export const OPEN_POINTS = 300;
export const DUO_POINTS = 150;
export const WIN_BONUS = 500;
export const ANSWER_MAX = 32;

/** How in sync a pair was, by percent of rounds matched, best first: you get the first tier you reach. */
export const TIERS: Array<{ min: number; title: string; emoji: string }> = [
  { min: 90, title: 'Literally One Person', emoji: '🧬' },
  { min: 70, title: 'One Brain, Two Bodies', emoji: '🧠' },
  { min: 50, title: 'Suspiciously In Sync', emoji: '👯' },
  { min: 30, title: 'On Speaking Terms', emoji: '🤝' },
  { min: 10, title: 'Bad Reception', emoji: '📡' },
  { min: 0, title: 'Have You Two Met?', emoji: '👋' },
];

export function tierFor(percent: number): (typeof TIERS)[number] {
  return TIERS.find((t) => percent >= t.min) ?? TIERS[TIERS.length - 1];
}

type Phase = 'teams' | 'answer' | 'reveal' | 'argue' | 'final' | 'done';

/** A pair's plea that two different answers are the same thing. */
export interface Case {
  votes: Record<string, boolean>;
  /** null while the vote is open. */
  ok: boolean | null;
}

export interface BrainState {
  seats: Seat[];
  teams: string[][];
  /** Big teams: one is the brain, the rest guess together. */
  crews: boolean;
  /** With big teams, this round's [brain, whoever sends the guess] for each. */
  pairs: string[][] | null;
  prompts: Array<{ text: string; duo: boolean }>;
  round: number;
  startedAt: number;
  /** This round is the last, for double points. */
  last: boolean;
  phase: Phase;
  stepEnds: number;
  timer: TimerInfo | null;
  /** This round's answers: typed text, or the chosen player's key on a duo round. */
  answers: Record<string, string>;
  /** Teams turned over so far this round. */
  shown: number;
  /** Per team, this round: did they match? */
  match: boolean[];
  cases: Array<Case | null>;
  /** The host has ruled on this team's answers, so there's nothing left to plead. */
  ruled: boolean[];
  ready: string[];
  hits: number[];
  score: number[];
}

// ---- Matching ----------------------------------------------------------------
const FILLER = new Set(['a', 'an', 'the', 'my', 'your', 'our', 'his', 'her', 'their', 'some', 'and', 'of']);

/** The words that matter, singular and in a fixed order: "The Mac & Cheese" and "cheese, mac". */
export function canon(text: string): string {
  const raw = text.toLowerCase().normalize('NFKC').replace(/['’]/g, '');
  const words = raw.split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);
  const main = words.filter((w) => !FILLER.has(w));
  const out = (main.length ? main : words).map(norm).filter(Boolean).sort().join(' ');
  return out || raw.replace(/\s+/g, ''); // an answer of only emoji
}

/** True when a and b are one slip apart: a letter added, dropped, changed, or two swapped. */
function oneSlip(a: string, b: string): boolean {
  if (a.length > b.length) [a, b] = [b, a];
  if (b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length < b.length) return a.slice(i) === b.slice(i + 1);
  if (a.slice(i + 1) === b.slice(i + 1)) return true;
  return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
}

/**
 * Same answer, allowing for case, plurals, filler words, spacing and a small typo in
 * a long word. Deliberately strict: anything closer to a judgement call goes to the table.
 */
export function sameAnswer(a: string, b: string): boolean {
  const x = canon(a);
  const y = canon(b);
  if (!x || !y) return false;
  if (x === y || (norm(a) !== '' && norm(a) === norm(b))) return true; // the second catches "ice cream" and "icecream"
  return Math.max(x.length, y.length) >= 7 && x[0] === y[0] && !/\d/.test(x + y) && oneSlip(x, y);
}

/** Prompts in a random order, but any already asked go last, longest ago first. */
export function freshFirst(prompts: string[], seen: string[], rand: () => number): string[] {
  return shuffle(prompts, rand).sort((a, b) => seen.lastIndexOf(a) - seen.lastIndexOf(b));
}

// ---- Teams -------------------------------------------------------------------
const teamOf = (s: BrainState, k: string): number => s.teams.findIndex((t) => t.includes(k));

/** The two people answering for a team this round. A trio's odd one out shifts each cycle, so nobody misses every "which of you two". */
export function pairOf(s: BrainState, t: number): string[] {
  if (s.pairs) return s.pairs[t];
  const team = s.teams[t];
  const out = (s.round + Math.floor(s.round / CYCLE)) % 3;
  return team.length < 3 ? team : team.filter((_, i) => i !== out);
}

/** Next brain and sender in a big team, passing over anyone whose phone is away. */
function crewPair(s: BrainState, t: number, active: string[]): string[] {
  const team = s.teams[t];
  const line = team.map((_, i) => team[(s.round + i) % team.length]);
  const on = line.filter((k) => active.includes(k));
  return (on.length > 1 ? on : line).slice(0, 2);
}

const deal = (seats: Seat[], crews: boolean, rand: () => number): string[][] => (crews ? dealCrews(seats, rand) : dealPairs(seats, rand));

const answering = (s: BrainState): string[] => s.teams.flatMap((_, t) => pairOf(s, t));
const seatsIn = (s: BrainState, active: string[]): string[] => active.filter((k) => teamOf(s, k) >= 0);
const jurors = (s: BrainState, t: number, active: string[]): string[] => seatsIn(s, active).filter((k) => teamOf(s, k) !== t);
const worth = (s: BrainState): number => (s.prompts[s.round].duo ? DUO_POINTS : OPEN_POINTS) * (s.last ? 2 : 1);

/** Both partners wrote something, it didn't match, and it's a matter of opinion. */
function canPlead(s: BrainState, t: number): boolean {
  return s.phase === 'argue' && !s.prompts[s.round].duo && !s.match[t] && !s.cases[t] && !s.ruled[t] && pairOf(s, t).every((k) => s.answers[k]);
}

// ---- Steps -------------------------------------------------------------------
function award(s: BrainState, t: number): void {
  s.match[t] = true;
  s.hits[t]++;
  s.score[t] += worth(s);
}

function toAnswer(s: BrainState, round: number, ctx: GameCtx): void {
  s.round = round;
  s.last = ctx.now - s.startedAt >= LAST_ROUND_AFTER_MS || round === s.prompts.length - 1;
  s.phase = 'answer';
  const { text } = s.prompts[round];
  saveSeen([...loadSeen('brain').filter((x) => x !== text), text], 'brain');
  s.answers = {};
  s.shown = 0;
  s.match = s.teams.map(() => false);
  s.cases = s.teams.map(() => null);
  s.ruled = s.teams.map(() => false);
  s.ready = [];
  s.pairs = s.crews ? s.teams.map((_, t) => crewPair(s, t, ctx.active)) : null;
  const pass = (each: number) => passMs(s.seats, answering(s), each);
  // The brain first, then a huddle.
  if (s.crews) s.timer = inputDeadline((s.prompts[round].duo ? 50_000 : 80_000) + Math.max(...s.teams.map((_, t) => handMs(s.seats, pairOf(s, t)[0], 10_000))) + pass(12_000), ctx);
  else s.timer = inputDeadline(s.prompts[round].duo ? 30_000 + pass(12_000) : 50_000 + pass(25_000), ctx);
}

function toReveal(s: BrainState, ctx: GameCtx): void {
  s.phase = 'reveal';
  s.timer = null;
  s.stepEnds = ctx.now + displayMs(1500, ctx);
}

/** Turn over the next team, scoring it as it's shown. */
function showNext(s: BrainState, ctx: GameCtx): void {
  const t = s.shown++;
  const [a, b] = pairOf(s, t).map((k) => s.answers[k]);
  if (a && b && (s.prompts[s.round].duo ? a === b : sameAnswer(a, b))) award(s, t);
  s.stepEnds = ctx.now + displayMs(4000, ctx);
}

function toArgue(s: BrainState, ctx: GameCtx): void {
  while (s.shown < s.teams.length) showNext(s, ctx);
  s.phase = 'argue';
  s.timer = inputDeadline(75_000, ctx);
}

/** Close a vote. The pair needs more yeses than noes, so a tie loses. */
function settle(s: BrainState, t: number): void {
  const c = s.cases[t];
  if (!c || c.ok !== null) return;
  const yes = Object.values(c.votes).filter(Boolean).length;
  c.ok = yes > Object.values(c.votes).length - yes;
  if (c.ok) award(s, t);
}

/** Close every vote that everyone here has cast. Returns true if one closed. */
function settleFull(s: BrainState, active: string[]): boolean {
  let closed = false;
  s.cases.forEach((c, t) => {
    const j = jurors(s, t, active);
    if (c?.ok === null && j.length && j.every((k) => k in c.votes)) {
      settle(s, t);
      closed = true;
    }
  });
  return closed;
}

function next(s: BrainState, ctx: GameCtx): void {
  s.cases.forEach((_, t) => settle(s, t));
  if (!s.last) return toAnswer(s, s.round + 1, ctx);
  s.phase = 'final';
  s.timer = null;
  s.stepEnds = ctx.now + displayMs(20_000, ctx);
}

const allReady = (s: BrainState, active: string[]): boolean => {
  const here = seatsIn(s, active);
  return here.length > 0 && here.every((k) => s.ready.includes(k)) && !s.cases.some((c) => c?.ok === null);
};
const allIn = (s: BrainState, active: string[]): boolean => {
  const here = answering(s).filter((k) => active.includes(k));
  return here.length > 0 && here.every((k) => s.answers[k]);
};
const best = (s: BrainState): number => Math.max(...s.score);

export const brainLogic: GameLogic<BrainState> = {
  id: 'brain',
  title: 'Same Brain',
  tagline: 'Teams of two. Answer alone, match your partner, argue about it.',
  minPlayers: 4,
  maxPlayers: MAX_PLAYERS,

  setup(players, ctx) {
    const crews = isCrowd(players.length, ctx);
    const teams = deal(players, crews, ctx.rand);
    const seen = loadSeen('brain');
    const open = freshFirst(OPEN, seen, ctx.rand);
    // "Get you both thrown out" only makes sense for two.
    const duo = freshFirst(crews ? DUO.filter((d) => !/\bboth\b|\btwo\b/.test(d)) : DUO, seen, ctx.rand);
    return {
      seats: players,
      teams,
      crews,
      pairs: null,
      prompts: duo.flatMap((d, i) => [
        ...open.slice(i * (CYCLE - 1), (i + 1) * (CYCLE - 1)).map((text) => ({ text, duo: false })),
        { text: d, duo: true },
      ]),
      round: 0,
      startedAt: ctx.now,
      last: false,
      phase: 'teams',
      stepEnds: 0,
      timer: inputDeadline(90_000, ctx),
      answers: {},
      shown: 0,
      match: teams.map(() => false),
      cases: teams.map(() => null),
      ruled: teams.map(() => false),
      ready: [],
      hits: teams.map(() => 0),
      score: teams.map(() => 0),
    };
  },

  onInput(s, who: Who, data, ctx) {
    const d = (data ?? {}) as { t?: string; round?: number; text?: string; pick?: string; team?: number; yes?: boolean; a?: string; b?: string };
    const me = teamOf(s, who.key);
    if (who.role !== 'player' || me < 0) return false;

    // Only the VIP's phone shows these buttons.
    if (s.phase === 'teams') {
      if (d.t === 'shuffle') s.teams = deal(s.seats, s.crews, ctx.rand);
      else if (d.t === 'swap') {
        const a = teamOf(s, String(d.a));
        const b = teamOf(s, String(d.b));
        if (a < 0 || b < 0 || a === b) return false;
        s.teams = s.teams.map((t) => t.map((k) => (k === d.a ? d.b! : k === d.b ? d.a! : k)));
      } else if (d.t === 'go') toAnswer(s, 0, ctx);
      else return false;
      return true;
    }

    if (d.round !== s.round) return false;
    if (d.t === 'answer' && s.phase === 'answer' && !s.answers[who.key]) {
      const pair = pairOf(s, me);
      if (!pair.includes(who.key)) return false;
      // The team only starts guessing once the brain has locked in, so nobody can be talked round.
      if (s.crews && who.key === pair[1] && !s.answers[pair[0]]) return false;
      const a = s.prompts[s.round].duo ? (s.crews ? s.teams[me] : pair).find((k) => k === d.pick) : String(d.text ?? '').replace(/\s+/g, ' ').trim().slice(0, ANSWER_MAX);
      if (!a) return false;
      s.answers[who.key] = a;
      if (allIn(s, ctx.active)) toReveal(s, ctx);
      return true;
    }
    if (s.phase !== 'argue') return false;
    if (d.t === 'plead' && canPlead(s, me)) {
      s.cases[me] = { votes: {}, ok: null };
      // Leave the table time to hear them out.
      const least = inputDeadline(45_000 + passMs(s.seats, jurors(s, me, ctx.active), 5000), ctx);
      if (s.timer && least && s.timer.endsAt < least.endsAt) s.timer = least;
      return true;
    }
    if (d.t === 'vote') {
      const c = s.cases[Number(d.team)];
      if (!c || c.ok !== null || Number(d.team) === me || typeof d.yes !== 'boolean') return false;
      c.votes[who.key] = d.yes;
      settleFull(s, ctx.active);
      if (allReady(s, ctx.active)) next(s, ctx);
      return true;
    }
    if (d.t === 'ready' && !s.ready.includes(who.key)) {
      s.ready.push(who.key);
      if (allReady(s, ctx.active)) next(s, ctx);
      return true;
    }
    return false;
  },

  tick(s, ctx) {
    const due = !!s.timer && ctx.now >= s.timer.endsAt;
    if (s.phase === 'teams' && due) return toAnswer(s, 0, ctx), true;
    if (s.phase === 'answer' && (due || allIn(s, ctx.active))) return toReveal(s, ctx), true;
    if (s.phase === 'reveal' && ctx.now >= s.stepEnds) {
      if (s.shown < s.teams.length) showNext(s, ctx);
      else toArgue(s, ctx);
      return true;
    }
    if (s.phase === 'argue') {
      const closed = settleFull(s, ctx.active);
      if (due || allReady(s, ctx.active)) return next(s, ctx), true;
      return closed;
    }
    if (s.phase === 'final' && ctx.now >= s.stepEnds) return (s.phase = 'done'), true;
    return false;
  },

  skip(s, ctx) {
    if (s.phase === 'teams') toAnswer(s, 0, ctx);
    else if (s.phase === 'answer') toReveal(s, ctx);
    else if (s.phase === 'reveal') toArgue(s, ctx);
    else if (s.phase === 'argue') next(s, ctx);
    else if (s.phase === 'final') s.phase = 'done';
  },

  host: {
    step: 50,
    scores: (s) => s.teams.map((team, t) => ({ id: String(t), name: s.crews ? CREW_NAMES[t] : team.map((k) => s.seats.find((p) => p.key === k)?.name ?? '').join(' & '), score: s.score[t] })),
    adjust(s, id, by) {
      const t = Number(id);
      if (s.score[t] !== undefined) s.score[t] = Math.max(0, s.score[t] + by);
    },
    actions(s) {
      if (s.phase === 'teams') return [{ id: 'shuffle', label: '🔀 Shuffle teams' }];
      if (s.phase !== 'argue') return [];
      const label = (t: number) => (s.crews ? CREW_NAMES[t] : `team ${t + 1}`);
      return s.teams.flatMap((_, t) => {
        if (s.match[t]) return [{ id: `no${t}`, label: `✗ No match for ${label(t)}` }];
        return pairOf(s, t).every((k) => s.answers[k]) ? [{ id: `ok${t}`, label: `✓ Allow ${label(t)}` }] : [];
      });
    },
    act(s, id, ctx) {
      if (id === 'shuffle' && s.phase === 'teams') {
        s.teams = deal(s.seats, s.crews, ctx.rand);
        return true;
      }
      const t = Number(id.slice(2));
      if (s.phase !== 'argue' || s.match[t] === undefined || s.match[t] !== id.startsWith('no')) return false;
      const c = s.cases[t];
      if (s.match[t]) {
        s.match[t] = false;
        s.hits[t]--;
        s.score[t] = Math.max(0, s.score[t] - worth(s));
      } else if (pairOf(s, t).every((k) => s.answers[k])) award(s, t);
      else return false;
      // A ruling settles any vote on it.
      if (c) s.cases[t] = null;
      s.ruled[t] = true;
      return true;
    },
  },

  isOver: (s) => s.phase === 'done',

  results(s) {
    const top = best(s);
    return Object.fromEntries(s.teams.flatMap((team, t) => team.map((k) => [k, s.score[t] + (top > 0 && s.score[t] === top ? WIN_BONUS : 0)])));
  },

  publicState(s, ctx) {
    const { text, duo } = s.prompts[s.round];
    const say = (a: string | undefined) => (a === undefined ? null : ctx.filter && !duo ? censor(a) : a);
    return {
      phase: s.phase,
      timer: s.timer,
      round: s.round,
      worth: worth(s),
      last: s.last,
      crews: s.crews,
      prompt: s.phase === 'teams' ? null : text,
      duo,
      /** Who still owes an answer is public; what they wrote isn't. */
      sent: Object.keys(s.answers),
      ready: s.ready,
      teams: s.teams.map((members, t) => {
        const open = (s.phase === 'reveal' && t < s.shown) || s.phase === 'argue';
        const c = s.cases[t];
        return {
          members,
          pair: pairOf(s, t),
          hits: s.hits[t],
          score: s.score[t],
          won: best(s) > 0 && s.score[t] === best(s),
          answers: open ? pairOf(s, t).map((k) => say(s.answers[k])) : null,
          match: open ? s.match[t] : null,
          canPlead: canPlead(s, t),
          // Votes stay secret until the count, but the number cast doesn't.
          case: c && { ok: c.ok, cast: Object.keys(c.votes).length, of: jurors(s, t, ctx.active).length, votes: c.ok === null ? null : c.votes },
        };
      }),
    };
  },

  privateState(s, who) {
    const team = who.role === 'player' ? teamOf(s, who.key) : -1;
    if (team < 0) return null;
    return {
      team,
      out: !pairOf(s, team).includes(who.key),
      answer: s.answers[who.key] ?? null,
      votes: s.cases.map((c) => c?.votes[who.key] ?? null),
    };
  },
};
