/** The white elephant gift exchange, explained on the TV: once before the first game, and again with the picking order. */
import { el, esc } from './dom';

/** The house rules. Change them here and both screens follow. */
const RULES = ['On your turn, open a gift or steal one that’s already open.', 'If your gift is stolen, open or steal again.', 'After three steals, a gift is safe.'];

/** Who picks when, in a sentence or two. The host doesn't play, so they always pick last. */
const orderWords = (host: string, winnerLast: boolean): string =>
  winnerLast ? `The lowest score picks first, then on up to the highest. ${host} is hosting, so ${host} picks last of all.` : `The highest score picks first, then on down the list. ${host} is hosting, so ${host} picks last.`;

/** Before the first game. */
export function elephantScreen(host: string, winnerLast: boolean, next: string, onNext: () => void): HTMLElement {
  const box = el(
    'div',
    'intro elephant',
    `<div class="kicker">🎁 White elephant gift exchange</div><h1 class="title-l">Today’s points decide who picks when</h1>
    <ol class="rules">${['Every game earns you points, and they add up.', orderWords(host, winnerLast), ...RULES].map((r) => `<li>${esc(r)}</li>`).join('')}</ol>
    <button class="btn primary big">${esc(next)}</button>`,
  );
  box.querySelector('button')!.addEventListener('click', onNext);
  return box;
}

/** Above the picking order at the end. */
export const elephantRecap = (host: string, winnerLast: boolean): string => `<div class="order-how"><p><b>${esc(orderWords(host, winnerLast))}</b></p><p>${RULES.map(esc).join(' ')}</p></div>`;
