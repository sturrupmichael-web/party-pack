/**
 * "Please welcome your host": on the TV once an evening, before the family's first game.
 * The words don't wait for the picture, so if it won't load they carry the introduction alone.
 */
import photo from '../images/host.webp';
import { el, esc } from './dom';

/** Fetch the picture ahead of time, so it's ready when the first game starts. */
export function preloadIntro(): void {
  new Image().src = photo;
}

export function introScreen(host: string, game: string, onStart: () => void): HTMLElement {
  const box = el(
    'div',
    'host-intro',
    `<div class="hi-words"><div class="kicker">Please welcome your host</div><h1>${esc(host)}</h1><button class="btn primary big">Start ${esc(game)}</button></div>`,
  );
  box.querySelector('button')!.addEventListener('click', onStart);
  const pic = el('img', 'hi-pic');
  pic.alt = '';
  pic.addEventListener('load', () => box.classList.add('has-pic'));
  pic.addEventListener('error', () => pic.remove());
  pic.src = photo;
  box.append(pic);
  return box;
}
