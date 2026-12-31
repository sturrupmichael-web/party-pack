/**
 * The phone controller. Joins a room with a code and a name, then shows
 * whatever the host's state says this player should see. Nothing here decides
 * anything: the host owns all game state.
 *
 * Reconnection: the device id (pid) for each room lives in localStorage, and
 * the current room + name too, so a refresh or a woken-up phone rejoins the
 * same seat automatically.
 */
import '../styles/base.css';
import '../styles/phone.css';
import '../styles/festive.css';
import '../styles/themes.css';
import '../styles/fonts.css';
import type { PhoneViewCtx, View } from '../core/game';
import { type HostMsg, type PhoneMsg, type StatePayload, type VipAction, isRoomCode, normalizeRoomCode, pidKey, wire } from '../core/protocol';
import { BOT_SEATS, MAX_PLAYERS, NAME_MAX, type Player, cleanName, onPhone, standings } from '../core/room';
import { GAMES, canShare, countedAll, gameById, pickerGames, seatsFor } from '../games';
import { trackPresence } from '../net/presence';
import { type Transport, createTransport, hasSupabase } from '../net/transport';
import { avatar, color } from '../ui/avatars';
import { keepAwake } from '../ui/awake';
import { lookAtTv } from '../ui/common';
import { clock } from '../ui/components';
import { draftPhone } from '../ui/draft';
import { peopleHtml, wirePeople } from '../ui/people';
import { el, esc, store } from '../ui/dom';
import { places } from '../core/night';
import { type Theme, hasGifts, theme, themeOptions } from '../core/theme';
import { dressUp, endLabel, packName } from '../ui/festive';
import { BUILD } from '../core/build';
import { hostPad } from './pad';
import { sharedPhone } from './shared';

/**
 * The TV and this phone must run the same version, or they read game data
 * differently (e.g. a resized grid). Newer TV: reload this phone once. Older
 * TV: ask for a TV refresh and hold the game screen until it happens.
 */
let staleTv: HTMLElement | null = null;
function versionCheck(hostBuild: number | undefined): boolean {
  if (!BUILD || hostBuild === BUILD) {
    staleTv?.remove();
    staleTv = null;
    return false;
  }
  if (hostBuild && hostBuild > BUILD) {
    const k = `pp-reloaded-${hostBuild}`;
    try {
      if (!sessionStorage.getItem(k)) {
        sessionStorage.setItem(k, '1');
        location.reload();
        return true;
      }
    } catch {
      /* no storage: ask instead */
    }
  }
  const tvOld = !hostBuild || hostBuild < BUILD;
  if (!staleTv) {
    staleTv = el('div', 'stale-tv');
    document.body.append(staleTv);
  }
  staleTv.innerHTML = tvOld
    ? `<div><b>📺 Refresh the TV</b><p>The game was updated, and the TV is still on the old version. Reload the page on the TV and you'll all carry on, scores kept.</p></div>`
    : `<div><b>📱 Refresh this page</b><p>The game was updated. Reload this page to catch up; you'll keep your seat and score.</p></div>`;
  return true;
}

const SESSION_KEY = 'partypack.session';
const SESSION_MAX_AGE = 6 * 3600 * 1000;
const HOST_LOST_MS = 12_000;
const HOST_GONE_MS = 60_000;

const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
// Offline test mode runs several "phones" as tabs of one browser, so keep ids per tab there.
const idStore = {
  get: (k: string) => (hasSupabase() ? store.get(k) : sessionStorage.getItem(k)),
  set: (k: string, v: string) => (hasSupabase() ? store.set(k, v) : sessionStorage.setItem(k, v)),
};

function pidFor(room: string): string {
  const k = `partypack.pid.${room}`;
  let pid = idStore.get(k);
  if (!pid) {
    pid = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join('');
    idStore.set(k, pid);
  }
  return pid;
}

interface Session {
  room: string;
  name: string;
  /** Joined with "I'm the host". */
  host?: boolean;
  at: number;
}
function loadSession(): Session | null {
  try {
    const s = JSON.parse(idStore.get(SESSION_KEY) ?? 'null') as Session | null;
    if (s && isRoomCode(s.room) && s.name && Date.now() - s.at < SESSION_MAX_AGE) return s;
  } catch {
    /* ignore */
  }
  return null;
}
function saveSession(room: string, name: string, host: boolean): void {
  idStore.set(SESSION_KEY, JSON.stringify({ room, name, host, at: Date.now() }));
}
function clearSession(): void {
  idStore.set(SESSION_KEY, 'null');
}

// ---- Join screen ---------------------------------------------------------------
/** Listening in on a room before joining, to see if it has a list of names to pick from. */
let peeking: { room: string; close(): void } | null = null;
function stopPeeking(): void {
  peeking?.close();
  peeking = null;
}

function enterRoom(room: string, name: string, host = false): void {
  stopPeeking();
  if (!host) store.set('partypack.name', name);
  saveSession(room, name, host);
  history.replaceState(null, '', `?room=${room}`);
  play(room, name, host);
}

/** If this room has a family list, swap the join form for it, and keep it up to date as names go. */
function peek(room: string, err: string, repaint: (st: StatePayload) => void): void {
  if (peeking?.room === room) return;
  stopPeeking();
  const pid = pidFor(room);
  const transport = createTransport(room);
  let screen: ((st: StatePayload) => void) | null = null;
  const ask = () => transport.send(wire('hello', pid, { sync: true }) as PhoneMsg);
  transport.on((raw) => {
    const m = raw as HostMsg;
    if (m.from !== 'host' || m.type !== 'state' || peeking?.room !== room) return;
    clearInterval(timer);
    if (versionCheck(m.payload.build)) return;
    if (!m.payload.room.family) {
      dressUp(m.payload.room);
      return repaint(m.payload);
    }
    screen ??= namePicker(room, err);
    screen(m.payload);
  });
  const timer = setInterval(ask, 2000);
  peeking = {
    room,
    close() {
      clearInterval(timer);
      transport.close();
    },
  };
  void transport.ready.then(ask);
}

/** "Who are you?": every name on the list, with the ones already on a phone greyed out. */
function namePicker(room: string, err: string): (st: StatePayload) => void {
  let typing: 'host' | 'new' | null = null;
  let drawn = '';
  let latest: StatePayload;
  const draw = (st: StatePayload) => {
    latest = st;
    const r = st.room;
    const list = r.players.filter((p) => p.listed);
    const host = r.players.find((p) => p.vip);
    const canHost = !host || (!host.listed && !host.connected);
    if (typing === 'host' && !canHost) typing = null;
    const sig = JSON.stringify([typing, canHost, host?.name, list.map((p) => [p.name, p.look, p.held, p.phone, p.connected])]);
    if (sig === drawn) return;
    drawn = sig;
    dressUp(r);
    // Whatever is half typed survives a redraw.
    const typed = app.querySelector<HTMLInputElement>('.who input')?.value;
    app.innerHTML = `<div class="screen join who"><h1>Who are <b>you?</b></h1>
      ${err ? `<p class="warn">${esc(err)}</p>` : ''}
      ${typing ? `<p class="muted">${typing === 'host' ? 'You run the games from this phone and don’t play. What’s your name?' : 'You’ll be added to the list.'}</p>
        <form><input maxlength="${NAME_MAX}" placeholder="Your name" autocomplete="off" autocapitalize="words" enterkeyhint="done" /><button class="btn primary big">${typing === 'host' ? 'Host the games' : 'Join'}</button></form><button class="link" data-back>Back to the list</button>`
        : `${canHost ? '<button class="btn big" data-type="host">🎤 I’m the host</button>' : `<p class="muted">${esc(host!.name)} is the host</p>`}
        <div class="who-list">${list
          .map((p) => {
            const taken = !!p.phone || (p.held && p.connected);
            return `<button data-name="${esc(p.name)}" style="--pc:${color(p.look)}" ${taken ? 'disabled' : ''}>${avatar(p.look, 34)}<b>${esc(p.name)}</b>${taken ? '<small>taken</small>' : ''}</button>`;
          })
          .join('')}</div>
        <button class="link" data-type="new">I’m not on the list</button>`}</div>`;
    app.querySelectorAll<HTMLElement>('[data-name]').forEach((b) => b.addEventListener('click', () => enterRoom(room, b.dataset.name!)));
    app.querySelectorAll<HTMLElement>('[data-type]').forEach((b) => b.addEventListener('click', () => ((typing = b.dataset.type as 'host' | 'new'), draw(latest))));
    app.querySelector('[data-back]')?.addEventListener('click', () => ((typing = null), draw(latest)));
    const input = app.querySelector<HTMLInputElement>('.who input');
    if (!input) return;
    input.value = typed ?? '';
    input.focus();
    app.querySelector('form')!.addEventListener('submit', (e) => {
      e.preventDefault();
      const n = cleanName(input.value);
      if (n) enterRoom(room, n, typing === 'host');
    });
  };
  return draw;
}

function showJoin(err = '', room = ''): void {
  stopPeeking();
  dressUp();
  app.innerHTML = '';
  const form = el('form', 'screen join');
  form.innerHTML = '<div class="logo-big"></div><h1></h1><p class="muted">Join the game on the TV</p>';
  // The room's theme only arrives once there's a code to ask.
  const tip = form.querySelector('p')!;
  const paint = (st?: StatePayload) => {
    if (st) {
      const host = st.room.players.find((p) => p.vip);
      tip.textContent = host ? `${host.name} is the host. Join with your name, or wait for the list to tap it.` : 'Nobody’s here yet. The first to join is the host.';
    }
    const pack = packName();
    form.querySelector('.logo-big')!.textContent = pack.logo;
    form.querySelector('h1')!.innerHTML = `${pack.first} <b>${pack.second}</b>`;
  };
  paint();
  const code = el('input') as HTMLInputElement;
  code.placeholder = 'ROOM CODE';
  code.className = 'code-in';
  code.maxLength = 4;
  code.autocapitalize = 'characters';
  code.autocomplete = 'off';
  code.spellcheck = false;
  code.value = normalizeRoomCode(room || params.get('room') || '');
  const look = () => {
    if (isRoomCode(code.value)) peek(code.value, err, paint);
    else stopPeeking();
  };
  code.addEventListener('input', () => {
    code.value = normalizeRoomCode(code.value);
    look();
  });
  const name = el('input') as HTMLInputElement;
  name.placeholder = 'Your name';
  name.maxLength = NAME_MAX;
  name.setAttribute('autocomplete', 'nickname');
  name.value = store.get('partypack.name') ?? '';
  const go = el('button', 'btn primary big', 'Join');
  go.type = 'submit';
  form.append(code, name, go);
  if (err) form.append(el('p', 'warn', esc(err)));
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const c = normalizeRoomCode(code.value);
    const n = cleanName(name.value);
    if (!isRoomCode(c)) return code.focus();
    if (!n) return name.focus();
    enterRoom(c, n);
  });
  app.append(form);
  look();
  if (!code.value) code.focus();
  else if (!name.value) name.focus();
}

// ---- In a room -----------------------------------------------------------------
let active: { close(): void } | null = null;
/** A game is on, so the screen shouldn't lock itself. */
let playing = false;

function play(room: string, myName: string, asHost = false, resumed = false): void {
  active?.close();
  const pid = pidFor(room);
  const myPidKey = pidKey(pid);
  const transport: Transport = createTransport(room);
  const send = (m: PhoneMsg) => transport.send(m);
  const say = <T extends PhoneMsg['type']>(type: T, payload: Extract<PhoneMsg, { type: T }>['payload']) => send(wire(type, pid, payload) as PhoneMsg);

  app.innerHTML = '';
  const root = el('div', 'phone-root');
  const top = el('div', 'topbar');
  const bar = el('div', 'tbar hidden', '<i></i><span></span>');
  const body = el('div', 'body');
  const vipBar = el('div', 'vipbar hidden');
  const peopleBox = el('div', 'people-over hidden');
  const toast = el('div', 'ptoast hidden');
  const cover = el('div', 'cover hidden');
  root.append(top, bar, body, vipBar, peopleBox, toast, cover);
  const showPeople = (on: boolean) => {
    peopleOpen = on;
    personOpen = null;
    render();
  };
  app.append(root);

  let st: StatePayload | null = null;
  let me: Player | undefined;
  let skew = 0;
  let lastStateAt = 0;
  let current: { key: string; view: View<PhoneViewCtx> | null } | null = null;
  let closed = false;
  const shared = sharedPhone(body);
  const pad = hostPad(body);
  /** The screen for adding names to this phone is open. */
  let naming = false;
  /** The host's list of people and teams is open, on top of whatever else is going on. */
  let peopleOpen = false;
  let personOpen: string | null = null;
  /** The name tapped in the draft, waiting to be confirmed. */
  let chosen: string | null = null;

  const showToast = (t: string) => {
    toast.textContent = t;
    toast.classList.remove('hidden');
    clearTimeout((showToast as any).t);
    (showToast as any).t = setTimeout(() => toast.classList.add('hidden'), 3500);
  };

  const vip = (a: VipAction) => {
    say('vip', a);
    try {
      navigator.vibrate?.(20);
    } catch {
      /* ignore */
    }
  };

  const draft = {
    get: (k: string) => store.get(`partypack.draft.${room}.${st?.room.inst}.${k}`) ?? '',
    set: (k: string, v: string) => store.set(`partypack.draft.${room}.${st?.room.inst}.${k}`, v),
  };

  function mountScreen(key: string, html: string, wire?: (el: HTMLElement) => void): void {
    if (current?.key === key && !current.view) return;
    body.innerHTML = html;
    body.firstElementChild?.classList.add('fade-in');
    wire?.(body);
    current = { key, view: null };
  }

  /** Who's in, who's out and who's on which team. */
  function renderPeople(): void {
    const listing = !!st?.room.family;
    const on = peopleOpen && !!me?.vip && (listing || st?.room.phase === 'lobby');
    peopleBox.classList.toggle('hidden', !on);
    if (!on) return void (peopleBox.innerHTML = '');
    const { players, phase, before } = st!.room;
    const html = listing
      ? peopleHtml({ players, teams: st!.teams, open: personOpen }) + (phase === 'lobby' ? '<button class="link" data-new>Start a new list</button>' : '')
      : before
        ? `<button class="btn" data-again>Use last time’s ${before} names</button>`
        : '';
    if (!peopleBox.firstElementChild) {
      peopleBox.innerHTML = `<div class="screen"><h1></h1><p class="muted"></p>
        <form class="names-add"><input class="tin" placeholder="Name" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" /><button class="btn primary">Add</button></form><div class="pp-list"></div><button class="btn primary huge" data-done>Done</button></div>`;
      const add = () => {
        const input = peopleBox.querySelector('input')!;
        if (cleanName(input.value)) vip({ act: 'people', op: 'add', name: input.value });
        input.value = '';
      };
      peopleBox.querySelector('[data-done]')!.addEventListener('click', () => {
        // A name typed but not added yet still counts.
        add();
        showPeople(false);
      });
      peopleBox.querySelector('form')!.addEventListener('submit', (e) => {
        e.preventDefault();
        add();
        peopleBox.querySelector('input')!.focus();
      });
    }
    peopleBox.querySelector('h1')!.textContent = !listing ? 'Who’s playing?' : st!.teams ? 'People and teams' : 'People';
    peopleBox.querySelector('p')!.textContent = listing
      ? 'Tap a name to move them, take them out for a bit, or remove them.'
      : 'Type everyone’s name but yours, one at a time or with commas. On their phones, they just tap their name.';
    const list = peopleBox.querySelector<HTMLElement>('.pp-list')!;
    if (list.dataset.html === html) return;
    list.dataset.html = html;
    list.innerHTML = html;
    list.querySelector('[data-again]')?.addEventListener('click', () => vip({ act: 'people', op: 'again' }));
    list.querySelector<HTMLElement>('[data-new]')?.addEventListener('click', (e) => {
      const b = e.currentTarget as HTMLElement;
      if (b.dataset.armed) return vip({ act: 'people', op: 'new' });
      b.dataset.armed = '1';
      b.textContent = 'Clear all the names and points? Tap again';
    });
    wirePeople(list, vip, (key) => {
      personOpen = personOpen === key ? null : key;
      renderPeople();
    });
  }

  function render(): void {
    renderScreen();
    renderPeople();
  }

  function renderScreen(): void {
    if (!st) {
      top.innerHTML = `<span class="muted">Room ${room}</span><span class="muted">Connecting…</span>`;
      mountScreen('connecting', lookAtTv('Connecting…', `Looking for room ${room}`));
      return;
    }
    const r = st.room;
    dressUp(r);
    playing = r.phase === 'game';
    me = r.players.find((p) => p.key === seat());
    if (!me) {
      top.innerHTML = `<span class="muted">Room ${room}</span>`;
      vipBar.classList.add('hidden');
      bar.classList.add('hidden');
      mountScreen('joining', lookAtTv('Joining…', `Room ${room}`));
      return;
    }
    // From here on, a rejoin is this phone's own doing.
    resumed = true;
    if (r.family && me.vip && !me.listed && !asHost) {
      // They were first in, before there was a list. If the TV forgets them, they come back as the host and not as a name on it.
      asHost = true;
      saveSession(room, me.name, true);
    }
    const rank = standings(r.players).find((x) => x.p.key === me!.key);
    /** Everyone playing on this phone. */
    const crew = onPhone(r.players, me.key);
    /** This phone runs the game that's on, or the one picked, instead of playing it. */
    const hosting = r.phase === 'game' ? r.mc === me.key : me.vip && !!gameById(r.picked)?.logic.hosted;
    const crown = hosting ? '<span class="vip">🎤 Host</span>' : me.vip ? '<span class="vip">👑 VIP</span>' : '';
    if (crew.length > 1) top.innerHTML = `<span class="crew">${crew.map((p) => avatar(p.look, 30, p.name)).join('')}</span>${crown}<span class="score">${crew.length} on this phone</span>`;
    else top.innerHTML = `${avatar(me.look, 36)}<b class="nm" style="color:${color(me.look)}">${esc(me.name)}</b>${crown}${me.role === 'audience' ? '<span class="aud">Audience</span>' : me.role === 'out' ? '<span class="aud">Sitting out</span>' : ''}<span class="score">${me.role === 'player' && !hosting ? `${me.score} pts${rank ? ` · #${rank.place}` : ''}` : ''}</span>`;
    root.style.setProperty('--me', color(me.look));

    // VIP controls during a game.
    if (me.vip && r.phase === 'game') {
      vipBar.classList.remove('hidden');
      if (!vipBar.dataset.ready) {
        vipBar.dataset.ready = '1';
        vipBar.innerHTML = `${r.family && st.teams ? '<button class="btn small" data-v="people">👥 People</button>' : ''}<button class="btn small hidden" data-v="keep">End, keep points</button>${r.mc ? '' : '<button class="btn small" data-v="skip">Skip ⏭</button>'}<button class="btn small" data-v="menu">Menu</button>`;
        vipBar.querySelector('[data-v=people]')?.addEventListener('click', () => showPeople(true));
        const keep = vipBar.querySelector<HTMLButtonElement>('[data-v=keep]')!;
        keep.addEventListener('click', () => vip({ act: 'menu', keep: true }));
        const canKeep = !!r.family && !!st.teams;
        vipBar.querySelector('[data-v=skip]')?.addEventListener('click', () => vip({ act: 'skip' }));
        const menu = vipBar.querySelector<HTMLButtonElement>('[data-v=menu]')!;
        menu.addEventListener('click', () => {
          if (menu.dataset.armed === '1') {
            menu.dataset.armed = '';
            menu.textContent = 'Menu';
            return vip({ act: 'menu' });
          }
          menu.dataset.armed = '1';
          menu.textContent = canKeep ? 'End, no points' : 'Quit game?';
          keep.classList.toggle('hidden', !canKeep);
          setTimeout(() => {
            menu.dataset.armed = '';
            menu.textContent = 'Menu';
            keep.classList.add('hidden');
          }, canKeep ? 5000 : 3000);
        });
      }
    } else {
      vipBar.classList.add('hidden');
      delete vipBar.dataset.ready;
    }

    if (r.phase !== 'lobby') naming = false;
    if (r.phase === 'game') {
      const mod = gameById(r.gameId);
      const g = st.game as any;
      if (!mod?.views || !g) return mountScreen('wait', lookAtTv());
      timer(g.timer ?? null);
      if (me.key === r.mc && mod.views.pad) {
        current = null;
        return pad.render({ mod, inst: `${r.inst}:${r.rev ?? 0}`, pub: g, priv: st.priv[me.key], players: r.players, send: (data) => say('input', { inst: r.inst!, data }) });
      }
      const inIt = crew.filter((p) => p.role === 'player');
      if (r.family && !inIt.length && me.role === 'out') return mountScreen('out', lookAtTv('You’re sitting out', 'Tell the host when you’re ready to jump back in. Your points are safe.'));
      const lend = mod.views.lend?.({ pub: g, mine: inIt.map((p) => p.key) }) ?? null;
      if ((crew.length > 1 && mod.views.share) || lend) {
        current = null;
        const send = (data: unknown, as: string[]) => say('input', { inst: r.inst!, data, as });
        return shared.render({ mod, inst: `${r.inst}:${r.rev ?? 0}`, pub: g, priv: st.priv, mine: inIt, players: r.players, send, lend, draft });
      }
      shared.reset();
      const c: PhoneViewCtx = { pub: g, priv: st.priv[me.key] ?? null, me, players: r.players, send: (data) => say('input', { inst: r.inst!, data }), draft };
      const key = `game:${r.inst}:${r.rev ?? 0}:${mod.views.phone.key(c)}`;
      if (current?.key !== key) {
        body.innerHTML = '';
        const box = el('div', 'game-box fade-in');
        body.append(box);
        mod.views.phone.mount(box, c);
        current = { key, view: mod.views.phone };
      } else current.view?.update?.(body.firstElementChild as HTMLElement, c);
      return;
    }
    timer(null);
    shared.reset();
    pad.reset();
    /** Every game that counts is done, so the picking order is what's left. */
    const allDone = (!!r.family || !hasGifts()) && countedAll(r.played);
    if (r.phase === 'results') {
      const got = Math.round(r.result?.points[me.key] ?? 0);
      const key = `results:${theme()}:${r.played.length}:${me.vip}:${me.role}:${me.score}`;
      const sub = crew.length > 1 || (r.family && !me.listed) ? '' : me.role === 'player' ? `${got ? `+${got} this game · ` : ''}${me.score} total${rank ? ` · #${rank.place}` : ''}` : '';
      return mountScreen(
        key,
        me.vip
          ? `<div class="screen center"><h1 class="big">Scores are up!</h1><p class="muted">${esc(sub)}</p>${allDone ? '<button class="btn primary huge" data-order>${endLabel()}</button><button class="btn" data-go>Back to the games</button>' : '<button class="btn primary huge" data-go>Continue</button>'}</div>`
          : lookAtTv('Scores are up!', sub),
        (b) => {
          b.querySelector('[data-go]')?.addEventListener('click', () => vip({ act: 'start' }));
          b.querySelector('[data-order]')?.addEventListener('click', () => vip({ act: 'order', on: true }));
        },
      );
    }
    // Lobby / menu.
    if (r.intro) {
      const { slide: step, next } = r.intro;
      const rules = step === 'rules';
      if (!me.vip) return mountScreen(`intro:${step}`, lookAtTv('Look at the TV!', rules ? 'Here’s how the gift exchange works.' : 'Time to meet your host.'));
      return mountScreen(
        `intro:host:${step}:${next}`,
        rules
          ? `<div class="screen center"><div class="result-face">🎁</div><h1 class="big">Explain the gift exchange</h1><p class="muted">The rules are on the TV. Read them out, then start when everyone’s ready.</p><button class="btn primary huge" data-bow>${esc(next)}</button><button class="link" data-back>Back to the menu</button></div>`
          : `<div class="screen center"><div class="result-face">🎤</div><h1 class="big">You’re on, ${esc(me.name)}!</h1><p class="muted">Your introduction is on the TV. Take a bow, then move on when you’re ready.</p><button class="btn primary huge" data-bow>${esc(next)}</button><button class="link" data-back>Back to the menu</button></div>`,
        (b) => {
          b.querySelector('[data-bow]')?.addEventListener('click', () => vip({ act: 'intro', step }));
          b.querySelector('[data-back]')?.addEventListener('click', () => vip({ act: 'menu' }));
        },
      );
    }
    if (r.drafting && r.draft) {
      const d = r.draft;
      const n = d.log.length;
      const html = draftPhone({ draft: d, players: r.players, mine: crew, vip: me.vip, chosen });
      return mountScreen(`draft:${html}`, html, (b) => {
        // Only a new screen fades in, not every tap.
        if (chosen) b.firstElementChild?.classList.remove('fade-in');
        b.querySelectorAll<HTMLElement>('[data-choose]').forEach((x) =>
          x.addEventListener('click', () => {
            chosen = x.dataset.choose!;
            render();
          }),
        );
        b.querySelector('[data-pick]')?.addEventListener('click', () => {
          if (chosen) say('draft', { key: chosen, n });
          chosen = null;
        });
        b.querySelectorAll<HTMLElement>('[data-op]').forEach((x) =>
          x.addEventListener('click', () => {
            if (x.dataset.op === 'restart' && !x.dataset.armed) {
              x.dataset.armed = '1';
              x.textContent = 'Sure? Tap again';
              return;
            }
            vip({ act: 'draft', op: x.dataset.op as 'undo' });
          }),
        );
      });
    }
    chosen = null;
    if (r.order && !hasGifts()) {
      // Level points share a place.
      const by = places(r.order.map((k) => r.players.find((p) => p.key === k)?.score ?? 0));
      const mine = crew.map((p) => ({ p, n: by[r.order!.indexOf(p.key)] })).filter((x) => x.n).sort((a, b) => a.n - b.n);
      const list = mine.length > 1 ? `<ul class="picks-at">${mine.map(({ p, n }) => `<li><b>#${n}</b> ${esc(p.name)}</li>`).join('')}</ul>` : mine.length ? `<p class="kicker">${mine[0].n === 1 ? 'You win!' : 'You finished'}</p><div class="pick-n">#${mine[0].n}</div>` : '';
      return mountScreen(
        `crown:${r.order.join()}:${mine.map((x) => x.n)}:${me.vip}`,
        `<div class="screen center"><div class="result-face">${mine[0]?.n === 1 ? '👑' : '🏆'}</div>${list || '<h1 class="big">Crown the winner!</h1>'}${me.vip ? '<p class="muted">The final scores are on the TV.</p><button class="btn primary huge" data-games>Back to the games</button>' : '<p class="muted">The final scores are on the TV.</p>'}</div>`,
        (b) => b.querySelector('[data-games]')?.addEventListener('click', () => vip({ act: 'order', on: false })),
      );
    }
    if (r.order) {
      // The host isn't in the scoring, and picks after everyone who is.
      const place = (key: string) => r.order!.indexOf(key) + 1 || (me!.vip && key === me!.key ? r.order!.length + 1 : 0);
      const places = crew.map((p) => ({ p, n: place(p.key) })).filter((x) => x.n).sort((a, b) => a.n - b.n);
      const mine = places.length > 1 ? `<ul class="picks-at">${places.map(({ p, n }) => `<li><b>#${n}</b> ${esc(p.name)}</li>`).join('')}</ul>` : places.length ? `<p class="kicker">You pick</p><div class="pick-n">#${places[0].n}</div>` : '';
      return mountScreen(
        `order:${r.order.join()}:${me.vip}:${crew.map((p) => p.key)}`,
        `<div class="screen center"><div class="result-face">🎁</div>${mine || '<h1 class="big">The picking order is on the TV</h1>'}${me.vip ? '<button class="btn" data-flip>Flip the order</button><button class="btn primary huge" data-games>Back to the games</button>' : '<p class="muted">White elephant picking order</p>'}</div>`,
        (b) => {
          b.querySelector('[data-flip]')?.addEventListener('click', () => vip({ act: 'flip' }));
          b.querySelector('[data-games]')?.addEventListener('click', () => vip({ act: 'order', on: false }));
        },
      );
    }
    if (me.role === 'audience') {
      return mountScreen('lobby-aud', lookAtTv("You're in the audience", "You'll get a seat at the next game if there's room."));
    }
    if (naming) return namesScreen(r.players, !!r.family);
    const addBtn = `<button class="btn ${crew.length > 1 ? '' : 'ghost'}" data-names>👥 ${crew.length > 6 ? `${crew.length} players on this phone` : crew.length > 1 ? crew.map((p) => esc(p.name)).join(', ') : 'Add players on this phone'}</button>`;
    const wireNames = (b: HTMLElement) =>
      b.querySelector('[data-names]')?.addEventListener('click', () => {
        naming = true;
        render();
      });
    const crewKey = crew.map((p) => p.name).join();
    if (!me.vip) {
      const vipP = r.players.find((p) => p.vip);
      const picked = gameById(r.picked);
      return mountScreen(
        `lobby:${!!r.family}:${theme()}:${!!r.settings.older}:${r.picked}:${vipP?.key}:${me.look}:${me.role}:${me.name}:${crewKey}`,
        `<div class="screen center">${avatar(me.look, 140)}<h1 class="big">${me.role === 'out' ? 'You’re sitting out' : r.family ? `You're in, ${esc(me.name)}!` : "You're in!"}</h1><p class="muted">${me.role === 'out' ? 'Tell the host when you’re ready to jump back in.' : vipP ? `Waiting for ${esc(vipP.name)} to start${picked ? ` <b>${esc(picked.logic.title)}</b>` : ''}.` : 'Waiting for the game to start.'}</p>${addBtn}<button class="link" data-leave>${r.family ? `Not ${esc(me.name)}? Pick again` : 'Leave room'}</button></div>`,
        (b) => {
          wireNames(b);
          b.querySelector('[data-leave]')?.addEventListener('click', () => {
            say('leave', {});
            clearSession();
            active?.close();
            showJoin('', room);
          });
        },
      );
    }
    const seatedP = r.players.filter((p) => p.role === 'player');
    const listed = seatedP.filter((p) => p.listed && !p.vip).length;
    const seatedN = seatedP.length;
    const nBots = seatedP.filter((p) => p.bot).length;
    const picked = gameById(r.picked) ?? GAMES[0];
    const nPlaying = seatsFor(picked, seatedP).length;
    const need = picked.available && nPlaying < picked.logic.minPlayers ? `Needs ${picked.logic.minPlayers}+ players${picked.logic.hosted ? ' and you' : !canShare(picked) && seatedP.some((p) => p.phone) ? ', one phone each' : nBots && !picked.logic.bot ? ' (no bots)' : ''}` : '';
    const older = !!r.settings.older;
    mountScreen(
      `vip:${theme()}:${older}:${r.picked}:${seatedN}:${nBots}:${crewKey}:${listed}:${r.played.join()}:${r.draft?.done}`,
      `<div class="screen vip-menu">
        ${r.family ? `<div class="vip-head"><button class="btn" data-people>👥 People</button><button class="btn" data-draft>🧢 ${r.draft?.done ? 'Teams' : 'Draft'}</button>${allDone ? '' : `<button class="btn" data-order ${r.played.length ? '' : 'disabled'}>${hasGifts() ? '🎁 Order' : '🏆 Winner'}</button>`}</div>` : `<div class="vip-head"><button class="btn small" data-names>👥 ${crew.length > 1 ? `${crew.length} on this phone` : 'Add players'}</button>
        <span class="bot-ctl"><button class="btn small" data-bot="-" ${nBots ? '' : 'disabled'}>−</button><b>🤖 ${nBots}</b><button class="btn small" data-bot="+" ${seatedN >= BOT_SEATS ? 'disabled' : ''}>+</button></span></div>`}
        ${r.family ? '' : '<button class="btn primary" data-people>✏️ Type everyone’s names</button>'}
        <label class="theme-pick">Theme <select data-wear>${themeOptions(theme())}</select></label>
        <button class="switch" role="switch" aria-checked="${older}" data-older>Show more games<i></i></button>
        <div class="glist">${pickerGames(older).filter((g) => g.available).map(
          (g) => `<button class="gbtn ${g.logic.id === r.picked ? 'on' : ''}" data-g="${g.logic.id}" ${g.available ? '' : 'disabled'} style="--ac:${g.accent}"><span>${g.icon}</span>${g.isNew && !r.played.includes(g.logic.id) ? '<i class="new">NEW</i>' : ''}<b>${esc(g.logic.title)}${g.logic.bot ? ' <i class="botok">🤖</i>' : ''}${r.played.includes(g.logic.id) ? ' <i class="done">✓</i>' : ''}</b><small>${r.played.includes(g.logic.id) ? 'Played' : g.available ? esc(g.logic.tagline) : 'Coming soon'}</small></button>`,
        ).join('')}</div>
        ${allDone ? `<button class="btn primary huge" data-order>${endLabel()}</button>` : ''}
        <button class="btn ${allDone ? '' : 'primary huge'}" data-start ${need || !picked.available ? 'disabled' : ''}>${need || `${picked.logic.hosted ? 'Host' : 'Start'} ${esc(picked.logic.title)}`}</button>
      </div>`,
      (b) => {
        wireNames(b);
        b.querySelectorAll<HTMLButtonElement>('[data-g]').forEach((x) => x.addEventListener('click', () => vip({ act: 'pick', gameId: x.dataset.g! })));
        b.querySelector('[data-people]')?.addEventListener('click', () => showPeople(true));
        b.querySelector('[data-order]')?.addEventListener('click', () => vip({ act: 'order', on: true }));
        b.querySelector('[data-draft]')?.addEventListener('click', () => vip({ act: 'draft', op: 'open' }));
        b.querySelector<HTMLSelectElement>('[data-wear]')?.addEventListener('change', (e) => vip({ act: 'theme', theme: (e.target as HTMLSelectElement).value as Theme }));
        b.querySelector('[data-older]')?.addEventListener('click', () => vip({ act: 'older', on: !older }));
        b.querySelector('[data-start]')?.addEventListener('click', () => vip({ act: 'start' }));
        b.querySelectorAll<HTMLButtonElement>('[data-bot]').forEach((x) => x.addEventListener('click', () => vip({ act: x.dataset.bot === '+' ? 'addBot' : 'removeBot' })));
      },
    );
  }

  /** Add or take off the names of people sharing this phone. */
  function namesScreen(players: Player[], family: boolean): void {
    mountScreen(
      'names',
      `<div class="screen names">
        <p class="kicker center-t">Who's playing on this phone?</p>
        <form class="names-add"><input class="tin" maxlength="${NAME_MAX}" placeholder="Name" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" /><button class="btn primary">Add</button></form>
        <div class="names-list"></div>
        <p class="muted center-t names-tip">${family ? 'Tap everyone who’ll play on this phone.' : `Add everyone and play the whole game on this phone, or add just your team and let the others use theirs.`}</p>
        <button class="btn primary huge" data-done>Done</button>
      </div>`,
      (b) => {
        const input = b.querySelector<HTMLInputElement>('.tin')!;
        b.querySelector('form')!.addEventListener('submit', (e) => {
          e.preventDefault();
          if (cleanName(input.value)) say('seat', { act: 'add', name: input.value });
          input.value = '';
          input.focus();
        });
        b.querySelector('[data-done]')!.addEventListener('click', () => {
          // A name typed but not added yet still counts.
          if (cleanName(input.value)) say('seat', { act: 'add', name: input.value });
          naming = false;
          render();
        });
      },
    );
    const list = body.querySelector<HTMLElement>('.names-list')!;
    const crew = onPhone(players, me!.key);
    // With a family list, everyone who could go on this phone is one tap away.
    const free = family ? players.filter((p) => p.listed && !p.vip && !crew.includes(p)) : [];
    const html = crew
      .map((p) => `<button type="button" ${p.phone ? `data-drop="${p.key}" aria-label="Take ${esc(p.name)} off"` : 'disabled'} style="--pc:${color(p.look)}">${avatar(p.look, 34)}<span>${esc(p.name)}</span>${p.phone ? '<i>✕</i>' : ''}</button>`)
      .concat(free.map((p) => `<button type="button" class="free" data-add="${esc(p.name)}" ${p.phone || (p.held && p.connected) ? 'disabled' : ''} style="--pc:${color(p.look)}">${avatar(p.look, 34)}<span>${esc(p.name)}</span><i>+</i></button>`))
      .join('');
    if (list.dataset.html === html) return;
    list.dataset.html = html;
    list.innerHTML = html;
    list.querySelectorAll<HTMLButtonElement>('[data-drop]').forEach((x) => x.addEventListener('click', () => say('seat', { act: 'drop', key: x.dataset.drop! })));
    list.querySelectorAll<HTMLButtonElement>('[data-add]').forEach((x) => x.addEventListener('click', () => say('seat', { act: 'add', name: x.dataset.add! })));
    const full = players.filter((p) => p.role === 'player').length >= MAX_PLAYERS;
    const input = body.querySelector<HTMLInputElement>('.tin')!;
    input.disabled = full;
    input.placeholder = full ? `All ${MAX_PLAYERS} seats are taken` : 'Name';
  }

  /** The seat the TV says this phone has, if it does. */
  let myKey = myPidKey;
  function seat(): string | undefined {
    const key = st?.devices[myPidKey];
    if (key) myKey = key;
    return key;
  }

  // Shell countdown bar.
  let tInfo: { endsAt: number; total: number } | null = null;
  function timer(t: { endsAt: number; total: number } | null): void {
    tInfo = t;
    bar.classList.toggle('hidden', !t);
  }
  let raf = 0;
  const frame = () => {
    if (tInfo) {
      const left = Math.max(0, tInfo.endsAt + skew - Date.now());
      (bar.firstElementChild as HTMLElement).style.width = `${(100 * left) / tInfo.total}%`;
      bar.lastElementChild!.textContent = clock(left);
      bar.classList.toggle('urgent', left < 5000);
    }
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);

  transport.on((raw) => {
    const m = raw as HostMsg;
    if (m.from !== 'host') return;
    if (m.type === 'state') {
      st = m.payload;
      if (versionCheck(st.build)) return;
      skew = Date.now() - st.hostNow;
      lastStateAt = Date.now();
      cover.classList.add('hidden');
      // Not in the room (e.g. the host restarted without us): join again.
      const inRoom = !!seat();
      if (!inRoom && Date.now() - lastJoin > 3000) doJoin();
      render();
    } else if (m.type === 'err' && (m.payload.to === myPidKey || m.payload.to === myKey)) {
      if (!me) {
        clearSession();
        active?.close();
        showJoin(m.payload.text, room);
      } else showToast(m.payload.text);
    } else if (m.type === 'kicked' && (m.payload.to === myPidKey || m.payload.to === myKey)) {
      clearSession();
      active?.close();
      showJoin('The host removed you from this room.');
    } else if (m.type === 'closed') {
      clearSession();
      closed = true;
      cover.innerHTML = `<div><h1>The room has closed</h1><p class="muted">Ask for the new room code.</p><button class="btn primary big">Join another room</button></div>`;
      cover.classList.remove('hidden');
      cover.querySelector('button')!.addEventListener('click', () => {
        active?.close();
        showJoin();
      });
    }
  });

  let lastJoin = 0;
  function doJoin(): void {
    lastJoin = Date.now();
    say('join', { name: myName, ...(asHost ? { host: true } : {}), ...(resumed ? { again: true } : {}) });
  }

  const hello = (sync: boolean) => say('hello', { sync });
  void transport.ready.then(() => {
    doJoin();
    hello(true);
  });
  const hb = setInterval(() => hello(!st), 4000);
  const watchdog = setInterval(() => {
    if (closed || !lastStateAt) return;
    const quiet = Date.now() - lastStateAt;
    if (quiet > HOST_GONE_MS) {
      cover.innerHTML = `<div><h1>The TV has left</h1><p class="muted">This room ends when the host closes it. If they're coming back, wait here.</p><button class="btn primary big">Join another room</button></div>`;
      cover.classList.remove('hidden');
      cover.querySelector('button')!.addEventListener('click', () => {
        clearSession();
        active?.close();
        showJoin();
      });
    } else if (quiet > HOST_LOST_MS && cover.classList.contains('hidden')) {
      cover.innerHTML = `<div><div class="spinner"></div><h1>Lost the TV…</h1><p class="muted">Reconnecting to room ${room}.</p></div>`;
      cover.classList.remove('hidden');
    }
  }, 2000);
  const onVisible = () => {
    if (document.visibilityState === 'visible') hello(true);
  };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', onVisible);

  active = {
    close() {
      playing = false;
      clearInterval(hb);
      clearInterval(watchdog);
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onVisible);
      transport.close();
      active = null;
    },
  };
  render();
}

// ---- Boot ------------------------------------------------------------------------------
trackPresence('phone');
keepAwake(() => playing);
const want = normalizeRoomCode(params.get('room') ?? '');
const session = loadSession();
if (session && (!want || want === session.room)) {
  history.replaceState(null, '', `?room=${session.room}`);
  play(session.room, session.name, session.host, true);
} else showJoin();
