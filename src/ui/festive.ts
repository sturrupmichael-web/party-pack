import { GAMES, gameById } from '../games';
import { useFestiveIcons } from './avatars';
import type { RoomPublic } from '../core/room';

/** The pack's name, in two parts so pages can put the second in gold (or on its own line). */
const NAMES = {
  usual: { logo: '◆', first: 'Game Night', second: 'Pack' },
  christmas: { logo: '🎄', first: 'Christmas Family', second: 'Game Night' },
};

/** The pack is in its Christmas clothes while only the featured games are listed (the usual state). */
export function isChristmas(older = false): boolean {
  return !older && GAMES.some((g) => g.festive);
}

/** The play-test switch is on offer: in the Christmas clothes, or with a Christmas game picked from the full list. */
export function canRehearse(older: boolean | undefined, picked: string): boolean {
  return isChristmas(older) || !!gameById(picked)?.festive;
}

export function packName(older = false): (typeof NAMES)['usual'] {
  return isChristmas(older) ? NAMES.christmas : NAMES.usual;
}

/**
 * Dress the page for what's on screen (styles/festive.css) and name it. Games with a
 * `festive` palette always get their Christmas look and player icons, results included. The
 * main page and the phone's join and menu screens get it while only the featured games are
 * listed. With no room yet, assume a new one, where that's so.
 */
export function dressUp(room?: Pick<RoomPublic, 'phase' | 'gameId' | 'result' | 'settings'>): void {
  const older = room?.settings.older;
  const id = room?.phase === 'game' ? room.gameId : room?.phase === 'results' ? room.result?.gameId : null;
  const palette = id ? gameById(id)?.festive : isChristmas(older) ? 'pine' : undefined;
  if (palette) document.body.dataset.festive = palette;
  else delete document.body.dataset.festive;
  useFestiveIcons(!!palette || isChristmas(older));
  const { first, second } = packName(older);
  document.title = `${document.body.classList.contains('phone') ? 'Join · ' : ''}${first} ${second}`;
}
