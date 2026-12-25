import type { GameViews, HostViewCtx, Pad } from '../../core/game';
import type { Player } from '../../core/room';
import { CREW_NAMES } from '../../core/share';
import { avatar } from '../../ui/avatars';
import { listNames, lookAtTv } from '../../ui/common';
import { esc } from '../../ui/dom';
import { meet } from '../../ui/meet';
import { DUO_POINTS, OPEN_POINTS, WIN_BONUS, tierFor } from './logic';

const TEAM_COLORS = ['#ff6b6b', '#5fd98f', '#ffd166', '#8fd3ff'];
const tc = (t: number) => TEAM_COLORS[t % TEAM_COLORS.length];
const who = (P: Player[], k: string) => P.find((p) => p.key === k);
const nameOf = (P: Player[], k: string) => who(P, k)?.name ?? 'Someone';
const face = (P: Player[], k: string, size: number) => avatar(who(P, k)?.look ?? 0, size, nameOf(P, k));
const pair = (P: Player[], keys: string[]) => keys.map((k) => nameOf(P, k)).join(' & ');
/** A team's name: the pair themselves, or a big team's own. */
const teamName = (P: Player[], p: any, t: number): string => (p.crews ? CREW_NAMES[t] : pair(P, p.teams[t].members));

// ---- TV ------------------------------------------------------------------------
function scores(c: HostViewCtx): string {
  const p = c.pub;
  return `<div class="sb-strip">${(p.teams as any[]).map((t, i) => `<div class="${i === p.turn ? 'on' : ''}" style="--tc:${tc(i)}"><span>${esc(teamName(c.players, p, i))}</span><b>${t.score}</b></div>`).join('')}</div>`;
}

function turnView(c: HostViewCtx): string {
  const p = c.pub;
  const P = c.players;
  const say = p.duo ? 'Point!' : 'Say it!';
  const middle =
    p.phase === 'think'
      ? `<p class="sb-line">${p.duo ? 'Yourself or your partner? Decide, then wait for the count.' : 'Think of one answer. Say nothing until the count.'}</p>`
      : p.phase === 'say'
        ? `<div class="sb-count" aria-label="3, 2, 1, ${say}"><b>3</b><b>2</b><b>1</b><b class="go">${say}</b></div>`
        : `<div class="stamp ${p.match ? 'good' : 'bad'}">${p.match ? '🧠 Same brain!' : 'Two brains'}</div><p class="sb-line">${p.match ? `+${p.worth} for ${esc(teamName(P, p, p.turn))}` : 'Close enough? Talk the host into it.'}</p>`;
  return `<div class="sb-turn">
    <div class="kicker">${p.last ? '<b class="sb-last">Last round, double points</b>' : `Round ${p.round + 1}`} · ${p.worth} for a match</div>
    <h1 class="sb-prompt mid">${esc(p.prompt)}</h1>
    <div class="sb-up" style="--tc:${tc(p.turn)}">${(p.up as string[]).map((k) => `<div>${face(P, k, 150)}<b>${esc(nameOf(P, k))}</b></div>`).join('<i>🧠</i>')}</div>
    <div class="sb-mid">${middle}</div>
    ${scores(c)}
  </div>`;
}

const host: GameViews['host'] = {
  key: (c) => `${c.pub.step}:${c.pub.phase === 'teams' ? JSON.stringify(c.pub.teams) : ''}`,
  mount(el, c) {
    const p = c.pub;
    const P = c.players;
    if (p.phase === 'teams') {
      c.sfx.whoosh();
      el.innerHTML = meet('🧠 Same Brain', P, (p.teams as any[]).map((t, i) => ({ name: p.crews ? CREW_NAMES[i] : `Team ${i + 1}`, color: tc(i), keys: t.members })));
    } else if (p.phase === 'rules') {
      c.sfx.whoosh();
      el.innerHTML = `<div class="intro"><h1 class="title-l">🧠 Same Brain</h1><ol class="rules">
        <li>Two of your team go up. The host reads out a question.</li>
        <li>Each think of an answer. <b>No talking!</b></li>
        <li>On <b>3, 2, 1</b>, both say it out loud together.</li>
        <li>Same answer: <b>${OPEN_POINTS}</b>. For “which of you…”, point: <b>${DUO_POINTS}</b>.</li>
        <li>Is “soda” the same as “pop”? The host decides.</li></ol></div>`;
    } else if (p.phase === 'over' || p.phase === 'done') {
      c.sfx.fanfare();
      const order = (p.teams as any[]).map((t, i) => ({ t, i })).sort((a, b) => b.t.score - a.t.score);
      const won = order.filter(({ t }) => t.won);
      el.innerHTML = `<div class="intro">
        <div class="kicker">After ${p.round + 1} rounds</div>
        <h1 class="title-l">${won.length === 1 ? `${esc(teamName(P, p, won[0].i))} win!` : won.length ? "It's a tie!" : 'No matches at all. Wow.'}</h1>
        <div class="sb-final">${order
          .map(({ t, i }, n) => {
            const pct = Math.round((100 * t.hits) / (p.round + 1));
            const tier = tierFor(pct);
            return `<div class="sb-sum ${t.won ? 'won' : ''}" style="--tc:${tc(i)};animation-delay:${n * 0.25}s">
              <div class="sb-faces">${(t.members as string[]).map((k) => face(P, k, p.crews ? 56 : 84)).join('')}</div>
              <h2>${esc(teamName(P, p, i))}</h2>
              <div class="sb-pct">${pct}<small>% same brain</small></div>
              <b>${tier.emoji} ${esc(tier.title)}</b>
              <p>${t.hits} of ${p.round + 1} matched · ${t.score}${t.won ? ` + ${WIN_BONUS} for the win` : ' points'}</p>
            </div>`;
          })
          .join('')}</div>
      </div>`;
    } else {
      el.innerHTML = turnView(c);
      if (p.phase === 'think') c.sfx.whoosh();
      else if (p.phase === 'result') p.match ? c.sfx.good() : c.sfx.bad();
      else [0, 1, 2, 3].forEach((i) => setTimeout(() => el.querySelector('.sb-count') && (i < 3 ? c.sfx.lock() : c.sfx.reveal()), i * 900));
    }
  },
};

// ---- The host's phone ------------------------------------------------------------
const pad: GameViews['pad'] = ({ pub: p, priv: h, players: P }): Pad => {
  const up = pair(P, p.up);
  switch (p.phase) {
    case 'teams':
      return { title: 'Announce the teams', groups: [{ cols: 1, buttons: [{ id: 'shuffle', label: '🔀 Shuffle teams' }] }], next: 'Show the rules' };
    case 'rules':
      return { title: 'Go through the rules', tip: 'They answer out loud, both at once. You decide if it’s the same answer.', next: 'Start the game' };
    case 'think':
      return { title: `${up}${p.crews ? ` (${CREW_NAMES[p.turn]})` : ''}`, say: p.prompt, tip: `Read it out and give them a few seconds. ${p.duo ? 'They point at each other or themselves.' : 'They say it together.'}`, next: 'Count them in: 3, 2, 1' };
    case 'say':
      return {
        title: p.duo ? 'Did they point at the same person?' : 'Did they say the same thing?',
        say: p.prompt,
        groups: [{ cols: 1, buttons: [{ id: 'right', label: '🧠 Same brain', sub: `${p.worth} points`, tone: 'good' }, { id: 'wrong', label: '✗ Two brains', tone: 'bad' }] }],
      };
    case 'result':
      return { title: p.match ? `+${p.worth} for ${teamName(P, p, p.turn)}` : 'No match', tip: p.match ? undefined : 'They can argue. If they win you over, undo and give it to them.', next: p.turn + 1 < p.teams.length ? `Next: ${teamName(P, p, p.turn + 1)}` : p.last ? 'Announce the winner' : 'Next round', undo: h.undo };
    default:
      return { title: 'That’s the game!', next: 'Finish' };
  }
};

// ---- Players' phones ---------------------------------------------------------------
const phone: GameViews['phone'] = {
  key: (c) => `${c.pub.step}:${c.priv?.team}`,
  mount(el, c) {
    const p = c.pub;
    const P = c.players;
    if (!c.priv) return void (el.innerHTML = lookAtTv('Watch them read minds', "You're in the audience for this one."));
    const t = p.teams[c.priv.team];
    if (p.phase === 'teams' || p.phase === 'rules') {
      const mates = (t.members as string[]).filter((k) => k !== c.me.key).map((k) => nameOf(P, k));
      return void (el.innerHTML = lookAtTv(p.crews ? `You're with the ${CREW_NAMES[c.priv.team]}` : 'Find your other half', `With ${listNames(mates)}`));
    }
    if (p.phase === 'over' || p.phase === 'done') {
      const tier = tierFor(Math.round((100 * t.hits) / (p.round + 1)));
      return void (el.innerHTML = `<div class="screen center ${t.won ? 'good-bg' : ''}"><div class="result-face">${t.won ? '🏆' : tier.emoji}</div><h1 class="big">${t.won ? 'You win!' : esc(tier.title)}</h1><p>You matched ${t.hits} of ${p.round + 1}.</p></div>`);
    }
    if (!p.up.includes(c.me.key) || p.phase === 'result') return void (el.innerHTML = lookAtTv(`${pair(P, p.up)} are up`, 'No helping!'));
    const mate = (p.up as string[]).find((k) => k !== c.me.key)!;
    el.innerHTML = `<div class="screen center"><p class="kicker">You're up with ${esc(nameOf(P, mate))}</p><p class="sb-ask">${esc(p.prompt)}</p><h1 class="big">${p.phase === 'say' ? (p.duo ? 'Point!' : 'Say it!') : 'Not a word yet'}</h1><p class="muted">${p.duo ? 'Point' : 'Say your answer'} on the count.</p></div>`;
  },
};

const share: GameViews['share'] = ({ pub: p, priv, mine }) => {
  const up = mine.find((k) => p.up.includes(k));
  if (up && mine.filter((k) => p.up.includes(k)).length === 1) return { do: 'as', key: up };
  return { do: 'tv', title: p.phase === 'teams' ? 'Find your team' : undefined, sub: p.phase === 'teams' ? 'The teams are on the TV.' : priv(mine[0]) ? 'Everything is said out loud.' : '' };
};

export const brainViews: GameViews = { host, pad, phone, share };
