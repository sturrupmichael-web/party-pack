import type { GameViews, HostViewCtx, Pad, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar } from '../../ui/avatars';
import { listNames, lookAtTv } from '../../ui/common';
import { esc } from '../../ui/dom';
import type { Slide } from '../../ui/slides';
import { CATEGORIES, TEAM_NAMES, VALUES } from './logic';

const TEAM_COLORS = ['#ff6b6b', '#3ddc97', '#6cc8ff'];
const BET_LABELS = ['Nothing', 'A little', 'Half', 'Everything'];
const tc = (t: number) => `--tc:${TEAM_COLORS[t]}`;
const who = (P: Player[], k: string) => P.find((p) => p.key === k);
const nameOf = (P: Player[], k: string) => esc(who(P, k)?.name ?? 'Someone');
const face = (P: Player[], k: string, size: number) => avatar(who(P, k)?.look ?? 0, size);
/** A team's name, as is. Drafted teams have their own, and those are plural ("The Ants win"). */
const nameT = (pub: any, t: number): string => pub.crews?.[t] ?? TEAM_NAMES[t];
const verb = (pub: any, one: string, many: string): string => (pub.crews ? many : one);
/** The same, for HTML. */
const html = (pub: any, t: number): string => esc(nameT(pub, t));
const teamTag = (pub: any, t: number) => `<b style="color:${TEAM_COLORS[t]}">${html(pub, t)}</b>`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const headline = (pub: any) => (pub.at ? `${CATEGORIES[pub.at[0]].name} · ${VALUES[pub.at[1]]}` : 'The Last Present');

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
      const on = pub.phase === 'pick' ? pub.control === t : pub.buzz?.team === t;
      const out = during && pub.tries.some((x: any) => x.team === t);
      const ready = pub.phase === 'bet' && pub.ready[t];
      return `<div class="bh-chip ${on ? 'on' : ''} ${out ? 'out' : ''}" style="${tc(t)}"><div><b>${html(pub, t)}${ready ? ' ✓' : ''}</b><span>${team.map((k) => face(P, k, 44)).join('')}</span></div><strong>${pub.scores[t]}</strong></div>`;
    })
    .join('');
}

function boardHtml(pub: any): string {
  return CATEGORIES.map(
    (cat, c) =>
      `<div class="bh-col" style="--i:${c}"><div class="bh-cat"><i>${cat.icon}</i><span>${esc(cat.name)}</span></div>${VALUES.map((v, r) => `<div class="bh-cell ${pub.used[c][r] ? 'used' : ''}">${pub.used[c][r] ? '' : v}</div>`).join('')}</div>`,
  ).join('');
}

function pickLine(P: Player[], pub: any): string {
  const k = pub.picker;
  const lead = pub.lastClue ? '<em>Last clue before the final!</em> ' : pub.boardNo && freshBoard(pub) ? '<em>Fresh board!</em> ' : '';
  return `${lead}<span>${teamTag(pub, pub.control)}, pick a clue.</span> <span class="bh-who">${face(P, k, 52)} ${nameOf(P, k)} has the board.</span>`;
}

function clueStatus(P: Player[], pub: any): string {
  if (pub.phase === 'read') return '<p>Listen up. Buzzers open when the host is done reading.</p>';
  if (pub.phase === 'answer') {
    const { team, key } = pub.buzz;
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
      return freshBoard(p) ? { id: `board:${p.boardNo}`, how: 'ribbon', label: p.boardNo ? 'Fresh board!' : 'Pick a clue!' } : { id: `pick:${p.step}`, how: 'shrink' };
    case 'read':
    case 'buzz':
    case 'answer':
      // Its square on the board, measured from the card's top left corner.
      return { id: `clue:${p.boardNo}:${p.at}`, how: 'grow', at: [((p.at[0] + 0.5) / CATEGORIES.length) * 100, 14 + ((p.at[1] + 1.75) / (VALUES.length + 1.25)) * 120] };
    case 'bet':
      return { id: 'bet', how: 'ribbon', label: 'The Last Present' };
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
  if (p.phase === 'teams' || p.phase === 'rules' || p.phase === 'final') c.sfx.whoosh();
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
      el.innerHTML = `<div class="intro meet"><div class="kicker">🔔 Christmas Jeopardy</div><h1 class="title-l">Meet the teams</h1><div class="bh-teams"></div></div>`;
    } else if (p.phase === 'rules') {
      el.innerHTML = `<div class="intro">
        <h1 class="title-l">🔔 Christmas Jeopardy</h1>
        <ol class="rules">
          <li>The team in control picks a clue, and the host reads it out.</li>
          <li><b>Buzz</b> on your phone, then <b>say the answer out loud</b>.</li>
          <li>Right scores it. <b>Wrong costs half</b>, and the others can buzz.</li>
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
      el.innerHTML = `<div class="intro"><div class="intro-badge">🎁</div><h1 class="title-l">${won.length > 1 ? `It's a tie: ${won.map((t) => teamTag(p, t)).join(' and ')}!` : `${teamTag(p, won[0])} ${verb(p, 'wins', 'win')} Christmas!`}</h1>
        <div class="bh-teams">${order.map((t) => `<div class="bh-final"><strong style="color:${TEAM_COLORS[t]}">${p.scores[t]}</strong>${teamCard(c.players, p, t)}</div>`).join('')}</div></div>`;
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
        tip: `${who(P, p.picker)?.name ?? 'Somebody'} can tap a clue on their phone, or call it out and you tap it here.`,
        groups: [{ cols: CATEGORIES.length, small: true, buttons: [...CATEGORIES.map((c) => ({ id: '', label: c.icon, sub: c.short, disabled: true })), ...VALUES.flatMap((v, r) => CATEGORIES.map((_, c) => ({ id: `pick:${c}:${r}`, label: p.used[c][r] ? '' : String(v), disabled: p.used[c][r] })))] }],
      };
    case 'read':
      return { title: headline(p), say: p.clue, secret, next: 'Open the buzzers' };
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
          { cols: 1, small: true, buttons: [{ id: 'reopen', label: 'Buzzed by mistake? Reopen the buzzers' }] },
        ],
      };
    case 'reveal':
      return { title: 'The answer is on the TV', say: p.answer, tip: p.note ?? undefined, next: h.ending ? 'On to the last clue' : 'Next clue', undo };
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
        el.innerHTML = `<div class="screen bh-pick"><p class="kicker">Pick a clue for ${html(p, t)}</p><div class="bh-pgrid">${CATEGORIES.map(
          (cat, i) => `<div><b>${cat.icon}<small>${esc(cat.short)}</small></b>${VALUES.map((v, r) => `<button data-c="${i}" data-r="${r}" aria-label="${esc(cat.name)} ${v}" ${p.used[i][r] ? 'disabled' : ''}>${p.used[i][r] ? '' : v}</button>`).join('')}</div>`,
        ).join('')}</div></div>`;
        el.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => b.addEventListener('click', () => send({ t: 'pick', c: Number(b.dataset.c), r: Number(b.dataset.r) })));
        return;
      }
      case 'read':
      case 'buzz': {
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
        if (p.buzz.key === c.me.key) return void (el.innerHTML = `<div class="screen center"><p class="bh-ask">${esc(p.clue)}</p><h1 class="big">You buzzed!</h1><p>Say your answer out loud.</p></div>`);
        return void (el.innerHTML = p.buzz.team === t ? lookAtTv(p.buzz.key ? `Help ${who(P, p.buzz.key)?.name}!` : 'Your team is up!', 'Say it out loud.') : lookAtTv(`${nameT(p, p.buzz.team)} got there first`, 'If they miss, you can buzz.'));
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
        return void (el.innerHTML = `<div class="screen center ${won ? 'good-bg' : ''}"><div class="result-face">${won ? '🏆' : '🎄'}</div><h1 class="big">${tied ? "It's a tie!" : won ? 'You win!' : 'Good game'}</h1><p>${html(p, t)} finished with ${p.scores[t]}.</p></div>`);
      }
    }
    el.innerHTML = lookAtTv();
  },
};

const share: GameViews['share'] = ({ pub: p, priv, mine, players: P, send }) => {
  const seated = mine.filter((k) => priv(k)?.team != null);
  const teams = [...new Set(seated.map((k) => priv(k).team as number))].sort();
  const oneTeam = teams.length === 1;
  if (p.phase === 'read' || p.phase === 'buzz') {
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
  if (p.phase === 'pick' && seated.includes(p.picker)) return { do: 'each', keys: [p.picker] };
  if (p.phase === 'answer' && seated.includes(p.buzz.key)) return { do: 'as', key: p.buzz.key };
  if (oneTeam) return { do: 'as', key: seated[0] };
  // Bets are secret from the other teams, so with several on one phone they need a cover.
  const toBet = p.phase === 'bet' ? teams.filter((t) => !p.ready[t]).map((t) => seated.find((k) => priv(k).team === t)!) : [];
  if (toBet.length) return { do: 'pass', keys: toBet };
  return p.phase === 'teams' ? { do: 'tv', title: 'Find your team', sub: 'The teams are on the TV.' } : { do: 'tv' };
};

export const hallsViews: GameViews = { host, pad, phone, share };
