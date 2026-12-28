/**
 * A phone with several players on it. The game says what the phone should show
 * (GameViews.share); this runs it: cover screens while the phone is handed
 * over, a name strip so everyone knows whose go it is, and the player's own
 * screen inside. Inputs go out in that player's name.
 */
import type { GameModule, Lend, PhoneViewCtx, ShareCtx, ShareStep } from '../core/game';
import type { Player } from '../core/room';
import { avatar, color } from '../ui/avatars';
import { lookAtTv } from '../ui/common';
import { pickList } from '../ui/components';
import { el, esc } from '../ui/dom';

export interface SharedCtx {
  mod: GameModule;
  inst: string;
  pub: any;
  priv: Record<string, unknown>;
  /** Players on this phone, its owner first. */
  mine: Player[];
  players: Player[];
  send(data: unknown, as: string[]): void;
  /** Pass the phone to this teammate instead of asking the game. */
  lend?: Lend | null;
  draft: PhoneViewCtx['draft'];
}

export interface SharedPhone {
  render(c: SharedCtx): void;
  /** Something else took over the screen: start afresh next time. */
  reset(): void;
}

export function sharedPhone(body: HTMLElement): SharedPhone {
  /** Whose go it is this step, when somebody chose. */
  let turn = { step: '', key: '' };
  /** The step and player whose cover screen has been tapped away. */
  let opened = '';
  /** What's on screen. */
  let shown = '';
  let box: HTMLElement | null = null;

  /** Swap in a new screen unless it's already up. Returns the element to fill, or null. */
  function fresh(key: string): HTMLElement | null {
    if (shown === key && box?.isConnected) return null;
    shown = key;
    body.innerHTML = '';
    box = el('div', 'game-box fade-in');
    body.append(box);
    return box;
  }

  function playerCtx(c: SharedCtx, key: string): PhoneViewCtx {
    return {
      pub: c.pub,
      priv: c.priv[key] ?? null,
      me: c.players.find((p) => p.key === key)!,
      players: c.players,
      // A phone on loan speaks for whoever's it is.
      send: (data) => c.send(data, [c.lend?.to === key ? c.lend.from : key]),
      // Everyone's half-typed answers stay their own.
      draft: { get: (k) => c.draft.get(`${key}.${k}`), set: (k, v) => c.draft.set(`${key}.${k}`, v) },
      shared: true,
    };
  }

  /** One player's own screen, under a strip with their name when it's their go. */
  function playerScreen(c: SharedCtx, step: string, key: string, strip: boolean): void {
    const view = c.mod.views.phone;
    const pc = playerCtx(c, key);
    const into = fresh(`${step}:as:${key}:${strip}:${view.key(pc)}`);
    if (!into) return view.update?.(box!.querySelector<HTMLElement>('.share-in')!, pc);
    into.classList.add('share-box');
    into.style.setProperty('--me', color(pc.me.look));
    into.innerHTML = `${strip ? `<div class="share-who">${avatar(pc.me.look, 34)}<b>${esc(pc.me.name)}</b></div>` : ''}<div class="share-in"></div>`;
    view.mount(into.querySelector<HTMLElement>('.share-in')!, pc);
  }

  function cover(c: SharedCtx, step: string, key: string, keys: string[]): void {
    const into = fresh(`${step}:cover:${key}:${keys.length > 1}:${!!c.lend}`);
    if (!into) return;
    const p = c.players.find((x) => x.key === key)!;
    const name = esc(p.name);
    const own = !!c.lend && !p.phone && !p.bot && p.connected && (!p.listed || !!p.held);
    into.style.setProperty('--me', color(p.look));
    into.innerHTML = `<div class="screen share-cover"><p class="kicker center-t">Pass the phone to</p>
      <button class="card-btn">${avatar(p.look, 120)}<span class="big">${name}</span><span class="muted">Nobody else look!${own ? ` ${name} can use their own phone too.` : ''}</span><span class="btn primary">I'm ${name}</span></button>
      ${keys.length > 1 ? '<button class="link" data-next>Someone else first</button>' : ''}</div>`;
    into.querySelector('.card-btn')!.addEventListener('click', () => {
      opened = `${step}:${key}`;
      render(c);
    });
    into.querySelector('[data-next]')?.addEventListener('click', () => {
      turn = { step, key: keys[(keys.indexOf(key) + 1) % keys.length] };
      render(c);
    });
  }

  let latest: SharedCtx | null = null;

  function render(from: SharedCtx): void {
    // A tap may come from a screen drawn a few broadcasts ago: always use the newest state.
    const c = latest?.inst === from.inst ? latest : from;
    const { pub } = c;
    const step = `${c.inst}:${pub.step ?? `${pub.round}:${pub.phase}`}`;
    const ctx: ShareCtx = { pub, priv: (k) => c.priv[k] ?? null, mine: c.mine.map((p) => p.key), players: c.players, send: c.send };
    const s: ShareStep = c.lend ? { do: c.lend.secret ? 'pass' : 'each', keys: [c.lend.to] } : c.mod.views.share!(ctx);
    if (s.do === 'as') return playerScreen(c, step, s.key, false);
    if (s.do === 'tv') {
      const html = lookAtTv(s.title, s.sub);
      const into = fresh(`${step}:tv:${html}`);
      if (into) into.innerHTML = html;
      return;
    }
    if (s.do === 'own') {
      const into = fresh(`${step}:own:${s.html}`);
      if (!into) return;
      into.innerHTML = s.html;
      return s.wire(into);
    }
    const chosen = turn.step === step && s.keys.includes(turn.key);
    if (s.do === 'first' && !chosen) {
      const into = fresh(`${step}:first`);
      if (!into) return;
      return pickList(into, {
        title: s.title,
        sub: s.sub,
        items: s.keys.map((k) => c.players.find((p) => p.key === k)!).map((p) => ({ id: p.key, label: p.name, icon: avatar(p.look, 40) })),
        cols: 1,
        onPick: (key) => {
          turn = { step, key };
          render(c);
        },
      });
    }
    const key = chosen ? turn.key : s.keys[0];
    if (s.do === 'pass' && opened !== `${step}:${key}`) return cover(c, step, key, s.keys);
    playerScreen(c, step, key, true);
  }

  return {
    render(c) {
      latest = c;
      render(c);
    },
    reset() {
      shown = '';
      box = null;
      latest = null;
    },
  };
}
