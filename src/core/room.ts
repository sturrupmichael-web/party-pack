/**
 * The room: who's here, who's VIP, seats, audience, kicks and the running
 * scoreboard. Pure functions over plain JSON so the host can save the whole
 * thing to localStorage and the rules can be unit tested without a browser.
 */
import type { Draft } from './draft';
import { censor } from './profanity';
import type { Theme } from './theme';

/** One look (icon and colour) each, so everyone can be told apart. */
export const MAX_PLAYERS = 18;
export const NAME_MAX = 12;
/** A phone that hasn't said hello for this long shows as reconnecting. */
export const AWAY_MS = 10_000;

export type TimerMode = 'normal' | 'relaxed' | 'off';
/** 'out' is somebody on the family list who's sitting out for now. */
export type Role = 'player' | 'audience' | 'out';
export type RoomPhase = 'lobby' | 'game' | 'results';

export interface Player {
  /** Public id: a hash of the device's secret pid. */
  key: string;
  name: string;
  /** Index into the colour and avatar lists. */
  look: number;
  role: Role;
  vip: boolean;
  connected: boolean;
  /** Cumulative score across games (players only). */
  score: number;
  joinedAt: number;
  /** A computer player run by the host (no phone). */
  bot?: boolean;
  /** Plays on this player's phone instead of their own. */
  phone?: string;
  /** On the family list (core/night.ts): has a seat whether or not they have a phone. */
  listed?: boolean;
  /** A phone has picked this name. */
  held?: boolean;
}

export interface Settings {
  timer: TimerMode;
  filter: boolean;
  /** "Show more games": list every game, not just the featured ones. Off (or missing) hides the rest. */
  older?: boolean;
  /** What the evening is dressed as (core/theme.ts). */
  theme?: Theme;
}

export interface GameResult {
  gameId: string;
  title: string;
  /** Points each player earned in that game. */
  points: Record<string, number>;
}

export interface Opening {
  slide: 'host' | 'rules';
  then: 'draft' | 'game';
  /** What the button that moves on says. */
  next: string;
}

export interface RoomPublic {
  room: string;
  phase: RoomPhase;
  players: Player[];
  settings: Settings;
  /** Game highlighted in the picker. */
  picked: string;
  /** The running game (phase 'game'). */
  gameId: string | null;
  /** Id of this run of the game; phone inputs must carry it. */
  inst: string | null;
  /** Whoever is hosting the running game from their phone, if it has a host. They don't play. */
  mc?: string | null;
  /** Last finished game (phase 'results'). */
  result: GameResult | null;
  /** Games played so far this room, oldest first. */
  played: string[];
  /** The room has a family list: phones pick a name from it, and scores are the evening's. */
  family?: boolean;
  /** How many names were on the list before, if the host might want them back. */
  before?: number;
  /** How the evening ends, while it's on the TV: the gift picking order at Christmas, first to pick first, or else the final standings, best first. Player keys. */
  order?: string[] | null;
  /** The captains and their teams (core/draft.ts), once there are captains. */
  draft?: Draft | null;
  /** The draft is on the TV. */
  drafting?: boolean;
  /** An opening slide on the TV: meeting the host (ui/intro.ts), or the gift exchange explained (ui/elephant.ts). */
  intro?: Opening | null;
  /** Goes up when somebody joins, leaves or changes team mid-game, so phones redraw. */
  rev?: number;
}

/** Everything the host keeps, including secrets that are never broadcast. */
export interface HostRoom {
  pub: RoomPublic;
  /** Device pid → player key. */
  pids: Record<string, string>;
  /** Kicked devices (pids) and seats (keys). */
  banned: string[];
  lastSeen: Record<string, number>;
  /** Phones (pids) whose name the host took off the list. They have to pick again, not just come back. */
  dropped?: string[];
  /** Who was on which team in the last Jeopardy, so Family Feud can keep them. */
  lastTeams?: string[][];
}

export function newRoom(code: string, picked: string): HostRoom {
  return {
    pub: {
      room: code,
      phase: 'lobby',
      players: [],
      settings: { timer: 'normal', filter: true },
      picked,
      gameId: null,
      inst: null,
      result: null,
      played: [],
    },
    pids: {},
    banned: [],
    lastSeen: {},
  };
}

export function cleanName(s: string): string {
  return s
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
}

export const seated = (r: HostRoom): Player[] => r.pub.players.filter((p) => p.role === 'player');
export const audience = (r: HostRoom): Player[] => r.pub.players.filter((p) => p.role === 'audience');
export const playerByKey = (r: HostRoom, key: string): Player | undefined => r.pub.players.find((p) => p.key === key);
export const keyOfPid = (r: HostRoom, pid: string): string | undefined => r.pids[pid];

function freeLook(r: HostRoom): number {
  const used = new Set(seated(r).map((p) => p.look));
  for (let i = 0; i < MAX_PLAYERS; i++) if (!used.has(i)) return i;
  return r.pub.players.length % MAX_PLAYERS;
}

export type JoinResult = { ok: true; key: string; rejoined: boolean } | { ok: false; error: string };

/**
 * A phone asks to join with a name. In order:
 *  1. A kicked device is refused.
 *  2. A device we already know gets its own seat back (and may rename in the lobby).
 *  3. A name that matches a seat whose phone has gone quiet takes that seat over
 *     (a new phone, or a browser that lost its storage).
 *  4. Otherwise a new seat: a player in the lobby while there's room, else audience.
 */
export function join(r: HostRoom, pid: string, rawName: string, now: number, keyFor: (pid: string) => string): JoinResult {
  if (r.banned.includes(pid)) return { ok: false, error: 'The host removed you from this room.' };
  let name = cleanName(rawName);
  if (!name) return { ok: false, error: 'Enter a name.' };
  if (r.pub.settings.filter) name = censor(name);
  if (!name.replace(/[*\s]/g, '')) return { ok: false, error: 'Pick a different name.' };

  const mine = r.pids[pid] ? playerByKey(r, r.pids[pid]) : undefined;
  const same = r.pub.players.find((p) => p.name.toLowerCase() === name.toLowerCase());

  // Picked the wrong name off the list the first time.
  if (mine?.listed && same?.listed && same !== mine && !same.phone && !same.held) {
    release(r, mine.key);
    return join(r, pid, rawName, now, keyFor);
  }
  if (mine) {
    if (!mine.listed && mine.name !== name && r.pub.phase === 'lobby' && (!same || same === mine)) mine.name = name;
    touch(r, pid, now);
    return { ok: true, key: mine.key, rejoined: true };
  }
  if (same) {
    const owner = same.phone && playerByKey(r, same.phone);
    if (owner) return { ok: false, error: `"${same.name}" is on ${owner.name}'s phone. Take them off there first, or pick another name.` };
    if (same.bot) return { ok: false, error: `"${name}" is one of the bots. Pick another name.` };
    if (r.banned.includes(same.key)) return { ok: false, error: 'That name was removed by the host.' };
    if ((!same.listed || same.held) && now - (r.lastSeen[same.key] ?? 0) < AWAY_MS) {
      return { ok: false, error: `"${name}" is already here. Pick another name, or wait a few seconds if that's you.` };
    }
    for (const [p, k] of Object.entries(r.pids)) if (k === same.key) delete r.pids[p];
    r.pids[pid] = same.key;
    if (same.listed) {
      if (!same.held && r.pub.phase === 'lobby') same.role = 'player';
      same.held = true;
    }
    touch(r, pid, now);
    return { ok: true, key: same.key, rejoined: true };
  }

  const key = keyFor(pid);
  const role: Role = r.pub.phase === 'lobby' && seated(r).length < MAX_PLAYERS ? 'player' : 'audience';
  r.pub.players.push({ key, name, look: role === 'player' ? freeLook(r) : r.pub.players.length % MAX_PLAYERS, role, vip: false, connected: true, score: 0, joinedAt: now });
  r.pids[pid] = key;
  r.lastSeen[key] = now;
  ensureVip(r);
  return { ok: true, key, rejoined: false };
}

/** A sign of life from a device. Returns true if that changed what everyone sees. */
export function touch(r: HostRoom, pid: string, now: number): boolean {
  const key = r.pids[pid];
  if (!key) return false;
  r.lastSeen[key] = now;
  const p = playerByKey(r, key);
  if (!p || p.connected) return false;
  for (const q of r.pub.players) if (q === p || q.phone === key) q.connected = true;
  return true;
}

/** Mark quiet phones as away. Returns true if anything changed. */
export function sweep(r: HostRoom, now: number): boolean {
  let changed = false;
  for (const p of r.pub.players) {
    if (p.bot) continue;
    // Without a phone they're simply in the room.
    const on = (p.listed && !p.held && !p.phone) || now - (r.lastSeen[p.phone ?? p.key] ?? 0) < AWAY_MS;
    if (on !== p.connected) {
      p.connected = on;
      changed = true;
    }
  }
  return changed;
}

/** The first seated player (by join time) is VIP; the next one inherits it. */
export function ensureVip(r: HostRoom): void {
  // With a family list, the host is whoever said so, not whoever was quickest.
  const players = seated(r).filter((p) => !p.bot && !p.phone && !p.listed);
  for (const p of r.pub.players) if (p.role !== 'player' || p.bot || p.phone) p.vip = false;
  if (r.pub.players.some((p) => p.vip)) return;
  const first = players.slice().sort((a, b) => a.joinedAt - b.joinedAt)[0];
  if (first) first.vip = true;
}

/** Hand the crown, and with it the host's phone, to someone else with their own phone. During a game, only when the shell has taken them out of it. */
export function makeVip(r: HostRoom, key: string, midGame = false): boolean {
  const p = playerByKey(r, key);
  if (!p || p.role !== 'player' || p.bot || p.phone || (p.listed && !p.held) || (r.pub.phase !== 'lobby' && !midGame)) return false;
  for (const q of r.pub.players) q.vip = q === p;
  return true;
}

export function isVip(r: HostRoom, pid: string): boolean {
  const key = r.pids[pid];
  return !!key && !!playerByKey(r, key)?.vip;
}

/**
 * Remove a player for good: their device and name can't rejoin this room. Names on
 * their phone go too. A name on someone else's phone is just taken off it.
 */
export function kick(r: HostRoom, key: string): void {
  if (playerByKey(r, key)?.listed) return release(r, key);
  const guest = !!playerByKey(r, key)?.phone;
  freeCrew(r, key);
  r.pub.players = r.pub.players.filter((p) => p.key !== key && p.phone !== key);
  if (guest) return;
  for (const [pid, k] of Object.entries(r.pids)) {
    if (k === key) {
      delete r.pids[pid];
      r.banned.push(pid);
    }
  }
  r.banned.push(key);
  delete r.lastSeen[key];
  ensureVip(r);
}

/** Names from the list outlive the phone they were on; other names go with it. */
function freeCrew(r: HostRoom, owner: string): void {
  for (const p of r.pub.players) if (p.phone === owner && p.listed) delete p.phone;
  r.pub.players = r.pub.players.filter((p) => p.phone !== owner);
}

/** Take the phone off a name on the family list. They keep their seat, and anyone can pick the name again. */
export function release(r: HostRoom, key: string): void {
  const p = playerByKey(r, key);
  if (!p?.listed) return;
  for (const [pid, k] of Object.entries(r.pids)) if (k === key) delete r.pids[pid];
  delete r.lastSeen[key];
  delete p.held;
  delete p.phone;
  p.vip = false;
  p.connected = true;
  freeCrew(r, key);
  ensureVip(r);
}

/** Give everyone on the family list a seat, and drop whoever is no longer on it. */
export function seatFamily(r: HostRoom, people: Array<{ id: string; name: string; out?: boolean }>, now: number): void {
  const gone = r.pub.players.filter((p) => p.listed && !people.some((x) => x.id === p.key));
  const pids = Object.keys(r.pids).filter((pid) => gone.some((p) => p.key === r.pids[pid]));
  r.dropped = [...(r.dropped ?? []).filter((pid) => !pids.includes(pid)), ...pids];
  for (const p of gone) release(r, p.key);
  r.pub.players = r.pub.players.filter((p) => !gone.includes(p));
  r.pub.family = people.length > 0;
  people.forEach((x, i) => {
    if (playerByKey(r, x.id)) return;
    // Somebody who'd already joined by that name becomes the one on the list.
    const had = r.pub.players.find((p) => !p.listed && !p.bot && !p.vip && p.name.toLowerCase() === x.name.toLowerCase());
    if (had && r.pub.phase === 'lobby') {
      const old = had.key;
      Object.assign(had, { key: x.id, listed: true, role: x.out ? 'out' : 'player' });
      if (!had.phone) had.held = true;
      for (const q of r.pub.players) if (q.phone === old) q.phone = x.id;
      for (const [pid, k] of Object.entries(r.pids)) if (k === old) r.pids[pid] = x.id;
      r.lastSeen[x.id] = r.lastSeen[old] ?? 0;
      delete r.lastSeen[old];
      return;
    }
    const role: Role = x.out ? 'out' : r.pub.phase === 'lobby' ? 'player' : 'audience';
    r.pub.players.push({ key: x.id, name: x.name, look: freeLook(r), role, vip: false, connected: true, score: 0, joinedAt: now + i, listed: true });
  });
  ensureVip(r);
}

/** A host who was on the list keeps their phone and the job when the list goes. */
export function unlistHost(r: HostRoom, keyFor: (pid: string) => string): void {
  const p = r.pub.players.find((q) => q.vip && q.listed);
  const pid = p && Object.keys(r.pids).find((k) => r.pids[k] === p.key);
  if (!p || !pid) return;
  const old = p.key;
  p.key = keyFor(pid);
  delete p.listed;
  delete p.held;
  for (const q of r.pub.players) if (q.phone === old) q.phone = p.key;
  r.pids[pid] = p.key;
  r.lastSeen[p.key] = r.lastSeen[old] ?? 0;
  delete r.lastSeen[old];
}

/** "I'm the host" on a room with a family list. They get a seat of their own, off the list. */
export function joinHost(r: HostRoom, pid: string, rawName: string, now: number, keyFor: (pid: string) => string): JoinResult {
  const mine = r.pids[pid] ? playerByKey(r, r.pids[pid]) : undefined;
  if (mine) return join(r, pid, mine.name, now, keyFor);
  let name = cleanName(rawName) || 'Host';
  if (r.pub.players.some((p) => p.listed && p.name.toLowerCase() === name.toLowerCase())) return { ok: false, error: `${name} is on the list to play. Pick another name to host.` };
  const old = r.pub.players.find((p) => p.vip);
  if (!old) {
    for (const p of r.pub.players.filter((q) => !q.listed && q.name.toLowerCase() === name.toLowerCase())) kick(r, p.key);
    if (r.pub.settings.filter) name = censor(name);
    const key = keyFor(pid);
    r.pub.players.push({ key, name, look: freeLook(r), role: 'player', vip: true, connected: true, score: 0, joinedAt: now });
    r.pids[pid] = key;
    r.lastSeen[key] = now;
    return { ok: true, key, rejoined: false };
  }
  if (old.listed || now - (r.lastSeen[old.key] ?? 0) < AWAY_MS) return { ok: false, error: `${old.name} is already the host. Pick your name instead, or change the host in Settings on the TV.` };
  // The host has a new phone.
  for (const [p, k] of Object.entries(r.pids)) if (k === old.key) delete r.pids[p];
  r.pids[pid] = old.key;
  old.name = name;
  touch(r, pid, now);
  return { ok: true, key: old.key, rejoined: true };
}

/** A phone leaves the lobby on purpose (not banned; it can join again). */
export function leave(r: HostRoom, pid: string): void {
  const key = r.pids[pid];
  if (!key) return;
  if (playerByKey(r, key)?.listed) return release(r, key);
  if (r.pub.phase !== 'lobby') return;
  freeCrew(r, key);
  r.pub.players = r.pub.players.filter((p) => p.key !== key);
  delete r.pids[pid];
  delete r.lastSeen[key];
  ensureVip(r);
}

/** Everyone playing on this player's phone, its owner first. */
export const onPhone = (players: Player[], owner: string): Player[] => [...players.filter((p) => p.key === owner), ...players.filter((p) => p.phone === owner)];

export type AddResult = { ok: true; key: string } | { ok: false; error: string };

/** Add a name to a phone, for people sharing it. They get a seat and a score like anyone else. */
export function addName(r: HostRoom, owner: string, rawName: string, now: number): AddResult {
  const p = playerByKey(r, owner);
  if (r.pub.phase !== 'lobby') return { ok: false, error: 'You can add names once this game is over.' };
  if (!p || p.role !== 'player' || p.phone) return { ok: false, error: 'You need a seat first.' };
  let name = cleanName(rawName);
  if (r.pub.settings.filter) name = censor(name);
  if (!name.replace(/[*\s]/g, '')) return { ok: false, error: 'Pick a different name.' };
  const same = r.pub.players.find((q) => q.name.toLowerCase() === name.toLowerCase());
  if (same?.listed && same !== p && !same.vip && !same.phone && (!same.held || !same.connected)) {
    // Off the family list: they already have a seat, and now they have a phone to play from.
    const crew = r.pub.players.filter((q) => q.phone === same.key);
    release(r, same.key);
    for (const q of [same, ...crew]) q.phone = owner;
    same.role = 'player';
    same.connected = p.connected;
    return { ok: true, key: same.key };
  }
  if (same) return { ok: false, error: `"${name}" is already here. Pick another name.` };
  if (seated(r).length >= MAX_PLAYERS) return { ok: false, error: `All ${MAX_PLAYERS} seats are taken.` };
  let n = 1;
  while (r.pub.players.some((q) => q.key === `${owner}-${n}`)) n++;
  const key = `${owner}-${n}`;
  r.pub.players.push({ key, name, look: freeLook(r), role: 'player', vip: false, connected: p.connected, score: 0, joinedAt: now, phone: owner });
  return { ok: true, key };
}

/** Take a name off a phone. Only from that phone, and only in the lobby. */
export function dropName(r: HostRoom, owner: string, key: string): boolean {
  const p = playerByKey(r, key);
  if (r.pub.phase !== 'lobby' || p?.phone !== owner) return false;
  if (p.listed) {
    release(r, key);
    return true;
  }
  r.pub.players = r.pub.players.filter((p) => p.key !== key);
  return true;
}

export const BOT_NAMES = ['Robo Rita', 'Bolt', 'Chip', 'Sprocket', 'Widget', 'Pixel', 'Gizmo', 'Dot Matrix'];
export const bots = (r: HostRoom): Player[] => seated(r).filter((p) => p.bot);

/** Bots fill in for a short-handed table, so none join one this big. */
export const BOT_SEATS = 8;

/** Seat a computer player. Only in the lobby, and only at a small table. */
export function addBot(r: HostRoom, now: number): Player | null {
  if (r.pub.phase !== 'lobby' || seated(r).length >= BOT_SEATS) return null;
  const taken = new Set(r.pub.players.map((p) => p.name.toLowerCase()));
  const name = BOT_NAMES.find((n) => !taken.has(n.toLowerCase())) ?? `Bot ${bots(r).length + 1}`;
  let n = 1;
  while (r.pub.players.some((p) => p.key === `bot${n}`)) n++;
  const p: Player = { key: `bot${n}`, name, look: freeLook(r), role: 'player', vip: false, connected: true, score: 0, joinedAt: now, bot: true };
  r.pub.players.push(p);
  return p;
}

/** Remove the most recently added bot. */
export function removeBot(r: HostRoom): boolean {
  const b = bots(r).sort((x, y) => y.joinedAt - x.joinedAt)[0];
  if (!b || r.pub.phase !== 'lobby') return false;
  r.pub.players = r.pub.players.filter((p) => p !== b);
  return true;
}

/** Back at the menu, audience members take any free seats (oldest first). */
export function seatAudience(r: HostRoom): void {
  for (const a of audience(r).sort((x, y) => x.joinedAt - y.joinedAt)) {
    if (seated(r).length >= MAX_PLAYERS) break;
    // Somebody who only sat a game out keeps their look, unless it's been taken.
    if (seated(r).some((p) => p.look === a.look)) a.look = freeLook(r);
    a.role = 'player';
  }
  ensureVip(r);
}

/** Players a game has no room for watch it as the audience. They get their seats and scores back at the menu. */
export function benchExtras(r: HostRoom, extras: Player[]): void {
  for (const p of extras) if (!p.bot) p.role = 'audience';
  ensureVip(r);
}

/** Add a finished game's points to everyone's running score. */
export function applyResult(r: HostRoom, result: GameResult): void {
  for (const p of r.pub.players) if (p.role === 'player') p.score += Math.round(result.points[p.key] ?? 0);
  r.pub.result = result;
  r.pub.played.push(result.gameId);
}

export function resetScores(r: HostRoom): void {
  for (const p of r.pub.players) p.score = 0;
  r.pub.played = [];
  r.pub.result = null;
}

/** Players ranked by running score, with shared places for ties. */
export function standings(players: Player[]): Array<{ p: Player; place: number }> {
  // With a family list it's everyone on it, whoever's sitting out included, and not the host.
  const family = players.some((p) => p.listed);
  const sorted = players.filter((p) => (family ? p.listed : p.role === 'player')).sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  return sorted.map((p) => ({ p, place: sorted.findIndex((q) => q.score === p.score) + 1 }));
}
