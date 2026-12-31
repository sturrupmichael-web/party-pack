/**
 * The TV (host screen). Authoritative: it owns the room, the running game's
 * state, every timer and all scoring, and broadcasts what phones may see.
 * Phones only send names, inputs and VIP actions.
 */
import '../styles/base.css';
import '../styles/tv.css';
import '../styles/festive.css';
import '../styles/themes.css';
import '../styles/slides.css';
import '../styles/fonts.css';
import QRCode from 'qrcode';
import type { GameCtx, GameModule, View, HostViewCtx, Who } from '../core/game';
import { type HostMsg, type PeopleAction, type PhoneMsg, type StatePayload, type VipAction, isRoomCode, makeRoomCode, normalizeRoomCode, pidKey, wire } from '../core/protocol';
import {
  type Opening,
  BOT_SEATS,
  type HostRoom,
  MAX_PLAYERS,
  type Player,
  type TimerMode,
  addBot,
  addName,
  applyResult,
  benchExtras,
  bots,
  cleanName,
  dropName,
  isVip,
  join,
  joinHost,
  kick,
  leave,
  makeVip,
  newRoom,
  playerByKey,
  release,
  removeBot,
  resetScores,
  seatAudience,
  seatFamily,
  seated,
  standings,
  sweep,
  touch,
  unlistHost,
} from '../core/room';
import { MAX_CAPTAINS, MIN_CAPTAINS, TEAM_NAME_MAX, cleanTeam, crewOf, follow, forget, move, parseCaptains, pick, pool, restart, setCaptains, settle, undoPick, upNow } from '../core/draft';
import { hostInput } from '../core/hosted';
import { grade } from '../core/ledger';
import { type Night, addPeople, changeTheme, clearPoints, findPerson, introDue, lapsed, newNight, parseNames, pickingOrder, ranked, rulesDue, startOver, tally } from '../core/night';
import { phoneOf } from '../core/share';
import { BUILD } from '../core/build';
import { censor } from '../core/profanity';
import { mulberry32, shuffle } from '../core/rng';
import { type Theme, asTheme, hasGifts, setTheme, theme, themeOptions } from '../core/theme';
import { GAMES, canShare, countedAll, gameById, nextUp, pickerGames, seatsFor, shownPick } from '../games';
import { trackPresence } from '../net/presence';
import { type Transport, createTransport, hasSupabase } from '../net/transport';
import { avatar, color } from '../ui/avatars';
import { keepAwake } from '../ui/awake';
import { draftScreen } from '../ui/draft';
import { el, esc, fitStage, store } from '../ui/dom';
import { type Finisher, crownScreen } from '../ui/crown';
import { dressUp, endLabel, packName } from '../ui/festive';
import { elephantRecap, elephantScreen } from '../ui/elephant';
import { introScreen, preloadIntro } from '../ui/intro';
import { peopleHtml, wirePeople } from '../ui/people';
import { Sfx } from '../ui/sfx';
import { showSlide } from '../ui/slides';
import { clock } from '../ui/components';

const SAVE_KEY = 'partypack.host.v1';
const SAVE_MAX_AGE = 4 * 3600 * 1000;

interface Saved {
  room: HostRoom;
  game: unknown;
  at: number;
  build?: number;
}

function loadSaved(): Saved | null {
  try {
    const s = JSON.parse(store.get(SAVE_KEY) ?? 'null') as Saved | null;
    if (s && Date.now() - s.at < SAVE_MAX_AGE && isRoomCode(s.room?.pub?.room)) return s;
  } catch {
    /* ignore */
  }
  return null;
}

/** The theme this laptop was last on, for the next room. */
const THEME_KEY = 'partypack.theme';
setTheme(asTheme(store.get(THEME_KEY)));
dressUp();

// The family list and the evening's points (core/night.ts): this browser only, and not tied to a room.
const NIGHT_KEY = 'partypack.family.v1';
function loadNight(): Night {
  try {
    const n = JSON.parse(store.get(NIGHT_KEY) ?? 'null') as Night | null;
    if (n && Array.isArray(n.people) && Array.isArray(n.games)) return { ...newNight(), ...n };
  } catch {
    /* ignore */
  }
  return newNight();
}
const night = loadNight();
/** The list was from another night, so this one starts without it. */
const newEvening = lapsed(night, Date.now());
if (newEvening) startOver(night);

/** Everyone on the list, plus the host, has to fit. */
const FAMILY_MAX = MAX_PLAYERS - 1;
/** A link with #family=Ann,Bob adds those names. They never leave the browser, and go from the address bar at once. */
function namesFromLink(): boolean {
  const hash = location.hash;
  const m = /[#&]family=([^&]*)/.exec(hash);
  if (!m && !/[#&]captains=/.test(hash)) return false;
  let names: string[] = [];
  try {
    if (m) names = parseNames(decodeURIComponent(m[1].replace(/\+/g, ' ')));
  } catch {
    /* a mangled link */
  }
  history.replaceState(null, '', location.pathname + location.search);
  night.at = Date.now();
  const had = night.people.length;
  addPeople(night, names.filter((n) => !findPerson(night, n)).slice(0, Math.max(0, FAMILY_MAX - had)), Math.random);
  captainsFromLink(hash);
  return true;
}
const fromLink = namesFromLink();

/** #captains=Ann:The Ants,Bob:The Bees names the captains and their teams, the same private way. */
function captainsFromLink(hash: string): boolean {
  const m = /[#&]captains=([^&]*)/.exec(hash);
  if (!m) return false;
  try {
    const list = parseCaptains(decodeURIComponent(m[1].replace(/\+/g, ' ')));
    if (new Set(list.map((c) => c.captain.toLowerCase())).size !== list.length || list.length < MIN_CAPTAINS) return false;
    addPeople(night, list.map((c) => c.captain).filter((n) => !findPerson(night, n)).slice(0, Math.max(0, FAMILY_MAX - night.people.length)), Math.random);
    const people = list.map((c) => findPerson(night, c.captain));
    if (!people.every((p) => !!p)) return false;
    night.draft = setCaptains(night.draft, list.map((c, i) => ({ captain: people[i]!.id, name: c.name || `Team ${people[i]!.name}` })));
  } catch {
    return false;
  }
  return true;
}

const params = new URLSearchParams(location.search);
const base = import.meta.env.BASE_URL;
const sfx = new Sfx();
const rand = mulberry32((Date.now() ^ 0x9e3779b9) >>> 0);

let room!: HostRoom;
let game: { mod: GameModule; state: any } | null = null;
let transport!: Transport;

// ---- DOM skeleton -------------------------------------------------------------
const app = document.getElementById('app')!;
const stage = el('div', 'stage');
app.append(stage);
fitStage(stage);

const header = el('header', 'tv-head');
const brand = el('div', 'brand');
function setBrand(): void {
  const n = packName();
  const html = `<span class="logo">${n.logo}</span><span>${n.first} <b>${n.second}</b></span>`;
  brand.classList.toggle('long', `${n.first} ${n.second}`.length > 18);
  if (brand.innerHTML !== html) brand.innerHTML = html;
}
const timerBox = el('div', 'tv-timer hidden', `<svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="52"/><circle class="arc" cx="60" cy="60" r="52"/></svg><span class="secs"></span>`);
const corner = el('div', 'corner');
const tools = el('div', 'tools');
header.append(brand, timerBox, tools);
const main = el('main', 'tv-main');
const footer = el('footer', 'tv-foot');
const toast = el('div', 'toast hidden');
const modal = el('div', 'modal hidden');
stage.append(header, main, corner, footer, toast, modal);

const soundBtn = el('button', 'iconbtn', '');
const setSoundIcon = () => (soundBtn.textContent = sfx.enabled ? '🔊' : '🔇');
setSoundIcon();
soundBtn.title = 'Sound on/off';
soundBtn.addEventListener('click', () => {
  sfx.unlock();
  sfx.setEnabled(!sfx.enabled);
  setSoundIcon();
});
const settingsBtn = el('button', 'iconbtn', '⚙');
settingsBtn.title = 'Settings';
settingsBtn.addEventListener('click', () => openSettings());
const fsBtn = el('button', 'iconbtn', '⛶');
fsBtn.title = 'Full screen';
fsBtn.addEventListener('click', () => {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.().catch(() => {});
});
// Stop the game from the TV: back to the lobby, everyone stays in the room.
const endBtn = el('button', 'endbtn hidden', '⏹ End game');
endBtn.title = 'Stop this game and go back to the lobby';
endBtn.addEventListener('click', () => askEnd());
const peopleBtn = el('button', 'iconbtn', '👥');
peopleBtn.title = 'People and teams';
peopleBtn.setAttribute('aria-label', 'People and teams');
peopleBtn.addEventListener('click', () => openPeople());
tools.append(peopleBtn, soundBtn, fsBtn, settingsBtn, endBtn);

/** First press arms it, a second press within a few seconds ends the game. */
let endArmed = 0;
function askEnd(): void {
  if (room.pub.phase !== 'game') return;
  if (canKeep()) return openEnd();
  if (Date.now() - endArmed > 3000) {
    endArmed = Date.now();
    endBtn.textContent = 'Click again to end';
    endBtn.classList.add('armed');
    showToast('End this game? Press again to go back to the lobby. Points from this game are not kept.', 3000);
    setTimeout(() => {
      if (Date.now() - endArmed >= 3000) {
        endBtn.textContent = '⏹ End game';
        endBtn.classList.remove('armed');
      }
    }, 3100);
    return;
  }
  endArmed = 0;
  endBtn.textContent = '⏹ End game';
  endBtn.classList.remove('armed');
  doAction({ act: 'menu' });
}

document.addEventListener('pointerdown', () => sfx.unlock());

function showToast(text: string, ms = 3000): void {
  toast.textContent = text;
  toast.classList.remove('hidden');
  clearTimeout((showToast as any).t);
  (showToast as any).t = setTimeout(() => toast.classList.add('hidden'), ms);
}

// ---- Game context ------------------------------------------------------------
function ctx(): GameCtx {
  return {
    now: Date.now(),
    rand,
    timer: room.pub.settings.timer,
    filter: room.pub.settings.filter,
    active: seated(room)
      // Family rooms take people out by hand, so a phone that's asleep doesn't cost anyone their turn.
      .filter((p) => p.connected || p.listed)
      .map((p) => p.key),
    lastTeams: room.lastTeams,
    crews: room.pub.family && night.draft?.done ? night.draft.crews : undefined,
    phones: phonesNow(),
  };
}

/** The connected phone each player is on. The host's isn't one to pass round: it has the answers. */
function phonesNow(): Record<string, string> {
  const on = room.pub.players.filter((p) => !p.phone && !p.bot && p.connected && !p.vip && p.key !== room.pub.mc && (!p.listed || p.held)).map((p) => p.key);
  return Object.fromEntries(room.pub.players.filter((p) => on.includes(phoneOf(p))).map((p) => [p.key, phoneOf(p)]));
}

function whoOf(p: Player): Who {
  return { key: p.key, role: p.key === room.pub.mc ? 'host' : p.role === 'player' ? 'player' : 'audience' };
}

// ---- Broadcasting ------------------------------------------------------------
let lastSend = 0;
let pending: number | undefined;

function payload(): StatePayload {
  const c = ctx();
  const priv: Record<string, unknown> = {};
  let gamePub: unknown = null;
  if (game && room.pub.phase === 'game') {
    gamePub = game.mod.logic.publicState(game.state, c);
    for (const p of room.pub.players) {
      const v = game.mod.logic.privateState(game.state, whoOf(p), c);
      if (v != null) priv[p.key] = v;
    }
  }
  const devices = Object.fromEntries(Object.entries(room.pids).map(([pid, key]) => [pidKey(pid), key]));
  return { room: room.pub, game: gamePub, priv, devices, teams: teamsNow(), hostNow: c.now, build: BUILD };
}

/** The teams people can be moved between: the running game's, or between games the drafted ones. */
function teamsNow(): Array<{ name: string; keys: string[] }> | null {
  if (!room.pub.family) return null;
  if (room.pub.phase === 'game') return game?.mod.logic.night?.teams(game.state) ?? null;
  return night.draft?.done ? night.draft.crews.map(({ name, keys }) => ({ name, keys })) : null;
}

/** Send state now, or soon if we just sent (Realtime has a message budget). */
function broadcast(): void {
  const send = () => {
    pending = undefined;
    lastSend = performance.now();
    const p = payload();
    transport.send(wire('state', 'host', p));
    save();
    render(p);
  };
  if (performance.now() - lastSend > 150) send();
  else pending ??= window.setTimeout(send, 150);
}

function save(): void {
  try {
    const s: Saved = { room, game: game ? { id: game.mod.logic.id, state: game.state } : null, at: Date.now(), build: BUILD };
    store.set(SAVE_KEY, JSON.stringify(s));
    store.set(NIGHT_KEY, JSON.stringify(night));
  } catch {
    /* ignore */
  }
}

function sendTo(type: 'err' | 'kicked', to: string, text = ''): void {
  transport.send(type === 'err' ? (wire('err', 'host', { to, text }) as HostMsg) : (wire('kicked', 'host', { to }) as HostMsg));
}

// ---- Incoming ------------------------------------------------------------------
function onMessage(raw: unknown): void {
  const msg = raw as PhoneMsg;
  if (!msg || typeof msg.from !== 'string' || msg.from === 'host' || typeof msg.type !== 'string') return;
  const pid = msg.from;
  const now = Date.now();
  if (room.banned.includes(pid)) {
    if (msg.type === 'join' || (msg.type === 'hello' && msg.payload?.sync)) sendTo('kicked', pidKey(pid));
    return;
  }
  const woke = touch(room, pid, now);
  // A heartbeat from a phone somebody left in the room isn't an evening going on.
  if (msg.type !== 'hello') night.at = now;
  switch (msg.type) {
    case 'hello':
      if (woke || msg.payload?.sync) broadcast();
      return;
    case 'join': {
      if (msg.payload?.again && room.dropped?.includes(pid) && !room.pids[pid]) return sendTo('err', pidKey(pid), 'The host changed the list of names. Who are you?');
      room.dropped = room.dropped?.filter((p) => p !== pid);
      const res = letIn(pid, String(msg.payload?.name ?? ''), msg.payload?.host === true, now);
      if (!res.ok) return sendTo('err', pidKey(pid), res.error);
      if (!res.rejoined) sfx.join();
      return broadcast();
    }
    case 'leave':
      leave(room, pid);
      return broadcast();
    case 'input': {
      const key = room.pids[pid];
      if (!key || !game || room.pub.phase !== 'game' || msg.payload?.inst !== room.pub.inst) return;
      if (key === room.pub.mc) {
        if (hostInput(game.mod.logic, game.state, msg.payload.data, ctx())) afterChange();
        return;
      }
      // A shared phone says who it's speaking for, and may only speak for the names on it.
      const as = Array.isArray(msg.payload.as) ? msg.payload.as : [key];
      let changed = false;
      for (const k of as.slice(0, MAX_PLAYERS)) {
        const p = playerByKey(room, String(k));
        if (p && phoneOf(p) === key && game.mod.logic.onInput(game.state, whoOf(p), msg.payload.data, ctx())) changed = true;
      }
      if (changed) afterChange();
      return;
    }
    case 'seat': {
      const key = room.pids[pid];
      if (!key) return;
      const a = msg.payload;
      if (a?.act === 'drop') {
        if (dropName(room, key, String(a.key))) broadcast();
      } else if (a?.act === 'add') {
        const wrong = ensureListed(String(a.name ?? ''));
        if (wrong) return sendTo('err', key, wrong);
        const res = addName(room, key, String(a.name ?? ''), now);
        syncOut();
        if (!res.ok) return sendTo('err', key, res.error);
        sfx.join();
        broadcast();
      }
      return;
    }
    case 'draft': {
      const d = night.draft;
      if (!d || !room.pub.drafting) return;
      // The captain whose turn it is, on whichever phone they're using, or the host for anyone.
      const captain = playerByKey(room, d.crews[upNow(d)].captain);
      if (!isVip(room, pid) && (!captain || phoneOf(captain) !== room.pids[pid])) return;
      return draftPick(String(msg.payload?.key), Number(msg.payload?.n));
    }
    case 'vip':
      if (!isVip(room, pid)) return;
      return doAction(msg.payload, room.pids[pid]);
  }
}

// ---- The family list ------------------------------------------------------------------
const tidy = (raw: string): string => (room.pub.settings.filter ? censor(cleanName(raw)) : cleanName(raw));

/** With a family list, a new name joins the list. Returns what's wrong, if anything. */
function ensureListed(raw: string): string | null {
  const name = tidy(raw);
  if (!room.pub.family || !name || room.pub.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) return null;
  if (!name.replace(/[*\s]/g, '')) return 'Pick a different name.';
  if (night.people.length >= FAMILY_MAX) return `The list is full (${FAMILY_MAX} people and a host).`;
  addPeople(night, [name], Math.random);
  seatFamily(room, night.people, Date.now());
  showTotals();
  return null;
}

function letIn(pid: string, name: string, host: boolean, now: number) {
  if (room.pub.family && host) {
    const res = joinHost(room, pid, name, now, pidKey);
    // Started from the laptop, or the last host's phone has gone: this one runs the game from here.
    if (res.ok && game?.mod.logic.hosted && !playerByKey(room, room.pub.mc ?? '')) room.pub.mc = res.key;
    return res;
  }
  // Someone who already has a seat is only checking in.
  const wrong = room.pids[pid] ? null : ensureListed(name);
  if (wrong) return { ok: false as const, error: wrong };
  const res = join(room, pid, name, now, pidKey);
  syncOut();
  return res;
}

/** Picking your name in the lobby puts you back in, so the list has to agree. */
function syncOut(): void {
  for (const p of night.people) {
    if (playerByKey(room, p.id)?.role === 'player') delete p.out;
  }
}

/** The scoreboard in the room is the evening's. */
function showTotals(): void {
  if (!room.pub.family) return;
  for (const t of tally(night)) {
    const p = playerByKey(room, t.person.id);
    if (p) p.score = t.total;
  }
  room.pub.played = night.games.map((g) => g.id);
  if (room.pub.order) setOrder(true);
}

/** Who picks a gift when, or at a party without gifts, who won. */
function setOrder(on: boolean): void {
  room.pub.order = !on ? null : hasGifts() ? pickingOrder(night).map((t) => t.person.id) : finishers().map((r) => r.key);
}

/** Everyone who played, best first. With a family list, that's the evening's points, and otherwise the room's. */
function finishers(): Finisher[] {
  if (room.pub.family)
    return ranked(night).map((t) => ({ key: t.person.id, name: t.person.name, look: playerByKey(room, t.person.id)?.look ?? 0, total: t.total, games: t.games.map((g, i) => ({ ...g, icon: gameById(night.games[i].id)?.icon ?? '🎲' })) }));
  return standings(room.pub.players.filter((p) => !(p.vip && !p.score))).map(({ p }) => ({ key: p.key, name: p.name, look: p.look, total: p.score }));
}

/** Dress the evening as something else. Each theme keeps its own points on a family list. */
function wear(t: Theme): void {
  room.pub.settings.theme = t;
  setTheme(t);
  store.set(THEME_KEY, t);
  changeTheme(night, t);
}

/** Load the list into the room: at the start, and whenever it changes. */
function applyFamily(): void {
  seatFamily(room, night.people, Date.now());
  room.pub.draft = night.draft ?? null;
  room.pub.before = night.last?.length ?? 0;
  if (!night.draft) room.pub.drafting = false;
  showTotals();
}

const seatOf = (p: Player) => ({ key: p.key, name: p.name, ...(p.phone ? { phone: p.phone } : {}) });

/** The running game, if people can come and go in it. */
const openGame = () => (room.pub.phase === 'game' && game?.mod.logic.night ? { tools: game.mod.logic.night, s: game.state } : null);

/** Back to the team they left, or whoever shares their phone, or else the smallest. */
function homeTeam(g: NonNullable<ReturnType<typeof openGame>>, p: Player): number {
  const teams = g.tools.teams(g.s);
  const was = g.tools.ledger(g.s).was[p.key];
  if (teams[was]) return was;
  const drafted = game!.state.crews && night.draft ? crewOf(night.draft, p.key) : -1;
  if (teams[drafted]) return drafted;
  const mates = room.pub.players.filter((q) => q !== p && (q.phone ?? q.key) === (p.phone ?? p.key)).map((q) => q.key);
  const beside = teams.findIndex((t) => t.keys.some((k) => mates.includes(k)));
  return beside >= 0 ? beside : teams.reduce((best, t, i) => (t.keys.length < teams[best].keys.length ? i : best), 0);
}

/** The host's first name turns the room into one with a list. Whoever has already joined goes on it. */
function startList(names: string[], say: (t: string) => void): void {
  if (room.pub.phase !== 'lobby') return say('Finish this game first, then add the names.');
  while (removeBot(room));
  const here = [...seated(room), ...room.pub.players.filter((p) => p.role === 'audience')].filter((p) => !p.vip).map((p) => p.name);
  addPeople(night, here.slice(0, FAMILY_MAX), Math.random);
  resetScores(room);
  setOrder(false);
  applyFamily();
  // An empty list counts as none, so say so for the first name to have somewhere to go.
  room.pub.family = true;
  addNames(names, say);
  // Nothing usable was typed and nobody else is here, so it's still an ordinary room.
  room.pub.family = night.people.length > 0;
}

function addNames(names: string[], say: (t: string) => void): void {
  for (const raw of names) {
    const name = tidy(raw);
    if (findPerson(night, name)) {
      say(`${name} is already on the list.`);
      continue;
    }
    if (room.pub.players.some((p) => p.vip && p.name.toLowerCase() === name.toLowerCase())) {
      say(`${name} is hosting, so they don’t go on the list.`);
      continue;
    }
    const wrong = ensureListed(name);
    const id = findPerson(night, name)?.id;
    if (wrong || !id) {
      say(wrong ?? `${name} is already here.`);
      continue;
    }
    doPeople({ act: 'people', op: 'in', key: id }, say);
  }
}

/** Everyone off the list, with their points and teams, for a different group. */
function clearList(say: (t: string) => void): void {
  if (room.pub.phase !== 'lobby') return say('Finish this game first.');
  startOver(night);
  unlistHost(room, pidKey);
  resetScores(room);
  delete room.lastTeams;
  Object.assign(room.pub, { order: null, drafting: false });
  applyFamily();
  broadcast();
}

function doPeople(a: PeopleAction, say: (t: string) => void): void {
  night.at = Date.now();
  if (a.op === 'add' || a.op === 'again') {
    const names = a.op === 'again' ? (night.last ?? []) : parseNames(String(a.name ?? '').slice(0, 600));
    if (!names.length) return say('Enter a name.');
    if (room.pub.family) addNames(names, say);
    else startList(names, say);
    return broadcast();
  }
  if (!room.pub.family) return;
  if (a.op === 'new') return clearList(say);
  const g = openGame();
  const place = (p: Player, team: number | null): boolean => {
    if (!g) return true;
    const wrong = g.tools.place(g.s, seatOf(p), team, ctx());
    if (wrong) say(wrong);
    return !wrong;
  };
  const p = playerByKey(room, String(a.key));
  const person = night.people.find((x) => x.id === a.key);
  if (!p || !person) return;
  if (p.vip && a.op !== 'free') return say(`${p.name} is hosting. Hand that to someone else first.`);
  const playing = !!g && g.tools.teams(g.s).some((t) => t.keys.includes(p.key));
  const captain = night.draft?.crews.some((c) => c.captain === p.key);
  switch (a.op) {
    case 'out':
    case 'remove':
      if (a.op === 'remove' && captain) return say(`${p.name} is a captain. Choose another one first, under 🧢 on the laptop.`);
      if (playing && !place(p, null)) return;
      p.role = 'out';
      person.out = true;
      if (a.op === 'remove') {
        night.people = night.people.filter((x) => x !== person);
        if (night.draft) forget(night.draft, p.key);
        applyFamily();
        // An empty list is an ordinary room again.
        if (!night.people.length) Object.assign(room.pub, { order: null, played: [] });
      }
      break;
    case 'in':
      if (g && !playing && !place(p, homeTeam(g, p))) return;
      p.role = 'player';
      delete person.out;
      break;
    case 'team':
      if (!g) {
        if (room.pub.phase === 'game' || !night.draft?.done) return;
        if (captain) return say(`${p.name} is a captain, so they stay put.`);
        move(night.draft, p.key, Number(a.team));
        break;
      }
      if (!place(p, Number(a.team))) return;
      p.role = 'player';
      delete person.out;
      break;
    case 'free':
      if (p.vip) return say(`${p.name}'s phone is running the game.`);
      release(room, p.key);
      break;
    default:
      return;
  }
  if (night.draft) settle(night.draft, room.pub.players);
  showTotals();
  room.pub.rev = (room.pub.rev ?? 0) + 1;
  broadcast();
}

/** The game that's on has something worth keeping if it stops now. */
const canKeep = (): boolean => {
  const g = openGame();
  return !!room.pub.family && !!g && g.tools.ledger(g.s).rounds > 0;
};

function openEnd(): void {
  modal.innerHTML = `<div class="sheet"><h2>End ${esc(game!.mod.logic.title)} early?</h2><p>Everyone stays in the room either way.</p>
    <div class="sheet-actions"><button class="btn" data-end="close">Keep playing</button><button class="btn danger" data-end="drop">End, don't count it</button><button class="btn primary" data-end="keep">End and count the points so far</button></div></div>`;
  modal.classList.remove('hidden');
  modal.querySelectorAll<HTMLElement>('[data-end]').forEach((b) =>
    b.addEventListener('click', () => {
      closeModal();
      if (b.dataset.end !== 'close') doAction({ act: 'menu', keep: b.dataset.end === 'keep' });
    }),
  );
}

// ---- Bots ---------------------------------------------------------------------------
/** When each bot will act on the decision in front of it (host clock). */
let botDue: Record<string, number> = {};

/** Let any bot whose turn it is "think" for a moment, then send its move. */
function driveBots(now: number): boolean {
  const g = game;
  const brain = g?.mod.logic.bot;
  if (!g || !brain) return false;
  let changed = false;
  for (const b of bots(room)) {
    if (!brain.wants(g.state, b.key)) {
      delete botDue[b.key];
      continue;
    }
    if (botDue[b.key] == null) {
      botDue[b.key] = now + 900 + Math.random() * 1600;
      continue;
    }
    if (now < botDue[b.key]) continue;
    delete botDue[b.key];
    if (g.mod.logic.onInput(g.state, whoOf(b), brain.move(g.state, b.key, ctx()), ctx())) changed = true;
  }
  return changed;
}

// ---- Flow ------------------------------------------------------------------------
function afterChange(): void {
  if (game && game.mod.logic.isOver(game.state)) return finishGame();
  broadcast();
}

function doAction(a: VipAction, fromKey?: string): void {
  const say = (t: string) => (fromKey ? sendTo('err', fromKey, t) : showToast(t));
  night.at = Date.now();
  if (room.pub.intro) {
    // Only its own button moves on, so a double tap can't skip a slide.
    if (a?.act === 'intro') {
      if (!a.step || a.step === room.pub.intro.slide) endOpening(say);
    } else if (a?.act === 'menu') {
      room.pub.intro = null;
      broadcast();
    }
    return;
  }
  // While the captains pick, a stray Start does nothing.
  if (room.pub.drafting && a?.act !== 'draft' && a?.act !== 'people') {
    if (a?.act === 'menu') doDraft('close', say);
    return;
  }
  switch (a?.act) {
    case 'draft':
      return doDraft(a.op, say);
    case 'pick':
      if (room.pub.phase === 'lobby' && gameById(a.gameId)) {
        room.pub.picked = a.gameId;
        broadcast();
      }
      return;
    case 'start':
      if (room.pub.phase === 'lobby') return startGame(say);
      if (room.pub.phase === 'results') return toLobby();
      if (room.pub.phase === 'game') return doAction({ act: 'skip' }, fromKey);
      return;
    case 'skip':
      if (room.pub.phase === 'game' && game) {
        game.mod.logic.skip(game.state, ctx());
        return afterChange();
      }
      if (room.pub.phase === 'results') return toLobby();
      return;
    case 'menu':
      if (a.keep && canKeep()) return finishGame();
      if (room.pub.phase !== 'lobby') toLobby();
      return;
    case 'people':
      return doPeople(a, say);
    case 'order':
      if (room.pub.phase === 'results') toLobby();
      if (room.pub.phase !== 'lobby' || (hasGifts() && !room.pub.family)) return;
      setOrder(a.on === true);
      if (room.pub.order) sfx.fanfare();
      return broadcast();
    case 'flip':
      if (!room.pub.order || !hasGifts()) return;
      night.winnerLast = !night.winnerLast;
      setOrder(true);
      return broadcast();
    case 'theme': {
      const t = asTheme(a.theme);
      if (room.pub.phase !== 'lobby' || t === theme()) return;
      wear(t);
      setOrder(false);
      room.pub.played = [];
      showTotals();
      sfx.whoosh();
      return broadcast();
    }
    case 'older':
      if (room.pub.phase !== 'lobby') return;
      room.pub.settings.older = a.on === true;
      room.pub.picked = shownPick(room.pub.picked, room.pub.settings.older);
      return broadcast();
    case 'addBot':
      if (room.pub.phase !== 'lobby') return;
      if (!addBot(room, Date.now())) return say(`Bots only fill the first ${BOT_SEATS} seats.`);
      sfx.join();
      return broadcast();
    case 'removeBot':
      if (removeBot(room)) broadcast();
      return;
  }
}

// ---- Captains picking teams ----------------------------------------------------------
function draftPick(key: string, n: number): void {
  if (!night.draft || !room.pub.drafting || !pick(night.draft, key, n, room.pub.players)) return;
  if (pool(night.draft, room.pub.players).length) sfx.join();
  else sfx.fanfare();
  broadcast();
}

function doDraft(op: string, say: (t: string) => void): void {
  if (!room.pub.family) return;
  const d = night.draft;
  if (op === 'open') {
    if (room.pub.phase === 'results') toLobby();
    if (room.pub.phase !== 'lobby') return;
    if (!d) {
      say('Choose the captains on the laptop first.');
      return openCaptains();
    }
    setOrder(false);
    // The host comes first, then the teams.
    if (!d.done && introDue(night, Date.now())) return showOpening('host', 'draft');
    settle(d, room.pub.players);
    room.pub.drafting = true;
  } else if (op === 'close') room.pub.drafting = false;
  else if (!d || !room.pub.drafting) return;
  else if (op === 'undo') undoPick(d);
  else if (op === 'mix') {
    if (d.log.length) return;
    d.crews = shuffle(d.crews, rand);
  } else if (op === 'restart') restart(d);
  broadcast();
}

/** Who the captains are, and what their teams are called. */
function openCaptains(): void {
  const now = night.draft?.crews ?? [];
  const people = night.people.filter((p) => !playerByKey(room, p.id)?.vip);
  modal.innerHTML = `<form class="sheet"><h2>🧢 Captains and team names</h2><p class="muted">Two or three captains. Changing a captain starts the draft over. Changing a name doesn’t.</p>
    ${Array.from({ length: MAX_CAPTAINS }, (_, i) => `<div class="df-row"><select aria-label="Captain ${i + 1}"><option value="">No captain</option>${people.map((p) => `<option value="${p.id}" ${now[i]?.captain === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select><input aria-label="Team name ${i + 1}" maxlength="${TEAM_NAME_MAX}" placeholder="Team name" value="${esc(now[i]?.name ?? '')}" /></div>`).join('')}
    <p class="warn df-warn"></p><div class="sheet-actions"><button type="button" class="btn" data-act="close">Cancel</button><button class="btn primary">Save</button></div></form>`;
  modal.classList.remove('hidden');
  modal.querySelector('[data-act=close]')!.addEventListener('click', closeModal);
  modal.querySelector('form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    const list = [...modal.querySelectorAll('.df-row')]
      .map((row) => ({ captain: row.querySelector('select')!.value, name: cleanTeam(row.querySelector('input')!.value) }))
      .filter((c) => c.captain)
      .map((c) => ({ ...c, name: c.name || `Team ${night.people.find((p) => p.id === c.captain)!.name}` }));
    const wrong = list.length < MIN_CAPTAINS ? 'Choose at least two captains.' : new Set(list.map((c) => c.captain)).size < list.length ? 'Each captain can only have one team.' : '';
    if (wrong) return void (modal.querySelector('.df-warn')!.textContent = wrong);
    const first = !night.draft;
    room.pub.draft = night.draft = setCaptains(night.draft, list);
    closeModal();
    if (first && room.pub.phase === 'lobby') return doDraft('open', (t) => showToast(t));
    broadcast();
  });
}

/** The slides that open the evening, once each: meet the host, pick the teams, explain the gifts, play. */
function showOpening(slide: Opening['slide'], then: Opening['then']): void {
  const start = `Start ${gameById(room.pub.picked)?.logic.title ?? 'the game'}`;
  const next = then === 'draft' ? 'Next: pick the teams' : slide === 'host' && hasGifts() && rulesDue(night, Date.now()) ? 'Next: the gift exchange' : start;
  room.pub.intro = { slide, then, next };
  sfx.fanfare();
  broadcast();
}

function endOpening(say: (t: string) => void): void {
  const { slide, then } = room.pub.intro!;
  room.pub.intro = null;
  night[slide === 'rules' ? 'explained' : 'introduced'] = Date.now();
  if (then === 'draft') return doDraft('open', say);
  startGame(say);
  // Somebody may have left meanwhile, and then it's back to the lobby.
  broadcast();
}

function startGame(say: (t: string) => void): void {
  if (room.pub.order || room.pub.drafting) return;
  const mod = gameById(room.pub.picked);
  if (!mod || !mod.available) return say('That game is coming in a later update.');
  const inOrder = seatsFor(mod, seated(room));
  // People come before bots if the game can't fit everyone.
  const players = inOrder.length > mod.logic.maxPlayers ? [...inOrder.filter((p) => !p.bot), ...inOrder.filter((p) => p.bot)] : inOrder;
  const { minPlayers, maxPlayers, title } = mod.logic;
  if (!players.some((p) => !p.bot)) return say('Someone needs to join on a phone first.');
  if (players.length < minPlayers) return say(`${title} needs at least ${minPlayers} players${mod.logic.hosted ? ' and a host' : leftOut(mod)}.`);
  // Before the family's first game of the evening: whoever is hosting, unless the draft opened with them, and the gifts.
  if (room.pub.family && mod.logic.hosted) {
    if (introDue(night, Date.now())) return showOpening('host', 'game');
    if (hasGifts() && rulesDue(night, Date.now())) return showOpening('rules', 'game');
  }
  benchExtras(room, players.slice(maxPlayers));
  const seats = players.slice(0, maxPlayers).map((p) => ({ key: p.key, name: p.name, ...(p.phone ? { phone: p.phone } : {}) }));
  game = { mod, state: mod.logic.setup(seats, ctx()) };
  botDue = {};
  room.pub.phase = 'game';
  room.pub.gameId = mod.logic.id;
  room.pub.mc = mod.logic.hosted ? (seated(room).find((p) => p.vip)?.key ?? null) : null;
  room.pub.inst = Math.random().toString(36).slice(2, 10);
  room.pub.result = null;
  broadcast();
}

/** Why a game counts fewer players than there are seats filled. */
function leftOut(mod: GameModule): string {
  if (!canShare(mod) && seated(room).some((p) => p.phone)) return ', each on their own phone';
  return !mod.logic.bot && bots(room).length ? ' (no bots)' : '';
}

function keepTeams(): void {
  // Whoever was moved during the game stays moved.
  if (night.draft?.done && game?.state.crews) follow(night.draft, game.mod.logic.night!.teams(game.state).map((t) => t.keys));
  if (game?.mod.logic.id === 'halls') room.lastTeams = game.mod.logic.night!.teams(game.state).map((t) => [...t.keys]);
}

function finishGame(): void {
  if (!game) return;
  keepTeams();
  const { id, title, night: tools, ownScoreboard, results } = game.mod.logic;
  if (room.pub.family) {
    // Only the games that keep a ledger count toward the evening.
    const g = tools && grade(tools.ledger(game.state));
    if (!g) {
      showToast(tools ? 'That game stopped before the first round was over, so it doesn’t count.' : `${title} doesn’t count toward the evening’s points.`, 6000);
      return toLobby();
    }
    night.games.push({ id, title, ...g });
    room.pub.result = { gameId: id, title, points: Object.fromEntries(night.people.map((p) => [p.id, g.points[p.id] ?? g.typical])) };
    showTotals();
    room.pub.picked = nextUp(id, room.pub.played, room.pub.settings.older) ?? id;
  } else {
    applyResult(room, { gameId: id, title, points: results(game.state) });
    room.pub.picked = nextUp(id, room.pub.played, room.pub.settings.older) ?? id;
    if (ownScoreboard) return toLobby();
  }
  room.pub.phase = 'results';
  room.pub.gameId = null;
  room.pub.inst = null;
  game = null;
  sfx.fanfare();
  broadcast();
}

function toLobby(): void {
  keepTeams();
  game = null;
  room.pub.mc = null;
  room.pub.phase = 'lobby';
  room.pub.gameId = null;
  room.pub.inst = null;
  seatAudience(room);
  broadcast();
}

// ---- Keyboard: the host can do everything the VIP can ----------------------------
document.addEventListener('keydown', (e) => {
  sfx.unlock();
  if (!modal.classList.contains('hidden')) {
    if (e.key === 'Escape') closeModal();
    return;
  }
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
  if (room.pub.order) {
    if (e.key === 'Escape') doAction({ act: 'order', on: false });
    return;
  }
  if (room.pub.drafting) {
    if (e.key === 'Escape') doAction({ act: 'draft', op: 'close' });
    return;
  }
  if (room.pub.intro) {
    if (e.key === 'Escape') doAction({ act: 'menu' });
    else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) doAction({ act: 'intro' });
    }
    return;
  }
  const ph = room.pub.phase;
  if (ph === 'lobby' && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) {
    const list = pickerGames(room.pub.settings.older);
    const i = list.findIndex((g) => g.logic.id === room.pub.picked);
    const n = list.length;
    const j = (i + (e.key === 'ArrowRight' ? 1 : n - 1)) % n;
    doAction({ act: 'pick', gameId: list[j].logic.id });
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    // Moving on here would mark somebody wrong, so that takes a button.
    if (ph === 'game' && game?.mod.logic.host?.judging?.(game.state)) return showToast('Waiting for the host to judge. Use their phone, or the buttons below.');
    doAction({ act: 'start' });
  } else if (e.key === 'Escape' && ph !== 'lobby') {
    if (ph === 'game') return askEnd();
    doAction({ act: 'menu' });
  }
});

// ---- Rendering -------------------------------------------------------------------
let joinShort = '';
let qrBig = '';
let qrSmall = '';
let current: { key: string; view: View<HostViewCtx>; box: HTMLElement; slide?: string } | null = null;
let lastShell = '';
let lastPlayers = '';
/** Realtime channel is subscribed. */
let live = false;

function render(p: StatePayload): void {
  renderCorner();
  dressUp(room.pub);
  setBrand();
  const ph = room.pub.phase;
  if (ph !== 'lobby') stage.classList.remove('introducing');
  if (ph === 'game' && game) {
    const view = game.mod.views.host;
    const c: HostViewCtx = { pub: p.game, players: room.pub.players, sfx };
    const key = `${room.pub.inst}:${view.key(c)}`;
    if (!current || current.key !== key || lastShell !== 'game') {
      const box = el('div', 'game-screen');
      const next = view.slide?.(c);
      // From the menu, the game's name comes first. After a refresh, straight back to where it was.
      const slide = !next || !lastShell || next.id === current?.slide ? null : current ? next : { ...next, how: 'ribbon' as const, label: game.mod.logic.title };
      showSlide(main, box, slide);
      view.mount(box, c);
      current = { key, view, box, slide: next?.id };
    } else view.update?.(current.box, c);
    lastShell = 'game';
    setTimer((p.game as any)?.timer ?? null, p.hostNow);
    renderHostBar(p.game);
    endBtn.classList.remove('hidden');
    return;
  }
  endBtn.classList.add('hidden');
  setTimer(null, 0);
  current = null;
  stage.classList.toggle('introducing', !!room.pub.intro);
  if (room.pub.intro) {
    const host = room.pub.players.find((p) => p.vip)?.name ?? 'Michael';
    const { slide, next } = room.pub.intro;
    const now = `intro:${host}:${slide}:${next}`;
    if (now === lastPlayers) return;
    lastPlayers = now;
    const go = () => doAction({ act: 'intro', step: slide });
    main.replaceChildren(slide === 'rules' ? elephantScreen(hostName(), !!night.winnerLast, next, go) : introScreen(host, next, go));
    footer.innerHTML = '';
    return;
  }
  const sig = JSON.stringify([ph, room.pub.players, room.pub.picked, room.pub.result, qrBig, room.pub.settings, live, room.pub.order, room.pub.drafting, room.pub.draft]);
  if (sig === lastPlayers && lastShell === ph) return;
  lastPlayers = sig;
  lastShell = ph;
  if (ph === 'lobby' && room.pub.drafting && room.pub.draft) renderDraft();
  else if (ph === 'lobby' && room.pub.order) renderOrder();
  else if (ph === 'lobby') renderLobby();
  else renderResults();
}

/** The footer during a game. Games with host tools get buttons for whoever is at the laptop. */
let barHtml = '';
function renderHostBar(pub: any): void {
  const logic = game!.mod.logic;
  // A long row of faces only fits when the table is small and the buttons are few.
  const tools = logic.host;
  const actions = tools?.actions?.(game!.state, ctx()) ?? [];
  const strip = logic.ownScoreboard || seated(room).length > 8 || actions.length > 1 ? '' : scoreStrip();
  const mc = playerByKey(room, room.pub.mc ?? '');
  const html = tools
    ? `<span class="hostbar"><b>🎤 ${esc(mc?.name ?? 'Host')}</b>${!mc?.connected && canHandOver() ? '<button class="btn small" data-host="swap">📱 Host’s phone is away. Pick another</button>' : ''}<button class="btn small primary" data-host="next" title="Or press Enter">${pub?.timer ? "Time's up" : 'Next'} ⏭</button>${actions
        .map((a) => `<button class="btn small" data-host="act" data-id="${esc(a.id)}">${esc(a.label)}</button>`)
        .join('')}${tools.scores(game!.state).length ? '<button class="btn small" data-host="scores">± Scores</button>' : ''}</span>${strip}`
    : `<span class="hint">${vipHint()} <kbd>Enter</kbd> skip · <kbd>Esc</kbd> end game</span>${strip}`;
  // Only when it differs, so a broadcast can't swallow a click.
  if (barHtml === html && footer.childElementCount) return;
  barHtml = html;
  footer.innerHTML = html;
  footer.querySelectorAll<HTMLButtonElement>('[data-host]').forEach((b) => {
    b.addEventListener('click', () => {
      b.blur();
      if (b.dataset.host === 'next') return doAction({ act: 'skip' });
      if (b.dataset.host === 'scores') return openScores();
      if (b.dataset.host === 'swap') return openSettings();
      if (game?.mod.logic.host?.act?.(game.state, b.dataset.id!, ctx())) afterChange();
    });
  });
}

/** Put a score right by hand. */
function openScores(): void {
  const tools = game?.mod.logic.host;
  if (!tools) return;
  const rows = tools.scores(game!.state);
  modal.innerHTML = `<div class="sheet">
    <h2>Fix the scores</h2>
    <ul class="people fix ${rows.length > 6 ? 'two' : ''}">${rows
      .map((r) => `<li><span>${esc(r.name)}</span><button class="btn small" data-fix="${esc(r.id)}" data-by="${-tools.step}" aria-label="Take ${tools.step} from ${esc(r.name)}">−${tools.step}</button><b>${r.score}</b><button class="btn small" data-fix="${esc(r.id)}" data-by="${tools.step}" aria-label="Give ${esc(r.name)} ${tools.step}">+${tools.step}</button></li>`)
      .join('')}</ul>
    <div class="sheet-actions"><button class="btn primary" data-act="close">Done</button></div>
  </div>`;
  modal.classList.remove('hidden');
  modal.querySelectorAll<HTMLButtonElement>('[data-fix]').forEach((b) =>
    b.addEventListener('click', () => {
      if (!game?.mod.logic.host) return closeModal();
      tools.adjust(game.state, b.dataset.fix!, Number(b.dataset.by));
      broadcast();
      openScores();
    }),
  );
  modal.querySelector('[data-act=close]')?.addEventListener('click', closeModal);
}

function vipHint(): string {
  const vip = room.pub.players.find((p) => p.vip);
  return vip ? `<b style="color:${color(vip.look)}">👑 ${esc(vip.name)}</b> is VIP ·` : '';
}

function scoreStrip(): string {
  return `<span class="strip">${standings(room.pub.players)
    .map(({ p }) => `<span class="${p.connected ? '' : 'away'}">${avatar(p.look, 34)}<b>${p.score}</b></span>`)
    .join('')}</span>`;
}

function renderCorner(): void {
  corner.innerHTML = `${qrSmall ? `<img src="${qrSmall}" alt="" />` : ''}<div><small>${esc(joinShort)}</small><b>${room.pub.room}</b></div>`;
}

function playerSlot(p: Player | undefined): string {
  if (p?.listed) return `<div class="slot pop family ${p.held || p.phone ? 'here' : ''} ${p.connected ? '' : 'away'}" style="--pc:${color(p.look)}">${avatar(p.look, 84)}<span class="nm">${esc(p.name)}</span>${p.vip ? '<span class="crown">🎤 Host</span>' : p.held || p.phone ? `<span class="crown on">📱${p.phone ? ` ${esc(playerByKey(room, p.phone)?.name ?? '')}` : ''}</span>` : ''}${night.games.length ? `<small class="tot">${p.score}</small>` : ''}</div>`;
  if (!p) return `<div class="slot empty"><div class="ph"></div><span>Waiting…</span></div>`;
  return `<div class="slot pop ${p.connected ? '' : 'away'} ${p.bot ? 'bot' : ''}" style="--pc:${color(p.look)}">${avatar(p.look, 84)}<span class="nm">${esc(p.name)}</span>${p.vip ? `<span class="crown">${gameById(room.pub.picked)?.logic.hosted ? '🎤 Host' : '👑 VIP'}</span>` : ''}${p.bot ? '<span class="crown">🤖 Bot</span>' : ''}${p.phone ? `<span class="crown on">📱 ${esc(playerByKey(room, p.phone)?.name ?? '')}</span>` : ''}${p.connected ? '' : '<small>reconnecting…</small>'}<small class="sc">${p.score} pts</small></div>`;
}

function renderLobby(): void {
  const players = seated(room);
  const aud = room.pub.players.filter((p) => p.role === 'audience');
  const family = !!room.pub.family;
  const resting = room.pub.players.filter((p) => p.role === 'out');
  // Two rows of eight, or of nine for the fullest table.
  const wide = players.length > 16 ? 9 : 8;
  const seats = family ? [...players].sort((a, b) => Number(b.vip) - Number(a.vip)) : players;
  const slots = Array.from({ length: family ? players.length : players.length > 8 ? wide * 2 : 8 }, (_, i) => playerSlot(seats[i])).join('');
  const picked = gameById(room.pub.picked) ?? GAMES[0];
  const older = !!room.pub.settings.older;
  const cards = pickerGames(older).map((g) => {
    const on = g.logic.id === picked.logic.id;
    return `<button class="gcard ${on ? 'on' : ''} ${g.available ? '' : 'soon'}" data-game="${g.logic.id}" style="--ac:${g.accent}">
      <span class="gi">${g.icon}${g.isNew ? '<i class="new">NEW</i>' : ''}</span><b>${esc(g.logic.title)}</b><small>${esc(g.logic.tagline)}</small>
      <em>${g.available ? `${g.logic.hosted ? `${g.logic.minPlayers}–${g.logic.maxPlayers - 1} + host` : `${g.logic.minPlayers}–${g.logic.maxPlayers} players`}${g.logic.id === 'phish' ? ' · bonus' : ''}${g.logic.bot ? ' · 🤖' : ''}${g.views.share ? ' · 1+ 📱' : ''}` : 'Coming soon'}</em>
      ${room.pub.played.includes(g.logic.id) ? '<i class="played">played</i>' : ''}
    </button>`;
  }).join('');
  const offline = !hasSupabase()
    ? `<p class="warn">Offline test mode: phones must be tabs in this browser.</p>`
    : live
      ? ''
      : `<p class="warn">Connecting to the game server…</p>`;
  const vip = players.find((p) => p.vip);
  const playing = seatsFor(picked, players);
  const nBots = players.filter((p) => p.bot).length;
  const need = !players.some((p) => !p.bot)
    ? 'Waiting for players'
    : picked.available && playing.length < picked.logic.minPlayers
      ? `${picked.logic.title} needs ${picked.logic.minPlayers}+ players${picked.logic.hosted ? ' and a host' : leftOut(picked)}`
      : '';
  main.innerHTML = `<div class="lobby">
    <section class="join-panel">
      <div class="kicker">Join on your phone</div>
      <div class="url">${esc(joinShort)}</div>
      <div class="kicker">Room code</div>
      <div class="code">${room.pub.room}</div>
      ${qrBig ? `<img class="qr" src="${qrBig}" alt="QR code to join room ${room.pub.room}" />` : '<div class="qr"></div>'}
      <p class="join-tip">${family ? `<b>Tap your name</b> on your phone.${vip ? '' : ' Hosting? Tap <b>I’m the host</b>.'}` : `${picked.logic.hosted ? `${vip ? `<b>${esc(vip.name)}</b> is the host, and can type in everyone’s names to pick from.` : 'The first phone to join is the <b>host</b>.'} ` : ''}Sharing a phone? Join once, then tap <b>Add players</b>.`}</p>
      ${offline}
    </section>
    <section class="lobby-right">
      <h2>Players <span class="muted">${family ? players.filter((p) => p.listed).length : `${players.length}/${MAX_PLAYERS}`}</span>${resting.length ? ` <span class="aud">Sitting out: ${esc(resting.map((p) => p.name).join(', '))}</span>` : ''}${aud.length ? ` <span class="aud">+ ${aud.length} in the audience</span>` : ''}
        ${family ? `<span class="bot-ctl"><button class="btn small" data-act="people">👥 People</button><button class="btn small" data-act="draft">🧢 ${night.draft?.done ? 'Teams' : 'Draft teams'}</button><button class="btn small ${countedAll(night.games.map((g) => g.id)) ? 'primary' : ''}" data-act="order" ${night.games.length ? '' : 'disabled title="Play a game first"'}>${endLabel()}</button></span>` : `<span class="bot-ctl">${hasGifts() || !room.pub.played.length ? '' : `<button class="btn small ${countedAll(room.pub.played) ? 'primary' : ''}" data-act="order">${endLabel()}</button>`}<button class="btn small" data-act="addBot" ${players.length >= BOT_SEATS ? 'disabled' : ''}>🤖 Add bot</button>${nBots ? '<button class="btn small" data-act="removeBot">Remove bot</button>' : ''}</span>`}</h2>
      <div class="slots ${players.length > 8 ? 'many' : ''}" style="--wide:${wide}">${slots}</div>
      <h2>Pick a game <label class="theme-pick">Theme <select data-wear>${themeOptions(theme())}</select></label><button class="switch" role="switch" aria-checked="${older}" data-act="older">Show more games<i></i></button></h2>
      <div class="gcards">${cards}</div>
      <div class="lobby-go">
        <span class="muted">${vip ? `<b style="color:${color(vip.look)}">${picked.logic.hosted ? '🎤' : '👑'} ${esc(vip.name)}</b> ${picked.logic.hosted ? 'is the host. They run the game' : 'picks and starts'} on their phone, or use <kbd>←</kbd> <kbd>→</kbd> and <kbd>Enter</kbd>` : family ? 'Whoever taps “I’m the host” on their phone runs the games.' : 'The first player to join is the VIP and runs the show.'}</span>
        <button class="btn primary big" data-act="start" ${picked.available && !need ? '' : 'disabled'}>${need || (picked.available ? `Start ${esc(picked.logic.title)}` : 'Coming soon')}</button>
      </div>
    </section>
  </div>`;
  main.querySelectorAll<HTMLButtonElement>('[data-game]').forEach((b) => b.addEventListener('click', () => doAction({ act: 'pick', gameId: b.dataset.game! })));
  main.querySelector('[data-act=start]')?.addEventListener('click', () => doAction({ act: 'start' }));
  main.querySelector<HTMLSelectElement>('[data-wear]')?.addEventListener('change', (e) => doAction({ act: 'theme', theme: (e.target as HTMLSelectElement).value as Theme }));
  main.querySelector('[data-act=people]')?.addEventListener('click', () => openPeople());
  main.querySelector('[data-act=draft]')?.addEventListener('click', () => doAction({ act: 'draft', op: 'open' }));
  main.querySelector('[data-act=order]')?.addEventListener('click', () => doAction({ act: 'order', on: true }));
  main.querySelector('[data-act=older]')?.addEventListener('click', () => doAction({ act: 'older', on: !older }));
  main.querySelector('[data-act=addBot]')?.addEventListener('click', () => doAction({ act: 'addBot' }));
  main.querySelector('[data-act=removeBot]')?.addEventListener('click', () => doAction({ act: 'removeBot' }));
  footer.innerHTML = '';
}

/** Captains pick on their phones, and anybody at the laptop can click a name for them. */
function renderDraft(): void {
  const d = room.pub.draft!;
  const n = d.log.length;
  main.innerHTML = draftScreen(d, room.pub.players);
  main.querySelectorAll<HTMLElement>('[data-pick]').forEach((b) => b.addEventListener('click', () => draftPick(b.dataset.pick!, n)));
  main.querySelectorAll<HTMLButtonElement>('[data-op]').forEach((b) =>
    b.addEventListener('click', () => {
      const op = b.dataset.op!;
      if (op === 'names') return openCaptains();
      if (op === 'restart' && !b.dataset.armed) {
        b.dataset.armed = '1';
        b.textContent = 'Sure? Click again';
        return;
      }
      doDraft(op, (t) => showToast(t));
    }),
  );
  footer.innerHTML = '';
}

/** The host picks last. If somebody on the list is only standing in, it's still Mike. */
const hostRow = () => room.pub.players.find((p) => p.vip && !night.people.some((q) => q.id === p.key));
const hostName = () => hostRow()?.name ?? 'Mike';

const WORTH = 'Every game is worth up to 1,000: half for your team, half for what you scored yourself.';

/** The evening's winner, when there are no gifts to pick. */
function renderCrown(): void {
  const rows = finishers();
  main.innerHTML = crownScreen(rows, room.pub.family ? `${WORTH}${rows.some((r) => r.games?.some((g) => g.sat)) ? ' * Missed it, so they get the middle score.' : ''}` : '');
  main.querySelector('[data-act=back]')?.addEventListener('click', () => doAction({ act: 'order', on: false }));
  footer.innerHTML = '';
}

/** White elephant: who picks when, and the points behind it. */
function renderOrder(): void {
  if (!hasGifts()) return renderCrown();
  const rows = pickingOrder(night);
  const icon = (id: string) => gameById(id)?.icon ?? '🎲';
  main.innerHTML = `<div class="order">
    <div class="kicker">🎁 White elephant</div>
    <h1 class="title-l">${rows[0] ? `${esc(rows[0].person.name)} picks first!` : 'Nobody on the list'}</h1>
    ${elephantRecap(hostName(), !!night.winnerLast)}
    <ol style="--rows:${Math.ceil((rows.length + 1) / 2)}">${rows
      .map((t, i) => {
        const p = playerByKey(room, t.person.id);
        return `<li style="--pc:${color(p?.look ?? 0)};animation-delay:${0.07 * i}s"><b class="pl">${i + 1}</b>${avatar(p?.look ?? 0, 56)}<span class="nm">${esc(t.person.name)}</span><span class="gs">${t.games
          .map((g, j) => `<i class="${g.sat ? 'sat' : ''}">${icon(night.games[j].id)} ${g.points}${g.sat ? '*' : ''}</i>`)
          .join('')}</span><b class="tot">${t.total}</b></li>`;
      })
      .join('')}<li style="--pc:var(--gold);animation-delay:${0.07 * rows.length}s"><b class="pl">${rows.length + 1}</b>${avatar(hostRow()?.look ?? 0, 56)}<span class="nm">${esc(hostName())}</span><span class="gs"><i>Your host picks last</i></span></li></ol>
    <div class="order-foot"><p class="muted">${WORTH}${rows.some((t) => t.games.some((g) => g.sat)) ? ' * Missed it, so they get the middle score.' : ''}</p>
      <button class="btn" data-act="flip">${night.winnerLast ? 'Highest score picks first instead' : 'Highest score picks last instead'}</button><button class="btn primary" data-act="back">Back to the games</button></div>
  </div>`;
  main.querySelector('[data-act=flip]')?.addEventListener('click', () => doAction({ act: 'flip' }));
  main.querySelector('[data-act=back]')?.addEventListener('click', () => doAction({ act: 'order', on: false }));
  footer.innerHTML = '';
}

/** The laptop's own controls for the family list: load it, move people, put points right. */
let personOpen: string | null = null;
function openPeople(): void {
  const have = !!room.pub.family;
  const teams = teamsNow();
  const extra = (p: Player) => (p.vip ? '' : `<span class="pp-fix"><button class="btn small" data-pts="-50" data-key="${p.key}">−50</button><b>${p.score}</b><button class="btn small" data-pts="50" data-key="${p.key}">+50</button></span>`);
  modal.innerHTML = `<div class="sheet people-sheet">
    <h2>People${teams ? ' and teams' : ''}</h2>
    ${have ? `${peopleHtml({ players: room.pub.players, teams, open: personOpen, extra })}` : '<p>Put everyone’s names in once. On their phones they just tap their name, and points add up per person across Jeopardy, Family Feud and Wheel of Fortune.</p>'}
    <form class="pp-add"><textarea rows="${have ? 1 : 6}" placeholder="${have ? 'Add a name' : 'One name per line, or with commas. Leave out the host.'}"></textarea><button class="btn primary">Add</button></form>
    <p class="muted small">The host can type names on their phone too. Names and points stay in this laptop’s browser for the evening, even after a refresh or a new room code.</p>
    <div class="sheet-actions">${night.games.length ? night.games.map((g, i) => `<button class="btn small" data-drop="${i}">Don’t count ${esc(g.title)}</button>`).join('') : ''}${have ? '<button class="btn small danger" data-fresh>Clear all points</button>' : ''}${have && room.pub.phase === 'lobby' ? '<button class="btn small danger" data-new>Start a new list</button>' : ''}${!have && night.last ? `<button class="btn" data-again>Use last time’s ${night.last.length} names</button>` : ''}<button class="btn primary" data-act="close">Done</button></div>
  </div>`;
  modal.classList.remove('hidden');
  const again = () => (broadcast(), openPeople());
  wirePeople(
    modal,
    (a) => {
      doPeople(a, (t) => showToast(t, 5000));
      openPeople();
    },
    (key) => {
      personOpen = personOpen === key ? null : key;
      openPeople();
    },
  );
  const box = modal.querySelector('textarea')!;
  const add = () => {
    const names = parseNames(box.value).filter((n) => !findPerson(night, n) && !room.pub.players.some((p) => p.vip && p.name.toLowerCase() === n.toLowerCase()));
    if (!names.length) return box.focus();
    if (night.people.length + names.length > FAMILY_MAX) return showToast(`That’s more than ${FAMILY_MAX} people and a host.`, 5000);
    doPeople({ act: 'people', op: 'add', name: names.join() }, (t) => showToast(t, 5000));
    again();
  };
  modal.querySelector('form')!.addEventListener('submit', (e) => (e.preventDefault(), add()));
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && have) (e.preventDefault(), add());
  });
  modal.querySelectorAll<HTMLElement>('[data-pts]').forEach((b) =>
    b.addEventListener('click', () => {
      const k = b.dataset.key!;
      night.fixes[k] = (night.fixes[k] ?? 0) + Number(b.dataset.pts);
      showTotals();
      again();
    }),
  );
  const sure = (sel: string, ask: string, go: (b: HTMLElement) => void) =>
    modal.querySelectorAll<HTMLElement>(sel).forEach((b) =>
      b.addEventListener('click', () => {
        if (b.dataset.armed) return go(b);
        b.dataset.armed = '1';
        b.textContent = ask;
      }),
    );
  sure('[data-drop]', 'Sure? Tap again', (b) => {
    night.games.splice(Number(b.dataset.drop), 1);
    showTotals();
    again();
  });
  sure('[data-new]', 'Clear the names and points?', () => {
    doPeople({ act: 'people', op: 'new' }, (t) => showToast(t, 5000));
    openPeople();
  });
  modal.querySelector('[data-again]')?.addEventListener('click', () => {
    doPeople({ act: 'people', op: 'again' }, (t) => showToast(t, 5000));
    openPeople();
  });
  sure('[data-fresh]', 'Clear everyone’s points?', () => {
    wipePoints();
    again();
  });
  modal.querySelector('[data-act=close]')?.addEventListener('click', closeModal);
}

function wipePoints(): void {
  resetScores(room);
  clearPoints(night, Math.random);
  if (room.pub.order) setOrder(false);
  if (room.pub.phase === 'results') toLobby();
  showTotals();
}

function renderResults(): void {
  const r = room.pub.result;
  // Whoever hosted that one wasn't playing.
  const hosted = gameById(r?.gameId)?.logic.hosted;
  const rows = standings(room.pub.players.filter((p) => !(hosted && p.vip && !p.score)));
  const top = Math.max(1, ...rows.map((x) => x.p.score));
  main.innerHTML = `<div class="results">
    <div class="kicker">${r ? esc(r.title) : 'Scores'}: results</div>
    <h1 class="title-l">${rows[0] && rows[0].p.score > 0 ? (rows[1] && rows[1].p.score === rows[0].p.score ? "It's a tie at the top!" : `${esc(rows[0].p.name)} leads!`) : 'Scores'}</h1>
    <ol class="board ${rows.length > 8 ? 'many' : ''}" style="--rows:${Math.ceil(rows.length / 2)}">${rows
      .map(({ p, place }, i) => {
        const got = Math.round(r?.points[p.key] ?? 0);
        return `<li style="--pc:${color(p.look)};animation-delay:${(rows.length > 8 ? 0.06 : 0.15) * i}s"><span class="pl">${place}</span>${avatar(p.look, 72)}<span class="nm">${esc(p.name)}</span>
          <span class="bar"><i style="width:${(100 * p.score) / top}%"></i></span>
          <span class="got">${got ? `+${got}` : ''}</span><b class="tot">${p.score}</b></li>`;
      })
      .join('')}</ol>
    ${room.pub.family ? `<p class="muted">${WORTH}${countedAll(night.games.map((g) => g.id)) ? ` <b>That’s all three. Next up: ${hasGifts() ? 'the picking order' : 'crowning the winner'}!</b>` : ''}</p>` : ''}
    <p class="muted">${vipHint()} Continue on your phone, or press <kbd>Enter</kbd> for the menu.</p>
  </div>`;
  footer.innerHTML = '';
}

// ---- Timer ring --------------------------------------------------------------------
let timerInfo: { endsAt: number; total: number } | null = null;
let skew = 0;
let lastSec = -1;

function setTimer(t: { endsAt: number; total: number } | null, hostNow: number): void {
  timerInfo = t;
  skew = hostNow ? Date.now() - hostNow : 0;
  timerBox.classList.toggle('hidden', !t);
}

function frame(): void {
  if (timerInfo) {
    const left = Math.max(0, timerInfo.endsAt + skew - Date.now());
    const sec = Math.ceil(left / 1000);
    const arc = timerBox.querySelector<SVGCircleElement>('.arc')!;
    const len = 2 * Math.PI * 52;
    arc.style.strokeDasharray = `${len}`;
    arc.style.strokeDashoffset = `${len * (1 - left / timerInfo.total)}`;
    timerBox.querySelector('.secs')!.textContent = clock(left);
    timerBox.classList.toggle('long', sec >= 100);
    timerBox.classList.toggle('urgent', sec <= 5);
    if (sec !== lastSec) {
      if (sec <= 5 && sec > 0) sfx.tick();
      if (sec === 0 && lastSec > 0) sfx.buzzer();
      lastSec = sec;
    }
  }
  requestAnimationFrame(frame);
}

// ---- Settings ------------------------------------------------------------------------
function closeModal(): void {
  modal.classList.add('hidden');
  modal.innerHTML = '';
}

/** The host can change during a game that people can step out of, since the new one has to stop playing. */
const canHandOver = (): boolean => !!openGame() && !!game!.mod.logic.hosted;

function handOver(key: string): void {
  const p = playerByKey(room, key);
  if (!p || !canHost(p)) return;
  const g = canHandOver() ? openGame() : null;
  if (g) {
    const playing = g.tools.teams(g.s).some((t) => t.keys.includes(key));
    const wrong = playing ? g.tools.place(g.s, seatOf(p), null, ctx()) : null;
    if (wrong) return showToast(wrong, 5000);
  }
  const old = room.pub.players.find((q) => q.vip);
  if (!makeVip(room, key, !!g)) return;
  if (g) {
    room.pub.mc = key;
    // Someone who was only filling in goes back to their team.
    if (old?.listed && old.role === 'player') g.tools.place(g.s, seatOf(old), homeTeam(g, old), ctx());
    room.pub.rev = (room.pub.rev ?? 0) + 1;
    showToast(`${p.name} is the host now.`);
  }
  broadcast();
}

/** The first phone to join hosts the Christmas games; this hands that to somebody else's phone. */
const canHost = (p: Player): boolean => (room.pub.phase === 'lobby' || (canHandOver() && p.connected)) && p.role === 'player' && !p.vip && !p.bot && !p.phone && (!p.listed || !!p.held);

function openSettings(): void {
  const s = room.pub.settings;
  const seg = (name: string, opts: Array<[string, string]>, val: string) =>
    `<div class="seg">${opts.map(([v, l]) => `<button data-${name}="${v}" class="${v === val ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const people = room.pub.players
    // The rest of the family list is under 👥 People.
    .filter((p) => !p.listed || p.vip || canHost(p))
    .map((p) => `<li>${avatar(p.look, 40)}<span>${esc(p.name)}${p.vip ? ' 👑' : ''}${p.role === 'audience' ? ' <small class="muted">audience</small>' : ''}${p.connected ? '' : ' <small class="muted">away</small>'}</span>${canHost(p) ? `<button class="btn small" data-mc="${p.key}">Make host</button>` : ''}${p.listed ? '' : `<button class="btn small danger" data-kick="${p.key}">Kick</button>`}</li>`)
    .join('');
  modal.innerHTML = `<div class="sheet">
    <h2>Settings <span class="muted">Room ${room.pub.room}</span></h2>
    <div class="row"><label>Timers</label>${seg('timer', [['normal', 'Normal'], ['relaxed', 'Relaxed'], ['off', 'No timer']], s.timer)}</div>
    <p class="muted small">No timer: each step waits for everyone (or for Skip). Changes apply from the next step.</p>
    <div class="row"><label>Profanity filter</label>${seg('filter', [['on', 'On'], ['off', 'Off']], s.filter ? 'on' : 'off')}</div>
    <div class="row"><label>Sound</label>${seg('sound', [['on', 'On'], ['off', 'Off']], sfx.enabled ? 'on' : 'off')}</div>
    <h3>Players</h3>
    <ul class="people">${people || '<li class="muted">Nobody yet.</li>'}</ul>
    <div class="sheet-actions">
      <button class="btn" data-act="reset">Reset scores</button>
      <button class="btn" data-act="newroom">New room code</button>
      <button class="btn primary" data-act="close">Done</button>
    </div>
  </div>`;
  modal.classList.remove('hidden');
  modal.querySelectorAll<HTMLButtonElement>('[data-timer]').forEach((b) =>
    b.addEventListener('click', () => {
      room.pub.settings.timer = b.dataset.timer as TimerMode;
      broadcast();
      openSettings();
    }),
  );
  modal.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((b) =>
    b.addEventListener('click', () => {
      room.pub.settings.filter = b.dataset.filter === 'on';
      broadcast();
      openSettings();
    }),
  );
  modal.querySelectorAll<HTMLButtonElement>('[data-sound]').forEach((b) =>
    b.addEventListener('click', () => {
      sfx.unlock();
      sfx.setEnabled(b.dataset.sound === 'on');
      setSoundIcon();
      openSettings();
    }),
  );
  modal.querySelectorAll<HTMLButtonElement>('[data-mc]').forEach((b) =>
    b.addEventListener('click', () => {
      handOver(b.dataset.mc!);
      openSettings();
    }),
  );
  modal.querySelectorAll<HTMLButtonElement>('[data-kick]').forEach((b) =>
    b.addEventListener('click', () => {
      const p = playerByKey(room, b.dataset.kick!);
      if (!p) return;
      if (b.dataset.armed !== '1') {
        b.dataset.armed = '1';
        b.textContent = `Kick ${p.name}?`;
        return;
      }
      kick(room, p.key);
      // A hosted game can't go on without its host, so the next VIP takes over.
      if (room.pub.mc === p.key) room.pub.mc = seated(room).find((q) => q.vip)?.key ?? null;
      sendTo('kicked', p.key);
      showToast(`${p.name} was removed.`);
      broadcast();
      openSettings();
    }),
  );
  modal.querySelector('[data-act=reset]')?.addEventListener('click', () => {
    wipePoints();
    broadcast();
    closeModal();
    showToast('Scores reset.');
  });
  modal.querySelector('[data-act=newroom]')?.addEventListener('click', () => {
    transport.send(wire('closed', 'host', {}));
    store.del(SAVE_KEY);
    location.href = `${base}?new`;
  });
  modal.querySelector('[data-act=close]')?.addEventListener('click', closeModal);
  modal.addEventListener('click', (e) => e.target === modal && closeModal(), { once: true });
}

// ---- Phone-sized screen guard ------------------------------------------------------------
function phoneGuard(): Promise<void> {
  const small = Math.min(window.innerWidth, window.innerHeight) < 600 && matchMedia('(pointer: coarse)').matches;
  if (!small || params.has('host')) return Promise.resolve();
  return new Promise((resolve) => {
    const g = el('div', 'phone-guard', `<div><h1>This is the TV screen</h1><p>Put this page on a laptop or TV. Joining a game?</p>
      <a class="btn primary big" href="${base}join/${location.search}">Join on this phone</a>
      <button class="btn">Host here anyway</button></div>`);
    document.body.append(g);
    g.querySelector('button')!.addEventListener('click', () => {
      g.remove();
      resolve();
    });
  });
}

const linkNews = (): string => `${night.people.length} names are on the list${night.draft ? `, with ${night.draft.crews.length} captains` : ''}. They stay on this laptop.`;

// ---- Boot ----------------------------------------------------------------------------------
async function boot(): Promise<void> {
  await phoneGuard();
  const saved = params.has('new') || newEvening ? null : loadSaved();
  const want = normalizeRoomCode(params.get('room') ?? '');
  if (saved && (!want || want === saved.room.pub.room)) {
    room = saved.room;
    room.pub.picked = shownPick(room.pub.picked, room.pub.settings.older);
    for (const p of room.pub.players) p.connected = false;
    room.lastSeen = {};
    const g = saved.game as { id: string; state: unknown } | null;
    const mod = g ? gameById(g.id) : undefined;
    // A game saved by an older version may not fit this one (Swatch Watch's grid changed size),
    // so only resume it on the same build. Players and scores always carry over.
    if (mod && room.pub.phase === 'game' && saved.build === BUILD) game = { mod, state: g!.state };
    else if (room.pub.phase === 'game') {
      room.pub.phase = 'lobby';
      room.pub.gameId = null;
      room.pub.inst = null;
      if (saved.build !== BUILD) showToast('The game was updated, so that round was ended. Scores are kept.', 6000);
    }
    transport = createTransport(room.pub.room, { host: true });
    void transport.otherHosts();
  } else {
    // Claim a code nobody else is hosting.
    for (let i = 0; ; i++) {
      const code = i === 0 && isRoomCode(want) ? want : makeRoomCode();
      const t = createTransport(code, { host: true });
      if ((await t.otherHosts()) === 0 || i >= 5) {
        transport = t;
        room = newRoom(code, GAMES[0].logic.id);
        break;
      }
      t.close();
    }
  }
  // A room from before there were themes, or a new one, takes this laptop's.
  wear(asTheme(room.pub.settings.theme ?? store.get(THEME_KEY)));
  history.replaceState(null, '', `${location.pathname}?room=${room.pub.room}`);
  trackPresence('host');
  keepAwake(() => true);

  joinShort = `${location.host}${base}join`;
  const joinUrl = `${location.origin}${base}join/?room=${room.pub.room}`;
  [qrBig, qrSmall] = await Promise.all([
    QRCode.toDataURL(joinUrl, { margin: 1, width: 440, color: { dark: '#120c2c', light: '#ffffff' } }),
    QRCode.toDataURL(joinUrl, { margin: 1, width: 180, color: { dark: '#120c2c', light: '#ffffff' } }),
  ]);

  applyFamily();
  preloadIntro();
  if (fromLink) showToast(linkNews(), 6000);
  window.addEventListener('hashchange', () => {
    if (!namesFromLink()) return;
    applyFamily();
    broadcast();
    showToast(linkNews(), 6000);
  });

  transport.on(onMessage);
  // Game clock: advance timers a few times a second.
  setInterval(() => {
    const now = Date.now();
    let changed = sweep(room, now);
    if (game && room.pub.phase === 'game') {
      if (driveBots(now)) changed = true;
      if (game.mod.logic.tick(game.state, ctx())) changed = true;
      if (game.mod.logic.isOver(game.state)) return finishGame();
    }
    if (changed) broadcast();
  }, 250);
  // Keep sleepy phones and late joiners in sync.
  setInterval(() => broadcast(), 5000);
  window.addEventListener('beforeunload', () => save());
  requestAnimationFrame(frame);
  broadcast();
  void transport.ready.then(() => {
    live = true;
    lastPlayers = '';
    broadcast();
  });
  if (import.meta.env.DEV) Object.assign(window, { __host: { get room() { return room; }, get game() { return game; }, doAction } });
}

void boot();
