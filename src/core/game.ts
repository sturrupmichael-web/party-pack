/**
 * The contract every mini-game implements. A game is split in two halves:
 *
 *  - GameLogic: pure state machine run only by the host. No DOM, no timers of
 *    its own; time comes in as ctx.now (host clock, ms). State is plain JSON so
 *    the host can save it and restore it after a refresh.
 *  - GameViews: how the TV and a phone draw that state. Views get only what
 *    the logic chose to publish (publicState / privateState).
 *
 * Shell flow: setup → (onInput | tick)* until isOver → results → menu.
 * After every onInput/tick that returns true the host broadcasts.
 */
import type { Crew } from './draft';
import type { Ledger } from './ledger';
import type { TimerMode } from './room';

export interface Seat {
  key: string;
  name: string;
  /** The seat whose phone this player is on, when it isn't their own (core/share.ts). */
  phone?: string;
}

export interface GameCtx {
  /** Host clock, ms. */
  now: number;
  rand: () => number;
  timer: TimerMode;
  /** Profanity filter on. */
  filter: boolean;
  /** Seated players whose phones are connected right now. */
  active: string[];
  /** Play-test: use the big group's rules and teams, however few are playing. Only the tests set it; the switch for it is gone. */
  rehearse?: boolean;
  /** The phone each player can be handed something on: their own, or the one their name is on. Players with neither, and names on the host's phone, aren't here. */
  phones?: Record<string, string>;
  /** The teams from the last Jeopardy in this room, for a game that keeps them. */
  lastTeams?: string[][];
  /** The teams the captains drafted, once that's finished. They come before any other way of making teams. */
  crews?: Crew[];
}

export interface Who {
  key: string;
  /** 'host' runs a hosted game from their phone and doesn't play (core/hosted.ts). */
  role: 'player' | 'audience' | 'host';
}

/** Put this on a public state to show the shell's countdown. Times are host clock. */
export interface TimerInfo {
  endsAt: number;
  total: number;
}

/** A button on the host's bar, such as "Allow Holly's answer". */
export interface HostAction {
  id: string;
  label: string;
}

export interface HostTools<S> {
  /** Whose score can be put right: the teams, or the players where there are none. */
  scores(s: S): Array<{ id: string; name: string; score: number }>;
  /** How much one press of + or − changes a score. */
  step: number;
  /** Change a score. The game keeps it from going below zero. */
  adjust(s: S, id: string, by: number): void;
  /** Rulings to offer on the laptop right now. Never put an answer in a label. */
  actions?(s: S, ctx: GameCtx): HostAction[];
  /** Make one of them, or any other from the host's phone. Return true if the state changed. */
  act?(s: S, id: string, ctx: GameCtx): boolean;
  /** Moving on now would count as a ruling, so a stray key on the laptop mustn't do it. */
  judging?(s: S): boolean;
}

export interface GameLogic<S = any> {
  id: string;
  title: string;
  /** One line for the picker. */
  tagline: string;
  minPlayers: number;
  maxPlayers: number;
  /** Run from the VIP's phone: they see the answers, judge them and move the game on, and don't play. */
  hosted?: boolean;
  /** The game ends on its own scoreboard, so the shell's results screen is skipped. */
  ownScoreboard?: boolean;
  setup(players: Seat[], ctx: GameCtx): S;
  /** A phone's input. Return true if the state changed. */
  onInput(s: S, who: Who, data: unknown, ctx: GameCtx): boolean;
  /** Called a few times a second. Return true if the state changed. */
  tick(s: S, ctx: GameCtx): boolean;
  /** VIP or host pressed Skip: end the current step now. */
  skip(s: S, ctx: GameCtx): void;
  isOver(s: S): boolean;
  /** Points each seated player earned in this game. */
  results(s: S): Record<string, number>;
  /** Everything the TV and all phones may see. Include `timer` to show a countdown. */
  publicState(s: S, ctx: GameCtx): { timer?: TimerInfo | null } & Record<string, unknown>;
  /** What only this player's phone may see (or null). */
  privateState(s: S, who: Who, ctx: GameCtx): unknown;
  /**
   * Buttons on the laptop for a host who isn't playing. Everyone can see that
   * screen, so nothing here may give away a secret.
   */
  host?: HostTools<S>;
  /**
   * This game counts toward the evening on a family list (core/night.ts), and
   * people can come, go and change teams while it's on.
   */
  night?: {
    /** One entry when it's everyone for themselves. */
    teams(s: S): Array<{ name: string; keys: string[] }>;
    /** Put a player on a team (newcomers too), or take them out of the game with null. Returns what's wrong, or null. */
    place(s: S, seat: Seat, team: number | null, ctx: GameCtx): string | null;
    ledger(s: S): Ledger;
  };
  /**
   * Computer players. Games without this leave bots out. `wants` is cheap and
   * asked every tick; `move` is asked once the bot has "thought" for a moment
   * and returns the same input a phone would send.
   */
  bot?: {
    wants(s: S, key: string): boolean;
    move(s: S, key: string, ctx: GameCtx): unknown;
  };
}

/** What a view gets each time state arrives. */
export interface HostViewCtx {
  pub: any;
  players: import('./room').Player[];
  sfx: import('../ui/sfx').Sfx;
}

export interface PhoneViewCtx {
  pub: any;
  priv: any;
  me: import('./room').Player;
  /** Everyone in the room (for names and avatars). */
  players: import('./room').Player[];
  /** Send a game input to the host. */
  send(data: unknown): void;
  /** Phone-local storage for drafts that should survive a refresh. */
  draft: { get(k: string): string; set(k: string, v: string): void };
  /** This phone has more than one player on it. */
  shared?: boolean;
}

/** What a phone with several players on it gets each time state arrives. */
export interface ShareCtx {
  pub: any;
  /** The private slice of any player on this phone. */
  priv(key: string): any;
  /** Players on this phone who are in the game, in seating order. */
  mine: string[];
  /** Everyone in the room (for names and avatars). */
  players: import('./room').Player[];
  /** Send the same input for each of these players. */
  send(data: unknown, as: string[]): void;
}

/** A phone on loan: `to` picks on it, and it's sent in the name of `from`, whose phone it is. */
export interface Lend {
  to: string;
  from: string;
  /** Nobody else may see it, so it starts with a cover screen. */
  secret: boolean;
}

/** What a shared phone shows right now. */
export type ShareStep =
  /** These players each owe a secret input: hand the phone round, with a cover screen before each. */
  | { do: 'pass'; keys: string[] }
  /** These players each owe an input anyone may see: one after the other, no cover. */
  | { do: 'each'; keys: string[] }
  /** A race between these players: tap whoever was first, and they go first. */
  | { do: 'first'; keys: string[]; title: string; sub: string }
  /** This player's own screen fits everyone on the phone. */
  | { do: 'as'; key: string }
  /** Nothing to do but watch. */
  | { do: 'tv'; title?: string; sub?: string }
  /** A screen of its own, redrawn whenever `html` changes. */
  | { do: 'own'; html: string; wire(el: HTMLElement): void };

/**
 * A screen that mounts once per `key` and updates in place otherwise, so
 * re-renders never wipe a text box mid-typing or restart an animation.
 */
export interface View<C> {
  key(c: C): string;
  mount(el: HTMLElement, c: C): void;
  update?(el: HTMLElement, c: C): void;
  /** TV only: how this screen arrives. Without it, screens just fade in. */
  slide?(c: C): import('../ui/slides').Slide;
}

/** A button on the host's phone. `id` goes to HostTools.act. */
export interface PadButton {
  id: string;
  label: string;
  /** A second, quieter line. */
  sub?: string;
  /** 'head' is a column's heading, and 'gap' an empty place in the grid. */
  tone?: 'good' | 'bad' | 'on' | 'head' | 'gap';
  /** A team's colour. */
  color?: string;
  disabled?: boolean;
}

/** Something for one player to look at, and pick from, on the host's phone. */
export interface PadPeek {
  key: string;
  name: string;
  kicker: string;
  text?: string;
  /** A choice with an empty id only closes the screen. */
  choices: PadButton[];
  /** An on/off button above the choices. When it's on, the choice's id is sent with this one's added to the end. */
  extra?: { id: string; label: string; on: string };
}

/** What the host's phone shows. Plain text throughout: the shell escapes it. */
export interface Pad {
  title: string;
  /** Read this out loud. */
  say?: string;
  /** For the host's eyes only. */
  secret?: { text: string; note?: string | null };
  /** What to do now. */
  tip?: string;
  groups?: Array<{ title?: string; cols: number; small?: boolean; buttons: PadButton[] }>;
  /**
   * Private things for players whose names are on the host's own phone. Each is a
   * button that covers the screen until the phone has changed hands, then again
   * until the host has it back, so neither sees what's meant for the other.
   */
  peeks?: PadPeek[];
  /** Label for the button that moves on. Left out when a ruling has to come first. */
  next?: string;
  nextOff?: boolean;
  /** What "Undo" would take back. */
  undo?: string | null;
}

export interface PadCtx {
  pub: any;
  /** privateState for role 'host'. */
  priv: any;
  players: import('./room').Player[];
}

export interface GameViews {
  /** The host's phone, in a hosted game. */
  pad?(c: PadCtx): Pad;
  host: View<HostViewCtx>;
  phone: View<PhoneViewCtx>;
  /**
   * This phone should be passed to a teammate who has something to pick and may have no phone of
   * their own (core/share.ts, standIn). Asked before anything else, on every phone.
   */
  lend?(c: { pub: any; mine: string[] }): Lend | null;
  /** How a phone shared by several players plays this game. Without it, names added to a phone sit the game out. */
  share?(c: ShareCtx): ShareStep;
}

export interface GameModule {
  logic: GameLogic;
  views: GameViews;
  /** Shown in the picker. */
  accent: string;
  icon: string;
  available: boolean;
  /** Always in the picker. Games without it stay hidden until "Show more games" is switched on. */
  featured?: boolean;
  /** NEW label, and listed ahead of the older games. Remove once it's old news. */
  isNew?: boolean;
  /** Dresses for the theme the host picked (core/theme.ts). At Christmas, that's a dark green or a dark red page. */
  festive?: 'pine' | 'berry';
}

// ---- Timer presets --------------------------------------------------------
const SCALE: Record<TimerMode, number> = { normal: 1, relaxed: 1.6, off: 1 };

/** Deadline for a step where players act. null = no timer (wait for everyone or Skip). */
export function inputDeadline(baseMs: number, ctx: GameCtx): TimerInfo | null {
  if (ctx.timer === 'off') return null;
  const total = Math.round(baseMs * SCALE[ctx.timer]);
  return { endsAt: ctx.now + total, total };
}

/** Length of a show-and-tell step on the TV (reveals, intros). Never infinite. */
export function displayMs(baseMs: number, ctx: GameCtx): number {
  return Math.round(baseMs * (ctx.timer === 'normal' ? 1 : 1.3));
}
