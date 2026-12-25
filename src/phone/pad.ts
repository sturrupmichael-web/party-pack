/** The host's phone in a hosted game: what to read out, the answer, and the buttons that run it. */
import type { GameModule, Pad, PadButton, PadPeek } from '../core/game';
import { stepOf } from '../core/hosted';
import type { Player } from '../core/room';
import { esc } from '../ui/dom';

export interface PadHost {
  render(c: { mod: GameModule; inst: string; pub: any; priv: any; players: Player[]; send(data: unknown): void }): void;
  reset(): void;
}

const button = (b: PadButton) =>
  `<button class="pad-btn ${b.tone ?? ''}" data-id="${esc(b.id)}" ${b.disabled ? 'disabled' : ''} ${b.color ? `style="--tc:${b.color}"` : ''}><b>${esc(b.label)}</b>${b.sub ? `<small>${esc(b.sub)}</small>` : ''}</button>`;

function html(p: Pad): string {
  return `<div class="screen pad">
    <p class="kicker">🎤 You're the host</p><h1 class="pad-title">${esc(p.title)}</h1>
    ${p.say ? `<p class="pad-say">${esc(p.say)}</p>` : ''}
    ${p.secret ? `<div class="pad-secret"><small>Answer · only you see this</small><b>${esc(p.secret.text)}</b>${p.secret.note ? `<span>${esc(p.secret.note)}</span>` : ''}</div>` : ''}
    ${p.tip ? `<p class="muted pad-tip">${esc(p.tip)}</p>` : ''}
    ${p.peeks?.length ? `<p class="kicker">Pass your phone to</p><div class="pad-group" style="--cols:${p.peeks.length > 1 ? 2 : 1}">${p.peeks.map((k) => `<button class="pad-btn on" data-peek="${esc(k.key)}"><b>🤫 ${esc(k.name)}</b></button>`).join('')}</div>` : ''}
    ${(p.groups ?? []).map((g) => `${g.title ? `<p class="kicker">${esc(g.title)}</p>` : ''}<div class="pad-group ${g.small ? 'small' : ''}" style="--cols:${g.cols}">${g.buttons.map(button).join('')}</div>`).join('')}
    <div class="pad-foot">${p.undo ? `<button class="btn" data-undo>↩ Undo ${esc(p.undo)}</button>` : ''}${p.next ? `<button class="btn primary huge" data-next ${p.nextOff ? 'disabled' : ''}>${esc(p.next)}</button>` : ''}</div>
  </div>`;
}

const passTo = (name: string) =>
  `<div class="screen center pad-cover"><p class="kicker">Pass the phone to</p><h1 class="big">${esc(name)}</h1><button class="btn primary huge" data-open>I'm ${esc(name)}, show me</button><button class="link" data-back>Back to the host</button></div>`;
const opened = (k: PadPeek, extra: boolean) =>
  `<div class="screen pad pad-cover"><p class="kicker">${esc(k.kicker)}</p>${k.text ? `<p class="pad-ask">${esc(k.text)}</p>` : ''}${k.extra ? `<button class="bet-toggle ${extra ? 'on' : ''}" data-extra aria-pressed="${extra}">${esc(extra ? k.extra.on : k.extra.label)}</button>` : ''}<div class="pad-group" style="--cols:${k.choices.length > 4 ? 2 : 1}">${k.choices.map(button).join('')}</div></div>`;
const giveBack = '<div class="screen center pad-cover"><div class="result-face">🎤</div><h1 class="big">Give the phone back to the host</h1><button class="btn primary huge" data-home>I\'m the host</button></div>';

export function hostPad(body: HTMLElement): PadHost {
  let shown = '';
  let box: HTMLElement | null = null;
  /** What covers the pad while the phone is out of the host's hands. */
  let away: { mode: 'pass' | 'open' | 'back'; key: string; extra?: boolean } | null = null;
  /** Names that have had their turn on this screen. */
  let served: string[] = [];
  let now: { peeks: PadPeek[]; tap(data: object): void } = { peeks: [], tap: () => {} };

  /** Draw the cover, if the phone is away. */
  const cover = () => {
    box!.querySelector('.pad-cover')?.remove();
    if (!away) return;
    const peek = now.peeks.find((k) => k.key === away!.key);
    // The game moved on while a player was looking: they mustn't see the host's screen.
    if (!peek) away.mode = 'back';
    box!.insertAdjacentHTML('beforeend', away.mode === 'back' ? giveBack : away.mode === 'pass' ? passTo(peek!.name) : opened(peek!, !!away.extra));
    const el = box!.querySelector('.pad-cover')!;
    const go = (sel: string, to: typeof away) => el.querySelector(sel)?.addEventListener('click', () => ((away = to), cover()));
    go('[data-open]', { mode: 'open', key: away.key });
    go('[data-back]', { mode: 'back', key: '' });
    go('[data-home]', null);
    go('[data-extra]', { ...away, extra: !away.extra });
    el.querySelectorAll<HTMLElement>('[data-id]').forEach((b) =>
      b.addEventListener('click', () => {
        const one = !b.dataset.id;
        const id = `${b.dataset.id}${away!.extra ? peek!.extra!.id : ''}`;
        served.push(away!.key);
        // Straight on to the next name, unless this was only one person having another look.
        const next = one ? undefined : now.peeks.find((k) => !served.includes(k.key));
        const { tap } = now;
        away = next ? { mode: 'pass', key: next.key } : { mode: 'back', key: '' };
        cover();
        if (!one) tap({ t: 'act', id });
      }),
    );
  };

  return {
    render({ mod, inst, pub, priv, players, send }) {
      const step = stepOf(pub);
      const pad = mod.views.pad!({ pub, priv: priv ?? {}, players });
      const next = html(pad);
      const sig = `${inst}:${step}:${next}`;
      now = { peeks: pad.peeks ?? [], tap: (data) => send({ ...data, step }) };
      // Only when it differs, so a broadcast can't swallow a tap or jump the scroll.
      if (sig === shown && box?.isConnected) return;
      const same = shown.startsWith(`${inst}:${step}:`) && box?.isConnected;
      shown = sig;
      if (!same) {
        body.innerHTML = '<div class="game-box fade-in"></div>';
        box = body.firstElementChild as HTMLElement;
        served = [];
      }
      const at = same ? box!.querySelector('.pad')!.scrollTop : 0;
      box!.innerHTML = next;
      const main = box!.querySelector('.pad')!;
      main.scrollTop = at;
      const tap = (sel: string, data: (b: HTMLElement) => object) =>
        main.querySelectorAll<HTMLElement>(sel).forEach((b) =>
          b.addEventListener('click', () => {
            try {
              navigator.vibrate?.(20);
            } catch {
              /* ignore */
            }
            send({ ...data(b), step });
          }),
        );
      tap('[data-id]', (b) => ({ t: 'act', id: b.dataset.id }));
      tap('[data-undo]', () => ({ t: 'act', id: 'undo' }));
      tap('[data-next]', () => ({ t: 'next' }));
      main.querySelectorAll<HTMLElement>('[data-peek]').forEach((b) =>
        b.addEventListener('click', () => {
          away = { mode: 'pass', key: b.dataset.peek! };
          cover();
        }),
      );
      cover();
    },
    reset() {
      shown = '';
      box = null;
      away = null;
      served = [];
    },
  };
}
