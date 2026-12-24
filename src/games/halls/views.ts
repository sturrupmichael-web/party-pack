import type { GameViews, HostViewCtx, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar } from '../../ui/avatars';
import { listNames, lookAtTv } from '../../ui/common';
import { sentScreen, textForm } from '../../ui/components';
import { esc } from '../../ui/dom';
import { ANSWER_MAX, CATEGORIES, TEAM_NAMES, VALUES } from './logic';

const TEAM_COLORS = ['#ff6b6b', '#3ddc97', '#6cc8ff'];
const tc = (t: number) => `--tc:${TEAM_COLORS[t]}`;
const who = (P: Player[], k: string) => P.find((p) => p.key === k);
const nameOf = (P: Player[], k: string) => esc(who(P, k)?.name ?? 'Someone');
const face = (P: Player[], k: string, size: number) => avatar(who(P, k)?.look ?? 0, size);
const teamTag = (t: number) => `<b style="color:${TEAM_COLORS[t]}">${TEAM_NAMES[t]}</b>`;
const teamOf = (pub: any, k: string) => (pub.teams as string[][]).findIndex((t) => t.includes(k));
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
  return `<div class="bh-team" style="${tc(t)}"><h2>${TEAM_NAMES[t]}</h2><ul>${(pub.teams[t] as string[]).map((k) => `<li>${face(P, k, 56)}<span>${nameOf(P, k)}</span></li>`).join('')}</ul></div>`;
}

/** Every team's score along the bottom, with whoever is up picked out. */
function teamBar(P: Player[], pub: any): string {
  const during = ['read', 'buzz', 'answer', 'miss'].includes(pub.phase);
  return (pub.teams as string[][])
    .map((team, t) => {
      const on = team.some((k) => pub.up.includes(k)) && pub.phase !== 'bet' && pub.phase !== 'final';
      const out = during && pub.tries.some((x: any) => x.team === t);
      const ready = (pub.phase === 'bet' || pub.phase === 'final') && pub.ready[t];
      return `<div class="bh-chip ${on ? 'on' : ''} ${out ? 'out' : ''}" style="${tc(t)}"><div><b>${TEAM_NAMES[t]}${ready ? ' ✓' : ''}</b><span>${team.map((k) => face(P, k, 44)).join('')}</span></div><strong>${pub.scores[t]}</strong></div>`;
    })
    .join('');
}

function boardHtml(pub: any): string {
  return CATEGORIES.map(
    (cat, c) =>
      `<div class="bh-col"><div class="bh-cat"><i>${cat.icon}</i><span>${esc(cat.name)}</span></div>${VALUES.map((v, r) => `<div class="bh-cell ${pub.used[c][r] ? 'used' : ''}">${pub.used[c][r] ? '' : v}</div>`).join('')}</div>`,
  ).join('');
}

function pickLine(P: Player[], pub: any): string {
  const k = pub.up[0];
  const lead = pub.lastClue ? '<em>Last clue before the final!</em> ' : pub.boardNo && !pub.used.flat().includes(true) ? '<em>Fresh board!</em> ' : '';
  return `${lead}<span>${teamTag(pub.control)}, pick a clue.</span> <span class="bh-who">${face(P, k, 52)} ${nameOf(P, k)} has the board.</span>`;
}

function clueStatus(P: Player[], pub: any): string {
  if (pub.phase === 'read') return '<p>Read it out loud. The buzzers open in a moment…</p>';
  if (pub.phase === 'buzz') return `<h2 class="bh-open">${pub.tries.length ? 'Still up for grabs. Buzz!' : 'Buzz!'}</h2>`;
  if (pub.phase === 'answer') {
    const k = pub.up[0];
    return `<h2 class="bh-buzzed" style="${tc(teamOf(pub, k))}">${face(P, k, 84)} ${nameOf(P, k)} buzzed for ${TEAM_NAMES[teamOf(pub, k)]}</h2><p>Talk it over. ${nameOf(P, k)} types the answer.</p>`;
  }
  const t = pub.tries[pub.tries.length - 1];
  return t ? `<h2 class="t-bad">${t.text ? `“${esc(t.text)}” is not it.` : 'Too slow!'} ${t.change ? signed(t.change) : ''}</h2><p>The other ${pub.teams.length > 2 ? 'teams' : 'team'} can buzz.</p>` : '';
}

function finalStatus(P: Player[], pub: any): string {
  return `<div class="bh-ups">${(pub.up as string[])
    .map((k, t) => {
      const what = pub.phase === 'bet' ? (pub.ready[t] ? 'Bet is in' : 'is placing the bet') : pub.ready[t] ? 'Answer is in' : 'is writing';
      return `<div class="bh-up ${pub.ready[t] ? 'in' : ''}" style="${tc(t)}">${face(P, k, 72)}<div><b>${TEAM_NAMES[t]}</b><span>${pub.ready[t] ? what : `${nameOf(P, k)} ${what}`}</span></div></div>`;
    })
    .join('')}</div>`;
}

function triesHtml(pub: any): string {
  const tries = pub.tries as any[];
  const rows = tries
    .map((t) => {
      const ok = t.right || t.granted;
      return `<div class="bh-try ${ok ? 'ok' : ''}" style="${tc(t.team)}"><b>${TEAM_NAMES[t.team]}</b><span>${t.text ? `“${esc(t.text)}”` : 'No answer'}</span>${pub.bets ? `<small>bet ${pub.bets[t.team]}</small>` : ''}<strong>${signed(t.change)}${t.granted ? ' <small>allowed</small>' : ''}</strong></div>`;
    })
    .join('');
  const disputed = tries.some((t) => !t.right && !t.granted);
  return `${rows || '<p class="muted">Nobody buzzed.</p>'}${disputed ? '<p class="bh-hint">Should a miss count? The other teams can allow it on their phones.</p>' : ''}`;
}

function standing(pub: any): number[] {
  return (pub.scores as number[]).map((_, t) => t).sort((a, b) => pub.scores[b] - pub.scores[a]);
}

/** The phase we last made a sound for. */
let heard = '';

function sounds(c: HostViewCtx): void {
  const p = c.pub;
  const now = `${p.step}:${p.ready.filter(Boolean).length}`;
  if (now === heard) return;
  const sameStep = heard.split(':')[0] === String(p.step);
  heard = now;
  if (p.phase === 'bet' || p.phase === 'final') return sameStep ? c.sfx.lock() : c.sfx.whoosh();
  if (sameStep) return;
  if (p.phase === 'teams') c.sfx.whoosh();
  else if (p.phase === 'read') c.sfx.reveal();
  else if (p.phase === 'buzz') c.sfx.tick();
  else if (p.phase === 'answer') c.sfx.join();
  else if (p.phase === 'miss') c.sfx.bad();
  else if (p.phase === 'reveal') (p.tries.some((t: any) => t.right) ? c.sfx.good : c.sfx.buzzer).call(c.sfx);
  else if (p.phase === 'finalReveal') c.sfx.reveal();
  else if (p.phase === 'over') c.sfx.fanfare();
}

const host: GameViews['host'] = {
  key: ({ pub: p }) => (['read', 'buzz', 'answer', 'miss'].includes(p.phase) ? `clue:${p.boardNo}:${p.at}` : `${p.phase}:${p.phase === 'pick' ? p.step : p.at}`),
  mount(el, c) {
    const p = c.pub;
    if (p.phase === 'teams') {
      el.innerHTML = `<div class="intro">
        <h1 class="title-l">🔔 Christmas Jeopardy</h1>
        <div class="bh-teams"></div>
        <ol class="rules small-rules">
          <li>The team in control picks a clue. Read it out loud, then <b>buzz</b> on your phone.</li>
          <li>Talk it over; whoever buzzed types the answer. Right scores it. <b>Wrong costs half</b>, and the others can buzz.</li>
          <li>Typed it a funny way? The other teams can allow it.</li>
          <li>After 20 minutes or so, every team bets on one last clue.</li>
        </ol>
        <p class="muted">${p.fixed ? 'One phone per team.' : 'The VIP can change the teams on their phone, or the host can below.'}</p></div>`;
    } else if (p.phase === 'pick') {
      el.innerHTML = `<div class="bh-screen"><div class="bh-line"></div><div class="bh-board"></div><div class="bh-bar"></div></div>`;
    } else if (p.phase === 'reveal' || p.phase === 'finalReveal') {
      el.innerHTML = `<div class="bh-screen"><div class="bh-clue told ${p.phase === 'finalReveal' ? 'last' : ''}"><div class="kicker">${esc(headline(p))}</div><p>${esc(p.clue)}</p><h1 class="pop">${esc(p.answer)}</h1></div>
        ${p.note ? `<div class="bh-note">💬 ${esc(p.note)}</div>` : ''}<div class="bh-status bh-tries"></div><div class="bh-bar"></div></div>`;
    } else if (p.phase === 'over') {
      const order = standing(p);
      const top = p.scores[order[0]];
      const won = order.filter((t) => p.scores[t] === top);
      el.innerHTML = `<div class="intro"><div class="intro-badge">🎁</div><h1 class="title-l">${won.length > 1 ? `It's a tie: ${won.map(teamTag).join(' and ')}!` : `${teamTag(won[0])} wins Christmas!`}</h1>
        <div class="bh-teams">${order.map((t) => `<div class="bh-final"><strong style="color:${TEAM_COLORS[t]}">${p.scores[t]}</strong>${teamCard(c.players, p, t)}</div>`).join('')}</div></div>`;
    } else {
      const bet = p.phase === 'bet';
      el.innerHTML = `<div class="bh-screen"><div class="bh-clue ${bet || p.phase === 'final' ? 'last' : ''}"><div class="kicker">${esc(headline(p))}</div>
        <h1>${bet ? 'One last clue. How much will you bet?' : esc(p.clue)}</h1>${bet ? '<p>Decide together. Right wins your bet, wrong loses it.</p>' : ''}</div><div class="bh-status"></div><div class="bh-bar"></div></div>`;
    }
    host.update!(el, c);
  },
  update(el, c) {
    const p = c.pub;
    const P = c.players;
    sounds(c);
    if (p.phase === 'over') return;
    if (p.phase === 'teams') return void put(el.querySelector('.bh-teams'), (p.teams as string[][]).map((_, t) => teamCard(P, p, t)).join(''));
    put(el.querySelector('.bh-bar'), teamBar(P, p));
    if (p.phase === 'pick') {
      put(el.querySelector('.bh-line'), pickLine(P, p));
      put(el.querySelector('.bh-board'), boardHtml(p));
      return;
    }
    const status = p.phase === 'reveal' || p.phase === 'finalReveal' ? triesHtml(p) : p.phase === 'bet' || p.phase === 'final' ? finalStatus(P, p) : clueStatus(P, p);
    put(el.querySelector('.bh-status'), status);
  },
};

// ---- Phone -----------------------------------------------------------------------
/** The input we last sent and when, so one that got lost can be sent again. */
let sent = { key: '', step: -1, data: null as any, at: 0 };
const sentHere = (c: PhoneViewCtx) => sent.step === c.pub.step && sent.key === c.me.key;

/** The TV has our answer or bet for this step. (Anything else moves the game to a new step.) */
const landed = (c: PhoneViewCtx) => (c.pub.phase === 'bet' ? c.priv.bet !== null : c.pub.phase === 'final' ? c.priv.sent !== null : false);

function buzz(): void {
  try {
    navigator.vibrate?.(30);
  } catch {
    /* ignore */
  }
}

const phone: GameViews['phone'] = {
  key(c) {
    const p = c.pub;
    const me = c.priv;
    if (p.phase === 'teams') return `teams:${c.me.vip}:${JSON.stringify(p.teams)}`;
    return `${p.step}:${me?.up}:${sentHere(c)}:${me?.bet}:${me?.sent}`;
  },
  mount(el, c) {
    const p = c.pub;
    const P = c.players;
    const me = c.priv;
    if (!me || me.team === null) return void (el.innerHTML = lookAtTv('Watch the teams battle', "You're in the audience. Shout wrong answers."));
    const t = me.team as number;
    el.parentElement?.style.setProperty('--me', TEAM_COLORS[t]);
    const mates = (p.teams[t] as string[]).filter((k) => k !== c.me.key);
    const names = listNames(mates.map((k) => nameOf(P, k)));
    const send = (data: Record<string, unknown>) => {
      const full = { ...data, step: p.step };
      c.send(full);
      sent = { key: c.me.key, step: p.step, data: full, at: Date.now() };
      phone.mount(el, c);
    };
    const waiting = sentHere(c);
    /** Whoever on our team is up. */
    const lead = (p.up as string[]).find((k) => p.teams[t].includes(k));

    if (p.phase === 'teams') {
      const other = p.teams.length === 2 ? 3 : 2;
      el.innerHTML = `<div class="screen center"><p class="kicker">You're on team</p><h1 class="big bh-mine">${TEAM_NAMES[t]}</h1>
        <div class="bh-faces">${mates.map((k) => face(P, k, mates.length > 3 ? 52 : 80)).join('')}</div><p>with ${names}</p>
        ${c.me.vip ? `${p.fixed ? '' : '<button class="btn big" data-t="shuffle">🔀 Shuffle teams</button>'}${p.teamLimit > 2 && !p.fixed ? `<button class="btn big" data-t="teams">Make it ${other} teams</button>` : ''}<button class="btn primary huge" data-t="go">Start</button>` : `<p class="muted">${p.fixed ? 'One phone per team. Nice.' : 'The VIP can change the teams.'}</p>`}</div>`;
      el.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => b.addEventListener('click', () => c.send({ t: b.dataset.t, n: other, step: p.step })));
      return;
    }
    if (p.phase === 'pick') {
      if (!me.up) return void (el.innerHTML = lookAtTv(p.control === t ? `Help ${who(P, lead ?? '')?.name ?? 'your team'} pick` : `${TEAM_NAMES[p.control]} is picking`, 'Thumbs ready.'));
      el.innerHTML = `<div class="screen bh-pick"><p class="kicker">Pick a clue for ${TEAM_NAMES[t]}</p><div class="bh-pgrid">${CATEGORIES.map(
        (cat, i) => `<div><b>${cat.icon}<small>${esc(cat.short)}</small></b>${VALUES.map((v, r) => `<button data-c="${i}" data-r="${r}" aria-label="${esc(cat.name)} ${v}" ${p.used[i][r] || waiting ? 'disabled' : ''}>${p.used[i][r] ? '' : v}</button>`).join('')}</div>`,
      ).join('')}</div></div>`;
      el.querySelectorAll<HTMLButtonElement>('[data-c]').forEach((b) => b.addEventListener('click', () => send({ t: 'pick', c: Number(b.dataset.c), r: Number(b.dataset.r) })));
      return;
    }
    if (p.phase === 'read' || p.phase === 'buzz' || p.phase === 'miss') {
      if (p.tries.some((x: any) => x.team === t)) return void (el.innerHTML = lookAtTv("You've had your go", 'Now hope the others miss too.'));
      const open = p.phase === 'buzz';
      el.innerHTML = `<div class="screen bh-buzz"><p class="bh-ask">${esc(p.clue)}</p><button class="bh-buzzer" ${open ? '' : 'disabled'}>${open ? 'BUZZ' : 'Wait…'}</button></div>`;
      // Stays live after a tap: if the message got lost, tapping again just works.
      el.querySelector('.bh-buzzer')!.addEventListener('pointerdown', () => {
        buzz();
        c.send({ t: 'buzz', step: p.step });
      });
      return;
    }
    if (p.phase === 'answer' || p.phase === 'final') {
      const last = p.phase === 'final';
      if (!me.up) {
        if (last && me.sent) return void (el.innerHTML = sentScreen(`“${me.sent}”`, `${who(P, lead ?? '')?.name ?? 'Your team'} sent that in.`));
        if (lead) return void (el.innerHTML = `<div class="screen center"><p class="bh-ask">${esc(p.clue)}</p><h1 class="big">Help ${nameOf(P, lead)}!</h1><p class="muted">Talk it over. ${last ? 'Whisper, the other teams are listening.' : 'They type the answer.'}</p></div>`);
        return void (el.innerHTML = lookAtTv(`${TEAM_NAMES[teamOf(p, p.up[0])]} got there first`, 'If they miss, you can buzz.'));
      }
      if (waiting || me.sent) return void (el.innerHTML = sentScreen(`“${me.sent ?? sent.data?.text}” sent`));
      const slot = `bh${p.step}`;
      textForm(el, {
        title: last ? `You write for ${TEAM_NAMES[t]}. You bet ${me.bet}.` : 'You buzzed! What is it?',
        above: `<p class="bh-ask">${esc(p.clue)}</p>`,
        placeholder: 'Your answer',
        max: ANSWER_MAX,
        button: 'Lock it in',
        draft: { get: () => c.draft.get(slot), set: (v) => c.draft.set(slot, v) },
        onSubmit: (text) => send({ t: 'answer', text }),
      });
      if (!last) el.querySelector<HTMLInputElement>('.tin')!.focus();
      return;
    }
    if (p.phase === 'bet') {
      if (me.bet !== null) return void (el.innerHTML = sentScreen(`You bet ${me.bet}`, 'The last clue is coming up.'));
      if (!me.up) return void (el.innerHTML = lookAtTv(`Tell ${who(P, lead ?? '')?.name ?? 'your team'} what to bet`, `You have ${p.scores[t]}.`));
      const labels = ['Play it safe', 'A little', 'Half', 'Everything'];
      el.innerHTML = `<div class="screen bh-bet"><p class="kicker">Bet for ${TEAM_NAMES[t]}</p><p class="center-t">You have <b>${p.scores[t]}</b>. Ask your team, then tap.</p>${(me.options as any[])
        .map((o, i) => `<button class="btn big" data-n="${o.share}" ${waiting ? 'disabled' : ''}>${labels[i]} <b>${o.points}</b></button>`)
        .join('')}</div>`;
      el.querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) => b.addEventListener('click', () => send({ t: 'bet', n: Number(b.dataset.n) })));
      return;
    }
    if (p.phase === 'reveal' || p.phase === 'finalReveal') {
      el.innerHTML = '<div class="screen center bh-told"></div>';
      return phone.update!(el, c);
    }
    if (p.phase === 'over' || p.phase === 'done') {
      const best = Math.max(...p.scores);
      const won = p.scores[t] === best;
      const tied = won && p.scores.filter((x: number) => x === best).length > 1;
      return void (el.innerHTML = `<div class="screen center ${won ? 'good-bg' : ''}"><div class="result-face">${won ? '🏆' : '🎄'}</div><h1 class="big">${tied ? "It's a tie!" : won ? 'You win!' : 'Good game'}</h1><p>${TEAM_NAMES[t]} finished with ${p.scores[t]}.</p></div>`);
    }
    el.innerHTML = lookAtTv();
  },
  update(el, c) {
    const p = c.pub;
    if (!c.priv || c.priv.team === null) return;
    if (p.phase === 'reveal' || p.phase === 'finalReveal') return toldPhone(el, c);
    if (!sentHere(c) || landed(c) || Date.now() - sent.at < 2000) return;
    sent.at = Date.now();
    c.send(sent.data);
  },
};

/** After a clue: how our team did, and any miss of another team's we could allow. */
function toldPhone(el: HTMLElement, c: PhoneViewCtx): void {
  const p = c.pub;
  const t = c.priv.team;
  const tries = p.tries as any[];
  const mine = tries.find((x) => x.team === t);
  const ok = mine && (mine.right || mine.granted);
  const misses = tries.filter((x) => x.team !== t && !x.right && !x.granted);
  const html = `<p class="kicker">The answer</p><h1 class="big">${esc(p.answer)}</h1>
    ${mine ? `<p class="bh-got ${ok ? 't-good' : 't-bad'}">${signed(mine.change)} for ${TEAM_NAMES[t]}</p>${ok ? '' : '<p class="muted">Close enough? Convince the other side to allow it.</p>'}` : ''}
    ${misses
      .map((x) => {
        const voted = x.grants.includes(c.me.key);
        return `<div class="bh-miss" style="${tc(x.team)}"><span>${TEAM_NAMES[x.team]}: ${x.text ? `“${esc(x.text)}”` : 'ran out of time'}</span><button class="btn" data-team="${x.team}" ${voted ? 'disabled' : ''}>${voted ? 'You said yes' : 'Give it to them'}</button></div>`;
      })
      .join('')}`;
  if (put(el.querySelector('.bh-told'), html))
    el.querySelectorAll<HTMLButtonElement>('[data-team]').forEach((b) => b.addEventListener('click', () => c.send({ t: 'grant', team: Number(b.dataset.team), step: p.step })));
}

const share: GameViews['share'] = ({ pub: p, priv, mine, players: P, send }) => {
  const seated = mine.filter((k) => priv(k)?.team != null);
  const teams = [...new Set(seated.map((k) => priv(k).team as number))].sort();
  const oneTeam = teams.length === 1;
  const toSend = (data: Record<string, unknown>, as: string[]) => send({ ...data, step: p.step }, as);

  if (p.phase === 'teams' && !oneTeam) {
    if (!who(P, mine[0])?.vip) return { do: 'tv', title: 'Find your team', sub: 'The teams are on the TV.' };
    const n = p.teams.length === 2 ? 3 : 2;
    return {
      do: 'own',
      html: `<div class="screen center"><h1 class="big">Happy with the teams?</h1><p class="muted">They're on the TV.</p><button class="btn big" data-t="shuffle">🔀 Shuffle teams</button>${p.teamLimit > 2 ? `<button class="btn big" data-t="teams">Make it ${n} teams</button>` : ''}<button class="btn primary huge" data-t="go">Start</button></div>`,
      wire: (el) => el.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => b.addEventListener('click', () => toSend({ t: b.dataset.t, n }, [mine[0]]))),
    };
  }
  if (p.phase === 'read' || p.phase === 'buzz' || p.phase === 'miss') {
    const left = seated.filter((k) => !p.tries.some((x: any) => x.team === priv(k).team));
    if (left.length) {
      const open = p.phase === 'buzz';
      return {
        do: 'own',
        html: `<div class="screen share-buzz"><p class="bh-ask">${esc(p.clue)}</p><p class="kicker center-t">${!open ? 'Wait for it…' : oneTeam ? 'Know it? Tap your name!' : 'Tap whoever shouts first!'}</p>
          <div class="share-buzzers" style="--cols:${left.length > 3 ? 2 : 1}${left.length > 8 ? ';font-size:.7em' : ''}">${teams.map((t) => left.filter((k) => priv(k).team === t).map((k) => `<button data-k="${k}" style="${tc(t)}" ${open ? '' : 'disabled'}>${nameOf(P, k)}${oneTeam ? '' : `<small>${TEAM_NAMES[t]}</small>`}</button>`).join('')).join('')}</div></div>`,
        // Stays live after a tap: if the message got lost, tapping again just works.
        wire: (el) =>
          el.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) =>
            b.addEventListener('pointerdown', () => {
              buzz();
              toSend({ t: 'buzz' }, [b.dataset.k!]);
            }),
          ),
      };
    }
  }
  const up = seated.filter((k) => priv(k).up && !(p.phase === 'bet' && priv(k).bet !== null) && !(p.phase === 'final' && priv(k).sent !== null));
  // Bets and last answers are secret from the other teams, so with several on one phone they need a cover.
  if (up.length) return { do: (p.phase === 'bet' || p.phase === 'final') && !oneTeam ? 'pass' : 'each', keys: up };
  if (oneTeam) {
    if (p.phase !== 'reveal' && p.phase !== 'finalReveal') return { do: 'as', key: seated[0] };
  } else if (p.phase !== 'reveal' && p.phase !== 'finalReveal') return { do: 'tv' };

  // After a clue: any miss the others could allow. The phone speaks for everyone on it.
  const mineTry = oneTeam && (p.tries as any[]).find((x) => x.team === teams[0]);
  const ok = mineTry && (mineTry.right || mineTry.granted);
  const misses = (p.tries as any[]).filter((x) => !x.right && !x.granted && x.text && seated.some((k) => priv(k).team !== x.team));
  return {
    do: 'own',
    html: `<div class="screen center bh-told"><p class="kicker">The answer</p><h1 class="big">${esc(p.answer)}</h1>
      ${mineTry ? `<p class="bh-got ${ok ? 't-good' : 't-bad'}">${signed(mineTry.change)} for ${TEAM_NAMES[teams[0]]}</p>${ok ? '' : '<p class="muted">Close enough? Convince the other side to allow it.</p>'}` : ''}
      ${misses
        .map((x) => {
          const voted = seated.some((k) => x.grants.includes(k));
          return `<div class="bh-miss" style="${tc(x.team)}"><span>${TEAM_NAMES[x.team]}: “${esc(x.text)}”</span><button class="btn" data-team="${x.team}" ${voted ? 'disabled' : ''}>${voted ? 'You said yes' : oneTeam ? 'Give it to them' : 'Everyone agrees, give it to them'}</button></div>`;
        })
        .join('')}</div>`,
    wire: (el) =>
      el.querySelectorAll<HTMLButtonElement>('[data-team]').forEach((b) =>
        b.addEventListener('click', () => toSend({ t: 'grant', team: Number(b.dataset.team) }, seated.filter((k) => priv(k).team !== Number(b.dataset.team)))),
      ),
  };
};

export const hallsViews: GameViews = { host, phone, share };
