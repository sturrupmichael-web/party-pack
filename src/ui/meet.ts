/** The slide that opens a hosted game: who's playing, and with whom. */
import type { Player } from '../core/room';
import { avatar } from './avatars';
import { esc } from './dom';

export interface Side {
  /** Left out when it's everyone for themselves. */
  name?: string;
  color: string;
  keys: string[];
}

export function meet(game: string, players: Player[], sides: Side[]): string {
  const solo = sides.length === 1;
  return `<div class="intro"><div class="kicker">${esc(game)}</div><h1 class="title-l">Meet the ${solo ? 'players' : 'teams'}</h1>
    <div class="meet-sides ${solo ? 'solo' : ''}" style="--n:${sides.length}">${sides
      .map((s) => `<div class="meet-side pop" style="--tc:${s.color}">${s.name ? `<h2>${esc(s.name)}</h2>` : ''}<div>${s.keys.map((k) => players.find((p) => p.key === k)).map((p) => (p ? `<span>${avatar(p.look, 72)}<b>${esc(p.name)}</b></span>` : '')).join('')}</div></div>`)
      .join('')}</div></div>`;
}
