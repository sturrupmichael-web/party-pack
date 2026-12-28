/** The end of a Normal or New Year's evening: the winner, the top three, and everyone's place. */
import { places } from '../core/night';
import { themed } from '../core/theme';
import { avatar, color } from './avatars';
import { listNames } from './common';
import { esc } from './dom';

export interface Finisher {
  key: string;
  name: string;
  look: number;
  total: number;
  /** Points from each game, for a family list. */
  games?: Array<{ icon: string; points: number; sat: boolean }>;
}

const MEDALS = ['🥇', '🥈', '🥉'];
/** Falling paper. Spread out by the golden ratio, so it looks random but never clumps. */
const confetti = (): string =>
  `<div class="confetti" aria-hidden="true">${Array.from({ length: 44 }, (_, i) => `<i style="--x:${((i * 61.8) % 100).toFixed(1)}%;--d:${((i * 0.37) % 5).toFixed(2)}s;--s:${(4 + ((i * 1.3) % 3)).toFixed(1)}s;--h:${(i * 137) % 360}"></i>`).join('')}</div>`;

/** `rows` come best first. */
export function crownScreen(rows: Finisher[], note: string): string {
  const place = places(rows.map((r) => r.total));
  const won = rows.filter((r, i) => place[i] === 1 && r.total > 0).map((r) => r.name);
  const title = !won.length
    ? 'Nobody has any points yet'
    : won.length > 1
      ? `${esc(listNames(won))} share the crown!`
      : `${esc(won[0])} ${themed({ normal: 'wins game night!', christmas: 'wins Christmas!', newyear: 'is the New Year’s champion!' })}`;
  const games = (r: Finisher) => (r.games ? `<span class="gs">${r.games.map((g) => `<i class="${g.sat ? 'sat' : ''}">${g.icon} ${g.points}${g.sat ? '*' : ''}</i>`).join('')}</span>` : '');
  // Second, first, third, the way they'd stand on it.
  const podium = [1, 0, 2]
    .filter((i) => rows[i])
    .map((i) => {
      const r = rows[i];
      return `<div class="pod p${place[i]} pop" style="--pc:${color(r.look)};animation-delay:${[1.1, 0.7, 0.3][i]}s">${place[i] === 1 ? '<em>👑</em>' : ''}${avatar(r.look, i ? 104 : 140)}<b class="nm">${esc(r.name)}</b><div class="step"><span>${MEDALS[place[i] - 1] ?? place[i]}</span><strong>${r.total}</strong>${games(r)}</div></div>`;
    })
    .join('');
  const rest = rows.slice(3);
  return `<div class="order crown">${won.length ? confetti() : ''}
    <div class="kicker">🏆 Final scores</div><h1 class="title-l">${title}</h1>
    <div class="podium">${podium}</div>
    <ol style="--rows:${Math.ceil(rest.length / (rest.length > 8 ? 3 : 2))}" class="${rest.length > 8 ? 'three' : ''}">${rest
      .map((r, i) => `<li style="--pc:${color(r.look)};animation-delay:${1.3 + 0.05 * i}s"><b class="pl">${place[i + 3]}</b>${avatar(r.look, 48)}<span class="nm">${esc(r.name)}</span>${rest.length > 8 ? '' : games(r)}<b class="tot">${r.total}</b></li>`)
      .join('')}</ol>
    <div class="order-foot"><p class="muted">${note}</p><button class="btn primary" data-act="back">Back to the games</button></div>
  </div>`;
}
