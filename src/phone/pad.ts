/** The host's phone in a hosted game: what to read out, the answer, and the buttons that run it. */
import type { GameModule, Pad, PadButton } from '../core/game';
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
    ${(p.groups ?? []).map((g) => `${g.title ? `<p class="kicker">${esc(g.title)}</p>` : ''}<div class="pad-group ${g.small ? 'small' : ''}" style="--cols:${g.cols}">${g.buttons.map(button).join('')}</div>`).join('')}
    <div class="pad-foot">${p.undo ? `<button class="btn" data-undo>↩ Undo ${esc(p.undo)}</button>` : ''}${p.next ? `<button class="btn primary huge" data-next ${p.nextOff ? 'disabled' : ''}>${esc(p.next)}</button>` : ''}</div>
  </div>`;
}

export function hostPad(body: HTMLElement): PadHost {
  let shown = '';
  let box: HTMLElement | null = null;
  return {
    render({ mod, inst, pub, priv, players, send }) {
      const step = stepOf(pub);
      const next = html(mod.views.pad!({ pub, priv: priv ?? {}, players }));
      const sig = `${inst}:${step}:${next}`;
      // Only when it differs, so a broadcast can't swallow a tap or jump the scroll.
      if (sig === shown && box?.isConnected) return;
      const same = shown.startsWith(`${inst}:${step}:`) && box?.isConnected;
      shown = sig;
      if (!same) {
        body.innerHTML = '<div class="game-box fade-in"></div>';
        box = body.firstElementChild as HTMLElement;
      }
      const at = same ? box!.querySelector('.pad')!.scrollTop : 0;
      box!.innerHTML = next;
      box!.querySelector('.pad')!.scrollTop = at;
      const tap = (sel: string, data: (b: HTMLElement) => object) =>
        box!.querySelectorAll<HTMLElement>(sel).forEach((b) =>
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
    },
    reset() {
      shown = '';
      box = null;
    },
  };
}
