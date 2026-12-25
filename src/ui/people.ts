/**
 * The family list, as the host sees it on their phone and on the laptop: who's
 * on which team, who's sitting out, and buttons to move them. Tapping a name
 * opens its buttons underneath.
 */
import type { PeopleAction } from '../core/protocol';
import type { Player } from '../core/room';
import { avatar, color } from './avatars';
import { esc } from './dom';

export interface PeopleView {
  players: Player[];
  teams?: Array<{ name: string; keys: string[] }> | null;
  /** The name that's open. */
  open: string | null;
  /** Extra buttons for the open name (the laptop's score fixes). */
  extra?(p: Player): string;
}

export function peopleHtml({ players, teams, open, extra }: PeopleView): string {
  const listed = players.filter((p) => p.listed);
  const team = (k: string) => teams?.findIndex((t) => t.keys.includes(k)) ?? -1;
  const row = (p: Player) => {
    const on = open === p.key;
    const mine = team(p.key);
    // Between games, somebody sitting out still has a drafted team.
    const inGame = teams ? mine >= 0 && p.role !== 'out' : p.role === 'player';
    const phone = p.phone ? `📱 ${esc(players.find((q) => q.key === p.phone)?.name ?? '')}` : p.held ? `📱${p.connected ? '' : ' asleep'}` : '';
    const btn = (op: string, label: string, more = '') => `<button class="btn small" data-op="${op}" data-key="${p.key}" ${more}>${label}</button>`;
    return `<div class="pp ${on ? 'open' : ''}" style="--pc:${color(p.look)}"><button class="pp-name" data-open="${p.key}" aria-expanded="${on}">${avatar(p.look, 34)}<b>${esc(p.name)}</b><small>${mine >= 0 && !inGame ? 'Sitting out ' : ''}${phone}</small></button>${
      on
        ? `<div class="pp-do">${p.vip ? '<small>Hosting</small>' : inGame ? btn('out', 'Step out') : btn('in', 'Put back in')}${
            inGame && teams && teams.length > 1 ? teams.map((t, i) => (i === mine ? '' : btn('team', `Move to ${esc(t.name)}`, `data-team="${i}"`))).join('') : ''
          }${p.held || p.phone ? btn('free', 'Take off phone') : ''}${extra?.(p) ?? ''}${p.vip ? '' : btn('remove', 'Remove from list', 'data-sure="Remove for good?"')}</div>`
        : ''
    }</div>`;
  };
  const group = (title: string, list: Player[]) => (list.length ? `<section class="pp-group"><h3>${esc(title)} <span class="muted">${list.length}</span></h3>${list.map(row).join('')}</section>` : '');
  const inTeams = teams ? teams.flatMap((t) => t.keys) : [];
  const groups = teams
    ? [...teams.map((t) => group(t.name, t.keys.map((k) => listed.find((p) => p.key === k)).filter((p): p is Player => !!p))), group('No team', listed.filter((p) => !inTeams.includes(p.key)))]
    : [group('Playing', listed.filter((p) => p.role === 'player')), group('Sitting out', listed.filter((p) => p.role !== 'player'))];
  return `<div class="pp-groups">${groups.join('')}</div>`;
}

/** Wire what peopleHtml drew. */
export function wirePeople(root: HTMLElement, act: (a: PeopleAction) => void, onOpen: (key: string) => void): void {
  root.querySelectorAll<HTMLElement>('[data-open]').forEach((b) => b.addEventListener('click', () => onOpen(b.dataset.open!)));
  root.querySelectorAll<HTMLElement>('[data-op]').forEach((b) =>
    b.addEventListener('click', () => {
      if (b.dataset.sure) {
        b.textContent = b.dataset.sure;
        delete b.dataset.sure;
        return;
      }
      const { op, key, team } = b.dataset;
      act({ act: 'people', op: op as PeopleAction['op'], key, ...(team === undefined ? {} : { team: Number(team) }) });
    }),
  );
}
