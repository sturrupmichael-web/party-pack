import type { GameViews, HostViewCtx, Pad, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar } from '../../ui/avatars';
import { listNames, lookAtTv } from '../../ui/common';
import { esc } from '../../ui/dom';
import type { Slide } from '../../ui/slides';
import { themed } from '../../core/theme';
import { hallsLogic, teamNames } from './logic';

const TEAM_COLORS = ['#ff6b6b', '#3ddc97', '#6cc8ff'];
const BET_LABELS = ['Nothing', 'A little', 'Half', 'Everything'];
const DAILY_LABELS = ['A little', 'Half', 'A lot', 'Everything'];
/** The game's name, with its bell (or whatever this theme rings in). */
const banner = (): string => `${themed({ normal: '💡', christmas: '🔔', newyear: '🥂' })} ${hallsLogic.title}`;
/** What the last clue is called. */
const finale = (): string => themed({ normal: 'Final Jeopardy', christmas: 'The Last Present', newyear: 'The Midnight Clue' });
const tc = (t: number) => `--tc:${TEAM_COLORS[t]}`;
const who = (P: Player[], k: string) => P.find((p) => p.key === k);
const nameOf = (P: Player[], k: string) => esc(who(P, k)?.name ?? 'Someone');
const face = (P: Player[], k: string, size: number) => avatar(who(P, k)?.look ?? 0, size);
/** A team's name, as is. Drafted teams have their own, and those are plural ("The Ants win"). */
const nameT = (pub: any, t: number): string => pub.crews?.[t] ?? teamNames()[t];
const verb = (pub: any, one: string, many: string): string => (pub.crews ? many : one);
/** The same, for HTML. */
const html = (pub: any, t: number): string => esc(nameT(pub, t));
const teamTag = (pub: any, t: number) => `<b style="color:${TEAM_COLORS[t]}">${html(pub, t)}</b>`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const headline = (pub: any) => (pub.at ? `${pub.columns[pub.at[0]].name} · ${pub.wager ? `Daily Double${pub.wager.bet === null ? '' : ` for ${pub.wager.bet}`}` : pub.values[pub.at[1]]}` : finale());

/** Set innerHTML only when it differs, so animations don't restart and taps aren't eaten. */
function put(el: Element | null, html: string): boolean {
  const box = el as (Element & { bh?: string }) | null;
  if (!box || box.bh === html) return false;
  box.bh = html;
  box.innerHTML = html;
  return true;
}

// ---- TV --------------------------------------------------------------------------
function teamCard(P: Player[], pub: any, t: number): string {
  return `<div class="bh-team" style="${tc(t)}"><h2>${html(pub, t)}</h2><ul>${(pub.teams[t] as string[]).map((k) => `<li>${face(P, k, 56)}<span>${nameOf(P, k)}</span></li>`).join('')}</ul></div>`;
}

/** Every team's score along the bottom, with whoever is up picked out. */
function teamBar(P: Player[], pub: any): string {
  const during = ['read', 'buzz', 'answer'].includes(pub.phase);
  return (pub.teams as string[][])
    .map((team, t) => {
      const on = pub.phase === 'pick' || pub.wager ? pub.control === t : pub.buzz?.team === t;
      const out = during && pub.tries.some((x: any) => x.team === t);
      const ready = pub.phase === 'bet' && pub.ready[t];
      return `<div class="bh-chip ${on ? 'on' : ''} ${out ? 'out' : ''}" style="${tc(t)}"><div><b>${html(pub, t)}${ready ? ' ✓' : ''}</b><span>${team.map((k) => face(P, k, 44)).join('')}</span></div><strong>${pub.scores[t]}</strong></div>`;
    })
    .join('');
}

function boardHtml(pub: any): string {
  return (pub.columns as any[]).map(
    (cat, c) =>
      `<div class="bh-col" style="--i:${c}"><div class="bh-cat"><i>${cat.icon}</i><span>${esc(cat.name)}</span></div>${(pub.values as number[]).map((v, r) => `<div class="bh-cell ${pub.used[c][r] ? 'used' : ''}">${pub.used[c][r] ? '' : v}</div>`).join('')}</div>`,
  ).join('');
}

function pickLine(P: Player[], pub: any): string {
  const k = pub.picker;
  const lead = pub.lastClue ? `<em>Last clue before ${pub.boardNo ? 'the final' : 'Double Jeopardy'}!</em> ` : pub.boardNo && freshBoard(pub) ? '<em>Everything’s worth double!</em> ' : '';
  return `${lead}<span>${teamTag(pub, pub.control)}, pick a clue.</span> <span class="bh-who">${face(P, k, 52)} ${nameOf(P, k)} has the board.</span>`;
}

function clueStatus(P: Player[], pub: any): string {
  if (pub.phase === 'daily') return `<h2 class="bh-buzzed" style="${tc(pub.control)}">${face(P, pub.picker, 84)} ${nameOf(P, pub.picker)}, how much?</h2><p>Talk it over with ${html(pub, pub.control)}.</p>`;
  if (pub.phase === 'read' && pub.wager) return `<h2 style="color:${TEAM_COLORS[pub.control]}">${html(pub, pub.control)} bet ${pub.wager.bet}</h2><p>Only they can answer. No buzzing.</p>`;
  if (pub.phase === 'read') return '<p>Listen up. Buzzers open when the host is done reading.</p>';
  if (pub.phase === 'answer') {
    const { team, key } = pub.buzz;
    if (pub.wager) return `<h2 class="bh-buzzed" style="${tc(team)}">${key ? `${face(P, key, 84)} ${nameOf(P, key)}` : html(pub, team)}, for ${pub.wager.bet}</h2><p>Say it out loud!</p>`;
    return `<h2 class="bh-buzzed" style="${tc(team)}">${key ? `${face(P, key, 84)} ${nameOf(P, key)} buzzed for ${html(pub, team)}` : `${html(pub, team)} buzzed`}</h2><p>Say it out loud!</p>`;
  }
  const miss = pub.tries[pub.tries.length - 1];
  return `<h2 class="bh-open">${miss ? 'Still up for grabs. Buzz!' : 'Buzz!'}</h2>${miss ? `<p>${teamTag(pub, miss.team)} missed${miss.change ? ` (${signed(miss.change)})` : ''}.</p>` : ''}`;
}

function finalStatus(pub: any): string {
  if (pub.phase === 'final') return '<h2>✏️ Write it on paper. Hold it up when the host says so.</h2>';
  return `<div class="bh-ups">${(pub.teams as string[][])
    .map((_, t) => `<div class="bh-up ${pub.ready[t] ? 'in' : ''}" style="${tc(t)}"><div><b>${html(pub, t)}</b><span>${pub.ready[t] ? 'Bet is in' : 'Deciding…'}</span></div></div>`)
    .join('')}</div>`;
}

function triesHtml(P: Player[], pub: any): string {
  return (
    (pub.tries as any[])
      .map((t) => `<div class="bh-try ${t.right ? 'ok' : ''}" style="${tc(t.team)}"><b>${html(pub, t.team)}</b><span>${t.right ? '✓' : '✗'} ${t.key ? nameOf(P, t.key) : ''}</span>${pub.bets ? `<small>bet ${pub.bets[t.team]}</small>` : ''}<strong>${signed(t.change)}</strong></div>`)
      .join('') || '<p class="muted">Nobody got that one.</p>'
  );
}

function standing(pub: any): number[] {
  return (pub.scores as number[]).map((_, t) => t).sort((a, b) => pub.scores[b] - pub.scores[a]);
}

const freshBoard = (pub: any): boolean => !pub.used.flat().includes(true);

/** How each screen arrives on the TV. */
function slide({ pub: p }: HostViewCtx): Slide {
  switch (p.phase) {
    case 'teams':
    case 'rules':
      return { id: p.phase, how: 'push' };
    case 'pick':
      return freshBoard(p) ? { id: `board:${p.boardNo}`, how: 'ribbon', label: p.boardNo ? 'Double Jeopardy!' : 'Pick a clue!' } : { id: `pick:${p.step}`, how: 'shrink' };
    case 'daily':
      return { id: `daily:${p.boardNo}:${p.at}`, how: 'ribbon', label: 'Daily Double!' };
    case 'read':
    case 'buzz':
    case 'answer':
      // Its square on the board, measured from the card's top left corner.
      return { id: `clue:${p.boardNo}:${p.at}`, how: p.wager ? 'flip' : 'grow', at: [((p.at[0] + 0.5) / p.columns.length) * 100, 14 + ((p.at[1] + 1.75) / (p.values.length + 1.25)) * 120] };
    case 'bet':
      return { id: 'bet', how: 'ribbon', label: finale() };
    case 'over':
      return { id: 'over', how: 'ribbon', label: 'Final scores' };
  }
  return { id: `${p.phase}:${p.boardNo}:${p.at}`, how: 'flip' };
}

/** The phase we last made a sound for. */
let heard = '';

function sounds(c: HostViewCtx): void {
  const p = c.pub;
  const now = `${p.step}:${p.ready.filter(Boolean).length}`;
  if (now === heard) return;
  const sameStep = heard.split(':')[0] === String(p.step);
  heard = now;
  if (p.phase === 'bet') return sameStep ? c.sfx.lock() : c.sfx.whoosh();
  if (sameStep) return;
  if (p.phase === 'daily') c.sfx.fanfare();
  else if (p.phase === 'pick' && p.boardNo && freshBoard(p)) c.sfx.fanfare();
  else if (p.phase === 'teams' || p.phase === 'rules' || p.phase === 'final') c.sfx.whoosh();
  else if (p.phase === 'read') c.sfx.reveal();
  else if (p.phase === 'buzz') (p.tries.length ? c.sfx.bad : c.sfx.tick).call(c.sfx);
  else if (p.phase === 'answer') c.sfx.join();
  else if (p.phase === 'reveal') (p.tries.some((t: any) => t.right) ? c.sfx.good : c.sfx.buzzer).call(c.sfx);
  else if (p.phase === 'finalReveal') c.sfx.reveal();
  else if (p.phase === 'over') c.sfx.fanfare();
}

const host: GameViews['host'] = {
  key: ({ pub: p }) => (['read', 'buzz', 'answer'].includes(p.phase) ? `clue:${p.boardNo}:${p.at}` : `${p.phase}:${p.phase === 'pick' ? p.step : p.at}`),
  slide,
  mount(el, c) {
    const p = c.pub;
    if (p.phase === 'teams') {
      el.innerHTML = `<div class="intro meet"><div class="kicker">${banner()}</div><h1 class="title-l">Meet the teams</h1><div class="bh-teams"></div></div>`;
    } else if (p.phase === 'rules') {
      el.innerHTML = `<div class="intro">
        <h1 class="title-l">${banner()}</h1>
        <ol class="rules">
          <li>The team in control picks a clue, and the host reads it out.</li>
          <li><b>Buzz</b> on your phone, then <b>say the answer out loud</b>.</li>
          <li>Right scores it. <b>Wrong costs half</b>, and the others can buzz.</li>
          <li>Then it’s <b>Double Jeopardy</b>: new topics, double the points.</li>
          <li>Find a <b>Daily Double</b> and you bet on it. Only your team answers.</li>
          <li>At the end, every team bets on one last clue.</li>
        </ol></div>`;
    } else if (p.phase === 'pick') {
      el.innerHTML = `<div class="bh-screen"><div class="bh-line"></div><div class="bh-board ${freshBoard(p) ? 'deal' : ''}"></div><div class="bh-bar"></div></div>`;
    } else if (p.phase === 'reveal' || p.phase === 'finalReveal') {
      el.innerHTML = `<div class="bh-screen"><div class="bh-clue told ${p.phase === 'finalReveal' ? 'last' : ''}"><div class="kicker">${esc(headline(p))}</div><p>${esc(p.clue)}</p><h1 class="pop">${esc(p.answer)}</h1></div>
        ${p.note ? `<div class="bh-note">💬 ${esc(p.note)}</div>` : ''}<div class="bh-status bh-tries"></div><div class="bh-bar"></div></div>`;
    } else if (p.phase === 'over') {
      const order = standing(p);
      const top = p.scores[order[0]];
      const won = order.filter((t) => p.scores[t] === top);
      el.innerHTML = `<div class="intro"><div class="intro-badge">${themed({ normal: '🏆', christmas: '🎁', newyear: '🎆' })}</div><h1 class="title-l">${won.length > 1 ? `It's a tie: ${won.map((t) => teamTag(p, t)).join(' and ')}!` : `${teamTag(p, won[0])} ${verb(p, 'wins', 'win')}${themed({ normal: ' Jeopardy', christmas: ' Christmas', newyear: ' the last quiz of the year' })}!`}</h1>
        <div class="bh-teams">${order.map((t) => `<div class="bh-final"><strong style="color:${TEAM_COLORS[t]}">${p.scores[t]}</strong>${teamCard(c.players, p, t)}</div>`).join('')}</div></div>`;
    } else if (p.phase === 'daily') {
      el.innerHTML = `<div class="bh-screen"><div class="bh-clue daily"><div class="kicker">${esc(p.columns[p.at[0]].name)}</div><h1>Daily Double</h1><p>Bet before you see the clue. Right wins it, wrong loses it.</p></div><div class="bh-status"></div><div class="bh-bar"></div></div>`;
    } else {
      const bet = p.phase === 'bet';
      el.innerHTML = `<div class="bh-screen"><div class="bh-clue ${bet || p.phase === 'final' ? 'last' : ''}"><div class="kicker">${esc(headline(p))}</div>
        <h1>${bet ? 'One last clue. How much will you bet?' : esc(p.clue)}</h1>${bet ? '<p>Decide together, then tap it on your phone. Right wins your bet, wrong loses it.</p>' : ''}</div><div class="bh-status"></div><div class="bh-bar"></div></div>`;
    }
    host.update!(el, c);
  },
  update(el, c) {
    const p = c.pub;
    const P = c.players;
    sounds(c);
    if (p.phase === 'over' || p.phase === 'rules') return;
    if (p.phase === 'teams') return void put(el.querySelector('.bh-teams'), (p.teams as string[][]).map((_, t) => teamCard(P, p, t)).join(''));
    put(el.querySelector('.bh-bar'), teamBar(P, p));
    if (p.phase === 'pick') {
      put(el.querySelector('.bh-line'), pickLine(P, p));
      put(el.querySelector('.bh-board'), boardHtml(p));
      return;
    }
    const status = p.phase === 'reveal' || p.phase === 'finalReveal' ? triesHtml(P, p) : p.phase === 'bet' || p.phase === 'final' ? finalStatus(p) : clueStatus(P, p);
    put(el.querySelector('.bh-status'), status);
  },
};

// ---- The host's phone --------------------------------------------------------------
const pad: GameViews['pad'] = ({ pub: p, priv: h, players: P }): Pad => {
  const secret = h.answer ? { text: h.answer, note: [h.also.length ? `Also fine: ${h.also.join(', ')}` : '', h.note ?? ''].filter(Boolean).join('. ') } : undefined;
  const teams = (p.teams as string[][]).map((_, t) => t);
  const undo = h.undo;
  const unmarked = p.phase === 'final' ? teams.filter((t) => h.marks[t] === null).map((t) => nameT(p, t)) : [];
  switch (p.phase) {
    case 'teams':
      return {
        title: 'Announce the teams',
        tip: p.crews ? 'The teams the captains drafted.' : p.fixed ? 'One phone per team.' : undefined,
        groups: p.fixed
          ? []
          : [{ cols: 1, buttons: [{ id: 'shuffle', label: '🔀 Shuffle teams' }, ...(p.teamLimit > 2 ? [{ id: `teams:${p.teams.length === 2 ? 3 : 2}`, label: `Make it ${p.teams.length === 2 ? 3 : 2} teams` }] : [])] }],
        next: 'Show the rules',
      };
    case 'rules':
      return { title: 'Go through the rules', tip: 'They say answers out loud. You see the right answer here, and nobody else does.', next: 'Start the game' };
    case 'pick':
      return {
        title: `${nameT(p, p.control)} ${verb(p, 'picks', 'pick')}`,
        tip: `${who(P, p.picker)?.name ?? 'Somebody'} can tap a clue on ${p.standIn ? `${who(P, p.standIn)?.name}'s` : 'their'} phone, or call it out and you tap it here.`,
        groups: [{ cols: p.columns.length, small: true, buttons: [...(p.columns as any[]).map((c) => ({ id: '', label: c.icon, sub: c.short, disabled: true })), ...(p.values as number[]).flatMap((v, r) => (p.columns as any[]).map((_, c) => ({ id: `pick:${c}:${r}`, label: p.used[c][r] ? '' : String(v), disabled: p.used[c][r] })))] }],
      };
    case 'daily':
      return {
        title: 'Daily Double!',
        tip: `${who(P, p.picker)?.name ?? nameT(p, p.control)} bets for ${nameT(p, p.control)}, on ${p.standIn ? `${who(P, p.standIn)?.name}'s` : 'their'} phone or out loud. You tap it here.`,
        groups: [{ title: `${nameT(p, p.control)} ${verb(p, 'has', 'have')} ${p.scores[p.control]}`, cols: 2, buttons: (h.daily as any[]).map((o, i) => ({ id: `daily:${o.share}`, label: String(o.points), sub: DAILY_LABELS[i] })) }],
      };
    case 'read':
      return { title: headline(p), say: p.clue, secret, next: p.wager ? `Done reading. ${nameT(p, p.control)} ${verb(p, 'answers', 'answer')}` : 'Open the buzzers' };
    case 'buzz':
      return {
        title: p.tries.length ? 'Wrong. The others can buzz' : 'Buzzers are open',
        say: p.clue,
        secret,
        groups: [{ title: 'No phone? Tap the first team to shout', cols: teams.length, small: !!p.crews, buttons: teams.map((t) => ({ id: `buzz:${t}`, label: nameT(p, t), color: TEAM_COLORS[t], disabled: p.tries.some((x: any) => x.team === t) })) }],
        next: 'Nobody? Show the answer',
        undo,
      };
    case 'answer':
      return {
        title: `${p.buzz.key ? `${who(P, p.buzz.key)?.name}, ` : ''}${nameT(p, p.buzz.team)}: what's the answer?`,
        say: p.clue,
        secret,
        tip: p.buzz.key ? undefined : 'Tap who’s answering, so the points go to them too.',
        groups: [
          { cols: 3, small: true, buttons: (p.teams[p.buzz.team] as string[]).map((k) => ({ id: `who:${k}`, label: who(P, k)?.name ?? 'Someone', tone: p.buzz.key === k ? ('on' as const) : undefined })) },
          { cols: 2, buttons: [{ id: 'right', label: '✓ Right', tone: 'good' }, { id: 'wrong', label: '✗ Wrong', tone: 'bad' }] },
          ...(p.wager ? [] : [{ cols: 1, small: true, buttons: [{ id: 'reopen', label: 'Buzzed by mistake? Reopen the buzzers' }] }]),
        ],
      };
    case 'reveal':
      return { title: 'The answer is on the TV', say: p.answer, tip: p.note ?? undefined, next: h.then === 'final' ? 'On to the last clue' : h.then === 'double' ? 'On to Double Jeopardy' : 'Next clue', undo };
    case 'bet':
      return {
        title: 'Every team bets',
        tip: 'They tap it on their phone, or whisper it to you.',
        groups: teams.map((t) => ({ title: `${nameT(p, t)}${p.ready[t] ? ' ✓' : ''}`, cols: 4, small: true, buttons: (h.bets[t] as any[]).map((o, i) => ({ id: `bet:${t}:${o.share}`, label: String(o.points), sub: BET_LABELS[i], tone: o.on ? ('on' as const) : undefined })) })),
        next: 'Show the last clue',
      };
    case 'final':
      return {
        title: 'Hold up your answers!',
        say: p.clue,
        secret,
        // A column for each team: right on top, wrong underneath.
        groups: [
          {
            cols: teams.length,
            small: !!p.crews,
            buttons: [
              ...teams.map((t) => ({ id: `mark:${t}:1`, label: `✓ ${nameT(p, t)}`, tone: h.marks[t] === true ? ('good' as const) : undefined, color: TEAM_COLORS[t] })),
              ...teams.map((t) => ({ id: `mark:${t}:0`, label: `✗ ${nameT(p, t)}`, tone: h.marks[t] === false ? ('bad' as const) : undefined, color: TEAM_COLORS[t] })),
            ],
          },
        ],
        next: unmarked.length ? (unmarked.length === teams.length ? 'Mark every team first' : `Mark ${listNames(unmarked)} first`) : 'Show the scores',
        nextOff: unmarked.length > 0,
      };
    case 'finalReveal':
      return { title: 'Read out how each team did', next: 'Announce the winner' };
    default:
      return { title: 'That’s the game!', next: 'Finish' };
  }
};

// ---- Players' phones -----------------------------------------------------------------
function buzz(): void {
  try {
    navigator.vibrate?.(30);
  } catch {
    /* ignore */
  }
}

const phone: GameViews['phone'] = {
  key({ pub: p, priv }) {
    return p.phase === 'teams' ? `teams:${JSON.stringify(p.teams)}` : `${p.step}:${priv?.bet}`;
  },
  mount(el, c: PhoneViewCtx) {
    const p = c.pub;
    const P = c.players;
    const me = c.priv;
    if (!me || me.team === null) return void (el.innerHTML = lookAtTv('Watch the teams battle', "You're in the audience. Shout wrong answers."));
    const t = me.team as number;
    el.parentElement?.style.setProperty('--me', TEAM_COLORS[t]);
    const send = (data: Record<string, unknown>) => c.send({ ...data, step: p.step });
    const mates = (p.teams[t] as string[]).filter((k) => k !== c.me.key);
    switch (p.phase) {
      case 'teams':
      case 'rules':
        return void (el.innerHTML = `<div class="screen center"><p class="kicker">You're on${p.crews ? '' : ' team'}</p><h1 class="big bh-mine">${html(p, t)}</h1>
          <div class="bh-faces">${mates.map((k) => face(P, k, mates.length > 3 ? 52 : 80)).join('')}</div><p>with ${listNames(mates.map((k) => nameOf(P, k)))}</p></div>`);
      case 'pick': {
        if (p.picker !== c.me.key) return void (el.innerHTML = lookAtTv(p.control === t ? `Help ${who(P, p.picker)?.name ?? 'your team'} pick` : `${nameT(p, p.control)} ${verb(p, 'is', 'are')} picking`, 'Thumbs ready.'));
        el.innerHTML = `<div class="screen bh-pick"><p class="kicker">Pick a clue for ${html(p, t)}</p><div class="bh-pgrid">${(p.columns as any[]).map(
          (cat, i) => `<div><b>${cat.icon}<small>${esc(cat.short)}</small></b>${(p.values as number[]).map((v, r) => `<button data-c="${i}" data-r="${r}" aria-label="${esc(cat.name)} ${v}" ${p.used[i][r] ? 'disabled' : ''}>${p.used[i][r] ? '' : v}</button>`).join('')}</div>`,
        ).join('')}</div></div>`;
        el.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => b.addEventListener('click', () => send({ t: 'pick', c: Number(b.dataset.c), r: Number(b.dataset.r) })));
        return;
      }
      case 'daily': {
        if (p.picker !== c.me.key) return void (el.innerHTML = lookAtTv('Daily Double!', p.control === t ? `Help ${who(P, p.picker)?.name ?? 'your team'} decide how much to bet.` : `Only ${nameT(p, p.control)} can answer this one.`));
        el.innerHTML = `<div class="screen bh-bet"><p class="kicker">Daily Double for ${html(p, t)}!</p><p class="center-t">You have <b>${p.scores[t]}</b>. Ask your team, then tap your bet.</p>${(me.daily as any[]).map((o, i) => `<button class="btn big" data-n="${o.share}">${DAILY_LABELS[i]} <b>${o.points}</b></button>`).join('')}</div>`;
        el.querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) => b.addEventListener('click', () => send({ t: 'daily', n: Number(b.dataset.n) })));
        return;
      }
      case 'read':
      case 'buzz': {
        if (p.wager) return void (el.innerHTML = `<div class="screen center"><p class="bh-ask">${esc(p.clue)}</p><h1 class="big">${p.control === t ? `${p.wager.bet} on the line!` : 'Daily Double'}</h1><p>${p.control === t ? 'Whisper with your team.' : `Only ${html(p, p.control)} can answer.`}</p></div>`);
        if (p.tries.some((x: any) => x.team === t)) return void (el.innerHTML = lookAtTv("You've had your go", 'Now hope the others miss too.'));
        const open = p.phase === 'buzz';
        el.innerHTML = `<div class="screen bh-buzz"><p class="bh-ask">${esc(p.clue)}</p><button class="bh-buzzer" ${open ? '' : 'disabled'}>${open ? 'BUZZ' : 'Wait…'}</button></div>`;
        // Stays live after a tap: if the message got lost, tapping again just works.
        el.querySelector('.bh-buzzer')!.addEventListener('pointerdown', () => {
          buzz();
          send({ t: 'buzz' });
        });
        return;
      }
      case 'answer': {
        if (p.buzz.key === c.me.key) return void (el.innerHTML = `<div class="screen center"><p class="bh-ask">${esc(p.clue)}</p><h1 class="big">${p.wager ? 'It’s yours!' : 'You buzzed!'}</h1><p>Say your answer out loud.</p></div>`);
        return void (el.innerHTML = p.buzz.team === t ? lookAtTv(p.buzz.key ? `Help ${who(P, p.buzz.key)?.name}!` : 'Your team is up!', 'Say it out loud.') : lookAtTv(p.wager ? 'Daily Double' : `${nameT(p, p.buzz.team)} got there first`, p.wager ? `Only ${nameT(p, p.buzz.team)} can answer.` : 'If they miss, you can buzz.'));
      }
      case 'bet':
        el.innerHTML = `<div class="screen bh-bet"><p class="kicker">Bet for ${html(p, t)}</p><p class="center-t">You have <b>${p.scores[t]}</b>. ${me.bet === null ? 'Ask your team, then tap.' : 'Bet is in. You can still change it.'}</p>${(me.options as any[])
          .map((o, i) => `<button class="btn big ${o.points === me.bet ? 'primary' : ''}" data-n="${o.share}">${BET_LABELS[i]} <b>${o.points}</b></button>`)
          .join('')}</div>`;
        el.querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) => b.addEventListener('click', () => send({ t: 'bet', n: Number(b.dataset.n) })));
        return;
      case 'final':
        return void (el.innerHTML = `<div class="screen center"><p class="bh-ask">${esc(p.clue)}</p><h1 class="big">✏️ Write it on paper</h1><p class="muted">You bet ${me.bet}. Whisper, the other teams are listening.</p></div>`);
      case 'reveal':
      case 'finalReveal': {
        const mine = (p.tries as any[]).find((x) => x.team === t);
        return void (el.innerHTML = `<div class="screen center bh-told"><p class="kicker">The answer</p><h1 class="big">${esc(p.answer)}</h1>${mine ? `<p class="bh-got ${mine.right ? 't-good' : 't-bad'}">${signed(mine.change)} for ${html(p, t)}</p>` : ''}</div>`);
      }
      case 'over':
      case 'done': {
        const best = Math.max(...p.scores);
        const won = p.scores[t] === best;
        const tied = won && p.scores.filter((x: number) => x === best).length > 1;
        return void (el.innerHTML = `<div class="screen center ${won ? 'good-bg' : ''}"><div class="result-face">${won ? '🏆' : themed({ normal: '👏', christmas: '🎄', newyear: '🎉' })}</div><h1 class="big">${tied ? "It's a tie!" : won ? 'You win!' : 'Good game'}</h1><p>${html(p, t)} finished with ${p.scores[t]}.</p></div>`);
      }
    }
    el.innerHTML = lookAtTv();
  },
};

const share: GameViews['share'] = ({ pub: p, priv, mine, players: P, send }) => {
  const seated = mine.filter((k) => priv(k)?.team != null);
  const teams = [...new Set(seated.map((k) => priv(k).team as number))].sort();
  const oneTeam = teams.length === 1;
  if ((p.phase === 'read' || p.phase === 'buzz') && !p.wager) {
    const left = seated.filter((k) => !p.tries.some((x: any) => x.team === priv(k).team));
    if (left.length) {
      const open = p.phase === 'buzz';
      return {
        do: 'own',
        html: `<div class="screen share-buzz"><p class="bh-ask">${esc(p.clue)}</p><p class="kicker center-t">${!open ? 'Wait for it…' : oneTeam ? 'Know it? Tap your name!' : 'Tap whoever shouts first!'}</p>
          <div class="share-buzzers" style="--cols:${left.length > 3 ? 2 : 1}${left.length > 8 ? ';font-size:.7em' : ''}">${teams.map((t) => left.filter((k) => priv(k).team === t).map((k) => `<button data-k="${k}" style="${tc(t)}" ${open ? '' : 'disabled'}>${nameOf(P, k)}${oneTeam ? '' : `<small>${html(p, t)}</small>`}</button>`).join('')).join('')}</div></div>`,
        // Stays live after a tap: if the message got lost, tapping again just works.
        wire: (el) =>
          el.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) =>
            b.addEventListener('pointerdown', () => {
              buzz();
              send({ t: 'buzz', step: p.step }, [b.dataset.k!]);
            }),
          ),
      };
    }
  }
  if ((p.phase === 'pick' || p.phase === 'daily') && seated.includes(p.picker)) return { do: 'each', keys: [p.picker] };
  if (p.phase === 'answer' && seated.includes(p.buzz.key)) return { do: 'as', key: p.buzz.key };
  if (oneTeam) return { do: 'as', key: seated[0] };
  // Bets are secret from the other teams, so with several on one phone they need a cover.
  const toBet = p.phase === 'bet' ? teams.filter((t) => !p.ready[t]).map((t) => seated.find((k) => priv(k).team === t)!) : [];
  if (toBet.length) return { do: 'pass', keys: toBet };
  return p.phase === 'teams' ? { do: 'tv', title: 'Find your team', sub: 'The teams are on the TV.' } : { do: 'tv' };
};

/** Picking a clue, or betting on a Daily Double, when it's a teammate's turn. Nothing secret about it. */
const lend: GameViews['lend'] = ({ pub: p, mine }) => ((p.phase === 'pick' || p.phase === 'daily') && mine.includes(p.standIn) && !mine.includes(p.picker) ? { to: p.picker, from: p.standIn, secret: false } : null);

export const hallsViews: GameViews = { host, pad, phone, share, lend };
