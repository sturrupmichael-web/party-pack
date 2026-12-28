import { type Theme, asTheme, hasGifts, setTheme, theme, themed } from '../core/theme';
import { gameById } from '../games';
import { type IconSet, useIcons } from './avatars';
import type { RoomPublic } from '../core/room';

/** The pack's name, in two parts so pages can put the second in gold (or on its own line). */
const NAMES: Record<Theme, { logo: string; first: string; second: string }> = {
  normal: { logo: '🎲', first: 'Family', second: 'Game Night' },
  christmas: { logo: '🎄', first: 'Christmas Family', second: 'Game Night' },
  newyear: { logo: '🎆', first: 'New Year’s Family', second: 'Game Night' },
};
export const packName = (): (typeof NAMES)[Theme] => themed(NAMES);

/** The button that ends the evening. */
export const endLabel = (): string => (hasGifts() ? '🎁 Picking order' : '🏆 Crown the winner');

/** Which player pictures go with it. The older games keep the office set they came with. */
const ICONS: Record<Theme, IconSet> = { normal: 'party', christmas: 'festive', newyear: 'midnight' };

/**
 * Dress the page for the theme the host picked, and for what's on screen (styles/festive.css and
 * styles/themes.css), and name it. The main page, the phone's join and menu screens and the games
 * marked `festive` all follow the theme. The older games look the way they always have.
 * With no room yet, it's whatever theme was last set.
 */
export function dressUp(room?: Pick<RoomPublic, 'phase' | 'gameId' | 'result' | 'settings'>): void {
  if (room) setTheme(asTheme(room.settings.theme));
  const id = room?.phase === 'game' ? room.gameId : room?.phase === 'results' ? room.result?.gameId : null;
  const palette = id ? gameById(id)?.festive : 'pine';
  const { dataset } = document.body;
  delete dataset.festive;
  delete dataset.theme;
  if (palette) dataset.theme = theme();
  // The Christmas look came first, and has two palettes of its own.
  if (palette && theme() === 'christmas') dataset.festive = palette;
  useIcons(palette ? ICONS[theme()] : 'office');
  const { first, second } = packName();
  document.title = `${document.body.classList.contains('phone') ? 'Join · ' : ''}${first} ${second}`;
}
