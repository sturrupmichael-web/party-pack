/** The captains' draft on the TV, and the parts of it the phones share. */
import { DRAFT_COLORS, type Draft, crewOf, pool, snake, upNow } from '../core/draft';
import type { Player } from '../core/room';
import { avatar, color } from './avatars';
import { esc } from './dom';

const nameOf = (players: Player[], key: string): string => players.find((p) => p.key === key)?.name ?? 'Captain';
/** Whose pick it is, by name. */
export const captainUp = (d: Draft, players: Player[]): string => nameOf(players, d.crews[upNow(d)].captain);
export const teamColor = (t: number): string => DRAFT_COLORS[t] ?? '#ffffff';

export function draftScreen(d: Draft, players: Player[]): string {
  const left = pool(d, players);
  const up = upNow(d);
  const total = d.log.length + left.length;
  const seats = Math.ceil((d.crews.reduce((n, c) => n + c.keys.length, 0) + left.length) / d.crews.length);
  const latest = d.log[d.log.length - 1];
  const next = Array.from({ length: Math.min(6, left.length - 1) }, (_, i) => snake(d.log.length + 1 + i, d.crews.length));
  const teams = d.crews
    .map((c, t) => {
      const rows = Array.from({ length: Math.max(seats, c.keys.length) }, (_, i) => {
        const p = players.find((x) => x.key === c.keys[i]);
        if (!p) return '<li class="open"></li>';
        return `<li class="${p.key === latest ? 'fresh' : ''}">${avatar(p.look, 56)}<span>${esc(p.name)}</span>${p.key === c.captain ? '<i>Captain</i>' : ''}</li>`;
      }).join('');
      return `<section class="df-team ${left.length && t === up ? 'on' : ''}" style="--tc:${teamColor(t)}"><h2>${esc(c.name)}</h2><ol>${rows}</ol></section>`;
    })
    .join('');
  return `<div class="draft">
    <div class="kicker">🧢 Team draft${left.length ? ` · Pick ${d.log.length + 1} of ${total}` : ''}</div>
    <h1 class="title-l">${left.length ? `<b style="color:${teamColor(up)}">${esc(captainUp(d, players))}</b>, pick a player!` : 'The teams are set!'}</h1>
    <div class="df-teams">${teams}</div>
    ${left.length ? `<div class="df-pool">${left.map((p) => `<button data-pick="${p.key}" style="--pc:${color(p.look)}">${avatar(p.look, 40)}<b>${esc(p.name)}</b></button>`).join('')}</div>` : '<p class="df-ready">These teams play every game from here.</p>'}
    <div class="df-foot"><p>${next.length ? `<span class="muted">Then</span> ${next.map((t) => `<b style="color:${teamColor(t)}">${esc(nameOf(players, d.crews[t].captain))}</b>`).join('<span class="muted"> › </span>')}` : ''}</p>
      <button class="btn small" data-op="names">✏️ Captains and names</button>${d.log.length ? '<button class="btn small" data-op="restart">Start over</button><button class="btn small" data-op="undo">↩ Undo</button>' : '<button class="btn small" data-op="mix">🎲 Mix up the order</button>'}<button class="btn ${left.length ? 'small' : 'primary'}" data-op="close">${left.length ? 'Close' : 'On to the games'}</button></div>
  </div>`;
}

export interface DraftPhone {
  draft: Draft;
  players: Player[];
  /** Everyone playing on this phone. */
  mine: Player[];
  /** The host can pick for any captain. */
  vip: boolean;
  /** The name that's tapped but not confirmed. */
  chosen: string | null;
}

/** This phone may make the pick that's up. */
const canPick = ({ draft: d, players, mine, vip }: DraftPhone): boolean => pool(d, players).length > 0 && (vip || mine.some((p) => p.key === d.crews[upNow(d)].captain));

export function draftPhone(v: DraftPhone): string {
  const { draft: d, players, mine, vip, chosen } = v;
  const left = pool(d, players);
  const up = upNow(d);
  const captain = captainUp(d, players);
  const hostRow = vip
    ? `<div class="df-host">${d.log.length ? '<button class="btn small" data-op="undo">↩ Undo</button><button class="btn small" data-op="restart">Start over</button>' : '<button class="btn small" data-op="mix">🎲 Mix up the order</button>'}<button class="btn small" data-op="close">Close</button></div>`
    : '';
  if (canPick(v)) {
    const pick = left.find((p) => p.key === chosen);
    return `<div class="screen df-phone" style="--tc:${teamColor(up)}"><p class="kicker center-t">Pick ${d.log.length + 1} of ${d.log.length + left.length} · ${esc(d.crews[up].name)}</p>
      <h1>${vip ? `${esc(captain)}’s pick` : `Your pick, ${esc(captain)}!`}</h1>
      <div class="who-list">${left.map((p) => `<button data-choose="${p.key}" class="${p === pick ? 'on' : ''}" aria-pressed="${p === pick}" style="--pc:${color(p.look)}">${avatar(p.look, 32)}<b>${esc(p.name)}</b></button>`).join('')}</div>
      <button class="btn primary huge" data-pick ${pick ? '' : 'disabled'}>${pick ? `Pick ${esc(pick.name)}` : 'Tap a name'}</button>${hostRow}</div>`;
  }
  if (vip) return `<div class="screen center"><div class="result-face">🧢</div><h1 class="big">The teams are set!</h1><p class="muted">They’re used in every game from here. To move somebody, tap 👥 People.</p><button class="btn primary huge" data-op="close">On to the games</button><div class="df-host"><button class="btn small" data-op="undo">↩ Undo</button><button class="btn small" data-op="restart">Start over</button></div></div>`;
  const teams = [...new Set(mine.map((p) => crewOf(d, p.key)).filter((t) => t >= 0))];
  const wait = left.length ? `${esc(captain)} is picking.` : 'The teams are set!';
  if (teams.length !== 1) return `<div class="screen center"><div class="result-face">🧢</div><h1 class="big">${teams.length ? 'Look at the TV!' : left.length ? 'Who will pick you?' : 'Look at the TV!'}</h1><p class="muted">${wait}</p></div>`;
  const crew = d.crews[teams[0]];
  const mates = crew.keys.filter((k) => !mine.some((p) => p.key === k)).map((k) => esc(nameOf(players, k)));
  const captaining = mine.some((p) => p.key === crew.captain);
  return `<div class="screen center" style="--tc:${teamColor(teams[0])}"><p class="kicker">${captaining ? 'You’re the captain of' : 'You’re on'}</p><h1 class="big df-mine">${esc(crew.name)}</h1>${mates.length ? `<p>with ${mates.join(', ')}</p>` : ''}<p class="muted">${wait}</p></div>`;
}
