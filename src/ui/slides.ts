/**
 * How the TV moves from one screen of a game to the next (styles/slides.css). Decoration only:
 * the new screen is in the page and live at once, nothing here takes a click or holds the game
 * up, and a new slide cuts short whatever is still moving. Timers and phones never wait for it.
 */
import { el, esc } from './dom';

export interface Slide {
  /** A screen drawn again with the same id (a shuffle, a corrected name) doesn't move. */
  id: string;
  /**
   * push: the old screen leaves on the left as the new one arrives.
   * ribbon: a candy ribbon sweeps across, with `label` on it.
   * grow / shrink: a Jeopardy clue comes out of its square on the board, or goes back in.
   * flip: the Jeopardy card turns over.
   * paper: a fresh Pictionary sheet. write: new words on the same sheet.
   */
  how: 'push' | 'ribbon' | 'grow' | 'shrink' | 'flip' | 'paper' | 'write';
  label?: string;
  /** Where on the card it grows from, in percent. A later shrink goes back to the same place. */
  at?: [number, number];
}

/** Longer than any slide. After this the page is just as it would be without one. */
const DONE_MS = 1500;

const still = window.matchMedia('(prefers-reduced-motion: reduce)');
let finish: (() => void) | null = null;

/** Put `box` on screen in place of whatever `main` shows. Without a slide, it just fades in. */
export function showSlide(main: HTMLElement, box: HTMLElement, slide: Slide | null): void {
  finish?.();
  if (!slide || still.matches) {
    box.classList.add('fade-in');
    main.replaceChildren(box);
    return;
  }
  const { how, label, at } = slide;
  const old = main.querySelector<HTMLElement>(':scope > .game-screen');
  if (at) {
    main.style.setProperty('--from-x', `${at[0]}%`);
    main.style.setProperty('--from-y', `${at[1]}%`);
  }
  box.classList.add('sl-in');
  old?.classList.remove('fade-in');
  old?.classList.add('sl-out');
  main.replaceChildren(...(old ? [old, box] : [box]));
  main.dataset.slide = how;
  const ribbon = how === 'ribbon' ? el('div', 'sl-ribbon', `<b>${esc(label)}</b>`) : null;
  if (ribbon) main.after(ribbon);
  finish = () => {
    clearTimeout(timer);
    finish = null;
    old?.remove();
    ribbon?.remove();
    box.classList.remove('sl-in');
    delete main.dataset.slide;
  };
  const timer = setTimeout(finish, DONE_MS);
}
