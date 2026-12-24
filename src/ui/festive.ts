import { gameById } from '../games';
import type { RoomPublic } from '../core/room';

/**
 * Dress the page for the game on screen. Games with a `festive` palette get the
 * Christmas look (styles/festive.css) while they run and on their results;
 * everything else, the lobby included, keeps the pack's normal colours.
 */
export function dressUp(room?: Pick<RoomPublic, 'phase' | 'gameId' | 'result'>): void {
  const id = room?.phase === 'game' ? room.gameId : room?.phase === 'results' ? room.result?.gameId : null;
  const palette = gameById(id)?.festive;
  if (palette) document.body.dataset.festive = palette;
  else delete document.body.dataset.festive;
}
