import type { GameViews, HostViewCtx, Pad, PadPeek, PhoneViewCtx, ShareStep } from '../../core/game';
import type { Player } from '../../core/room';
import { CREW_NAMES } from '../../core/share';
import { avatar, color } from '../../ui/avatars';
import { listNames, lookAtTv, plural } from '../../ui/common';
import { pickList, sentScreen } from '../../ui/components';
import { esc } from '../../ui/dom';
import { meet } from '../../ui/meet';
import { CROWD_POINTS, POINTS, tally } from './logic';

const TEAM_COLORS = ['#ff6b6b', '#8fd3ff', '#5fd98f'];
const who = (P: Player[], k: string | null | undefined) => P.find((p) => p.key === k);
const rawName = (P: Player[], k: string | null | undefined) => who(P, k)?.name ?? 'Someone';
const nameOf = (P: Player[], k: string | null | undefined) => esc(rawName(P, k));
const chip = (P: Player[], k: string | null | undefined, size = 64) => {
  const p = who(P, k);
  return p ? `<span class="pchip" style="--pc:${color(p.look)}">${avatar(p.look, size)}<b>${esc(p.name)}</b></span>` : '';
};
const spot = (c: HostViewCtx, size = 72) => `<div class="lock-row oo-spot">${(c.pub.panel as string[]).map((k) => chip(c.players, k, size)).join('')}</div>`;
const round = (p: any) => `<div class="kicker">Round ${p.round + 1}${p.team === null ? '' : ` · ${CREW_NAMES[p.team]} on the spot`}</div>`;

function chips(c: HostViewCtx, done: string[], keys: string[]): string {
  return keys
    .map((k) => who(c.players, k))
    .filter((p): p is Player => !!p)
    .map((p) => `<div class="lock-chip ${done.includes(p.key) ? 'in' : ''}" style="--pc:${color(p.look)}">${avatar(p.look, 56)}<span>${esc(p.name)}</span><b>${done.includes(p.key) ? '✓' : '…'}</b></div>`)
    .join('');
}

/** Everyone who got votes, most first, with the voters beside them. */
function voteRows(c: HostViewCtx): string {
  const p = c.pub;
  const n = tally(p.votes ?? {});
  const targets = Object.keys(n).sort((a, b) => n[b] - n[a]);
  if (!targets.length) return '<p class="oo-say">Nobody voted!</p>';
  return `<div class="oo-votes">${targets
    .map((t, i) => {
      const voters = Object.keys(p.votes).filter((k) => p.votes[k] === t);
      return `<div class="oo-vote" style="animation-delay:${0.2 + i * 0.25}s">${chip(c.players, t, 72)}<span class="oo-voters">${voters.map((k) => avatar(who(c.players, k)?.look ?? 0, voters.length > 8 ? 48 : 60)).join('')}</span><em>${n[t]}</em></div>`;
    })
    .join('')}</div>`;
}

function rules(p: any): string {
  const crowd = p.team !== null;
  const pts = crowd ? CROWD_POINTS : POINTS;
  return `<ol class="rules">
    <li>${crowd ? 'One team is on the spot. They each' : 'You each'} read a question <b>in secret</b> on a phone.</li>
    <li>One gets a <b>slightly different question</b>. Nobody's told, not even them.</li>
    <li>Say your answers out loud. Then see the question, and argue.</li>
    <li>${crowd ? 'The <b>other teams</b> vote' : 'Everyone votes'} for the odd one: <b>${pts.spot}</b> for spotting them${crowd ? `, <b>${CROWD_POINTS.mates}</b> for their team` : ''}.</li>
    <li>The odd one gets <b>${pts.fool}</b> per person fooled, and <b>${pts.escape}</b> for getting away with it.</li></ol>`;
}

const host: GameViews['host'] = {
  key: (c) => `${c.pub.step}:${c.pub.phase === 'teams' ? JSON.stringify(c.pub.teams) : ''}`,
  mount(el, c) {
    const p = c.pub;
    const P = c.players;
    const question = `<p class="oo-was">${p.panel.length === 2 ? 'Just one of them was' : p.team === null ? 'Most of you were' : 'Most of them were'} asked</p><h1 class="ml-prompt">${esc(p.question)}</h1>`;
    if (p.phase === 'reveal') c.sfx.reveal();
    else if (p.phase === 'over') c.sfx.fanfare();
    else c.sfx.whoosh();
    switch (p.phase) {
      case 'teams':
        el.innerHTML = meet('🤨 Odd One In', P, p.teams ? (p.teams as string[][]).map((keys, i) => ({ name: CREW_NAMES[i], color: TEAM_COLORS[i], keys })) : [{ color: TEAM_COLORS[0], keys: p.seats }]);
        return;
      case 'rules':
        el.innerHTML = `<div class="intro"><h1 class="title-l">🤨 Odd One In</h1>${rules(p)}</div>`;
        return;
      case 'ready':
        el.innerHTML = `<div class="intro"><div class="intro-badge">🤨</div><div class="kicker">Round ${p.round + 1}</div><h1 class="title-l">${CREW_NAMES[p.team]}, you're on the spot!</h1>${spot(c)}</div>`;
        return;
      case 'answer':
        el.innerHTML = `<div class="intro">${round(p)}<h1 class="title-l">Read your question in secret</h1>
          <p class="oo-say">Think of your answer. Don't say anything yet.</p><div class="lock-row ml-row">${chips(c, p.ready, p.panel)}</div></div>`;
        return;
      case 'say':
        el.innerHTML = `<div class="intro">${round(p)}<h1 class="title-l">${p.kind === 'who' ? 'On three, everybody point!' : 'What did you say?'}</h1>
          <p class="oo-say">${p.kind === 'who' ? "Point at your answer, all at once. It's somebody in this room." : "One at a time, say your answer out loud. Don't explain it yet."}</p>${spot(c)}</div>`;
        return;
      case 'talk':
        el.innerHTML = `<div class="intro">${question}<p class="oo-say"><b>${p.team === null ? 'Explain your answers.' : `Interrogate the ${CREW_NAMES[p.team]}.`}</b> One of ${p.team === null ? 'you' : 'them'} was asked something else.</p>${spot(c)}</div>`;
        return;
      case 'vote':
        el.innerHTML = `<div class="intro">${question}<p class="oo-say"><b>Who had the different question?</b> ${p.team === null ? 'Vote' : 'The other teams vote'} in secret.</p><div class="lock-row ml-row">${chips(c, p.voted, p.voters)}</div></div>`;
        return;
      case 'verdict':
        el.innerHTML = `<div class="intro"><h1 class="title-l">The votes are in…</h1>${voteRows(c)}</div>`;
        return;
      case 'reveal': {
        setTimeout(() => (p.caught ? c.sfx.good() : c.sfx.bad()), 500);
        const gains = (p.seats as string[]).filter((k) => p.gained[k]);
        const odd = who(P, p.odd);
        el.innerHTML = `<div class="intro oo-reveal">
          <div class="kicker">The odd one in was</div>
          <h1 class="title-xl pop">${chip(P, p.odd, 120)}</h1>
          <p class="outcome ${p.caught ? 't-good' : 't-bad'}">${p.caught ? 'Caught!' : 'Got away with it!'}</p>
          <div class="oo-two">
            <div><small>${p.team === null ? 'Most of you' : 'The others'} were asked</small><b>${esc(p.question)}</b></div>
            <div class="odd" style="--pc:${odd ? color(odd.look) : '#888'}"><small>${nameOf(P, p.odd)} was asked</small><b>${esc(p.oddQuestion)}</b></div>
          </div>
          <div class="picks center ${gains.length > 6 ? 'many' : ''}">${gains.map((k) => `<div class="pick-chip right">${avatar(who(P, k)?.look ?? 0, 52)}<span class="nm">${nameOf(P, k)}</span><b>+${p.gained[k]}</b></div>`).join('')}</div>
        </div>`;
        return;
      }
    }
    const pts = (p.points ?? {}) as Record<string, number>;
    const top = Math.max(0, ...Object.values(pts));
    const won = Object.keys(pts).filter((k) => top > 0 && pts[k] === top);
    el.innerHTML = `<div class="intro"><div class="intro-badge">🏆</div><h1 class="title-l">${won.length ? `${esc(listNames(won.map((k) => rawName(P, k))))} win${won.length > 1 ? '' : 's'}!` : 'Nobody scored!'}</h1><p class="oo-say">${top} points after ${plural(p.round + 1, 'round')}</p></div>`;
  },
  update(el, c) {
    const p = c.pub;
    if (p.phase !== 'answer' && p.phase !== 'vote') return;
    const row = el.querySelector<HTMLElement>('.lock-row')!;
    const html = p.phase === 'answer' ? chips(c, p.ready, p.panel) : chips(c, p.voted, p.voters);
    if (row.dataset.n === String((p.phase === 'answer' ? p.ready : p.voted).length)) return;
    row.dataset.n = String((p.phase === 'answer' ? p.ready : p.voted).length);
    row.innerHTML = html;
    c.sfx.lock();
  },
};

// ---- The host's phone --------------------------------------------------------------
const pad: GameViews['pad'] = ({ pub: p, priv: h, players: P }): Pad => {
  const handed = (h.handed ?? []) as Array<{ key: string; question: string | null }>;
  const secret = h.odd ? { text: `${rawName(P, h.odd)} is the odd one`, note: `Their question: ${h.oddQuestion} The others: ${h.main}` } : undefined;
  const nextTeam = p.teams ? CREW_NAMES[(p.round + 1) % p.teams.length] : '';
  const left = (done: string[], keys: string[]) => {
    const n = keys.filter((k) => !done.includes(k)).length;
    return n ? `Waiting for ${n} of ${keys.length}. You can move on without them.` : 'Everyone is in.';
  };
  switch (p.phase) {
    case 'teams':
      return { title: p.teams ? 'Announce the teams' : 'Introduce the players', groups: p.teams ? [{ cols: 1, buttons: [{ id: 'shuffle', label: '🔀 Shuffle teams' }] }] : [], next: 'Show the rules' };
    case 'rules':
      return { title: 'Go through the rules', tip: 'Your phone tells you who the odd one is. Keep a straight face.', next: 'Start the game' };
    case 'ready':
      return { title: `${CREW_NAMES[p.team]} are on the spot`, next: 'Send them their questions' };
    case 'answer':
      return {
        title: 'They read their questions',
        secret,
        tip: left(p.ready, p.panel),
        peeks: handed.filter((x) => x.question && !p.ready.includes(x.key)).map((x): PadPeek => ({ key: x.key, name: rawName(P, x.key), kicker: 'Your question. Keep it secret!', text: x.question!, choices: [{ id: `ready:${x.key}`, label: 'Got my answer', tone: 'on' }] })),
        next: 'Hear the answers',
      };
    case 'say':
      return { title: p.kind === 'who' ? 'Count to three. They all point' : 'Go round, one at a time', secret, tip: 'Don’t read the question out yet.', next: 'Show the question' };
    case 'talk':
      return {
        title: 'Read it out, then let them argue',
        say: p.question,
        secret,
        peeks: handed.filter((x) => x.question).map((x): PadPeek => ({ key: x.key, name: rawName(P, x.key), kicker: 'You were asked', text: x.question!, choices: [{ id: '', label: 'Hide it' }] })),
        next: 'Time to vote',
      };
    case 'vote':
      return {
        title: 'Who do they think it is?',
        secret,
        tip: left(p.voted, p.voters),
        peeks: handed.filter((x) => p.voters.includes(x.key) && !p.voted.includes(x.key)).map((x): PadPeek => ({ key: x.key, name: rawName(P, x.key), kicker: 'Who had the different question?', choices: (p.panel as string[]).filter((k) => k !== x.key).map((k) => ({ id: `vote:${x.key}:${k}`, label: rawName(P, k) })) })),
        next: 'Show the votes',
      };
    case 'verdict':
      return { title: 'Milk it', secret, next: 'Reveal the odd one' };
    case 'reveal':
      return { title: `It was ${rawName(P, p.odd)}. ${p.caught ? 'Caught!' : 'Got away with it!'}`, next: p.last ? 'Announce the winner' : p.teams ? `Next up: ${nextTeam}` : 'Next question' };
    default:
      return { title: 'That’s the game!', next: 'Finish' };
  }
};

// ---- Players' phones -----------------------------------------------------------------
/** Forgot what you were asked? Hidden until tapped. */
function peekCard(btn: HTMLElement, question: string): void {
  const draw = (open: boolean) => {
    btn.classList.toggle('open', open);
    btn.innerHTML = open
      ? `<small class="muted">You were asked</small><div class="oo-ask">${esc(question)}</div><small class="muted">Tap to hide</small>`
      : '<span class="big">🙈</span><b>Tap to check your question</b><small class="muted">Does it match the one on the TV? Don\'t let anyone see.</small>';
  };
  draw(false);
  btn.addEventListener('click', () => draw(!btn.classList.contains('open')));
}

// What we last sent, until the TV's state shows it arrived.
let out: { step: string; data: Record<string, unknown>; at: number } | null = null;
const stepKey = (c: PhoneViewCtx) => `${c.me.key}:${c.pub.step}`;
const landed = (c: PhoneViewCtx) => (c.pub.phase === 'answer' ? c.pub.ready.includes(c.me.key) : c.pub.phase === 'vote' && c.priv?.vote != null);

const phone: GameViews['phone'] = {
  key: (c) => `${stepKey(c)}:${landed(c)}`,
  mount(el, c) {
    const p = c.pub;
    const pr = c.priv ?? {};
    const P = c.players;
    const sent = landed(c) || out?.step === stepKey(c);
    const send = (data: Record<string, unknown>) => {
      out = { step: stepKey(c), data: { ...data, round: p.round }, at: Date.now() };
      c.send(out.data);
      phone.mount(el, c);
    };
    const onSpot = (p.panel as string[]).includes(c.me.key);
    if (pr.audience && p.phase !== 'reveal') return void (el.innerHTML = lookAtTv('Look at the TV!', "You're watching this one. Who do you think it is?"));
    switch (p.phase) {
      case 'teams':
      case 'rules': {
        const t = p.teams ? (p.teams as string[][]).findIndex((x) => x.includes(c.me.key)) : -1;
        return void (el.innerHTML = t < 0 ? lookAtTv() : lookAtTv(`You're with the ${CREW_NAMES[t]}`, `With ${listNames((p.teams[t] as string[]).filter((k) => k !== c.me.key).map((k) => rawName(P, k)))}`));
      }
      case 'ready':
        return void (el.innerHTML = lookAtTv(onSpot ? "You're on the spot!" : `The ${CREW_NAMES[p.team]} are up`, onSpot ? 'Your question is coming. Keep it to yourself.' : 'You vote on them. Watch their faces.'));
      case 'answer':
        if (!onSpot) return void (el.innerHTML = lookAtTv(`The ${CREW_NAMES[p.team]} are reading`, 'You vote on them. Watch their faces.'));
        if (sent) return void (el.innerHTML = sentScreen('Hold that thought', 'Keep your question to yourself.'));
        el.innerHTML = `<div class="screen center"><p class="kicker">Your question. Keep it secret!</p><div class="oo-ask">${esc(pr.question)}</div><p class="muted">Think of your answer. You'll ${p.kind === 'who' ? 'point' : 'say it out loud'} in a moment.</p><button class="btn primary huge" data-ready>Got my answer</button></div>`;
        return el.querySelector('[data-ready]')!.addEventListener('click', () => send({ t: 'ready' }));
      case 'say':
      case 'talk':
        if (!onSpot) return void (el.innerHTML = lookAtTv(p.phase === 'say' ? 'Listen closely' : 'Interrogate them', p.phase === 'say' ? 'Whose answer sounds strange?' : 'One of them had a different question. Ask them anything.'));
        el.innerHTML = `<div class="screen oo-talk"><p class="kicker">${p.phase === 'say' ? (p.kind === 'who' ? 'Point on three' : 'Say your answer out loud') : 'Explain yourself'}</p><button class="card-btn" data-peek></button></div>`;
        return peekCard(el.querySelector<HTMLElement>('[data-peek]')!, pr.question);
      case 'vote':
        if (!(p.voters as string[]).includes(c.me.key)) return void (el.innerHTML = lookAtTv('They are voting on you', 'Look innocent.'));
        if (sent) return void (el.innerHTML = sentScreen('Vote in', pr.vote ? `You voted for ${rawName(P, pr.vote)}.` : ''));
        return pickList(el, {
          title: "Who's the odd one in?",
          sub: p.team === null ? 'If you think it’s you, vote for someone else and look confident.' : 'Whose answer fits a different question?',
          items: (p.panel as string[]).filter((k) => k !== c.me.key).map((k) => ({ id: k, label: rawName(P, k), icon: avatar(who(P, k)?.look ?? 0, 36) })),
          onPick: (id) => send({ t: 'vote', target: id }),
        });
      case 'reveal': {
        const got = p.gained[c.me.key] ?? 0;
        const wasMe = p.odd === c.me.key;
        const line = wasMe ? (p.caught ? 'You were the odd one, and they caught you.' : 'You were the odd one, and you got away with it!') : `It was ${rawName(P, p.odd)}.`;
        return void (el.innerHTML = `<div class="screen center ${got ? 'good-bg' : pr.audience ? '' : 'bad-bg'}"><div class="result-face">${pr.audience ? '👀' : wasMe ? '🤨' : got ? '🎉' : '😵'}</div>${pr.audience ? '' : `<h1 class="big">${got ? `+${got}` : 'No points'}</h1>`}<p>${esc(line)}</p></div>`);
      }
    }
    el.innerHTML = lookAtTv();
  },
  update(_el, c) {
    // Something we sent never reached the TV: send it again.
    if (out && out.step === stepKey(c) && !landed(c) && Date.now() - out.at > 2000) {
      out.at = Date.now();
      c.send(out.data);
    }
  },
};

const share: GameViews['share'] = ({ pub: p, priv, mine, players }): ShareStep => {
  const seated = mine.filter((k) => p.seats.includes(k));
  const asked = seated.filter((k) => p.panel.includes(k));
  if (p.phase === 'answer') {
    if (!asked.length) return { do: 'tv', title: `The ${CREW_NAMES[p.team]} are reading`, sub: 'You vote on them. Watch their faces.' };
    const keys = asked.filter((k) => !p.ready.includes(k));
    return keys.length ? { do: 'pass', keys } : { do: 'tv', title: 'All set!', sub: 'Keep your questions to yourselves.' };
  }
  if (p.phase === 'vote') {
    const due = seated.filter((k) => p.voters.includes(k));
    if (!due.length) return { do: 'tv', title: 'They are voting on you', sub: 'Look innocent.' };
    const keys = due.filter((k) => priv(k)?.vote == null);
    return keys.length ? { do: 'pass', keys } : { do: 'tv', title: 'All in!' };
  }
  if (p.phase !== 'talk') return { do: 'tv', title: p.phase === 'teams' && p.teams ? 'Find your team' : undefined, sub: p.phase === 'say' ? 'Whose answer sounds strange?' : '' };
  if (!asked.length) return { do: 'tv', title: 'Interrogate them', sub: 'One of them had a different question. Ask them anything.' };
  const html = `<div class="screen oo-talk">
    <p class="kicker center-t">Forgot your question? Tap your name, and don't let anyone see.</p>
    <div class="share-peeks">${asked.map((k) => `<button class="pbtn" data-k="${k}">${avatar(who(players, k)?.look ?? 0, 34)}<span>${nameOf(players, k)}</span></button>`).join('')}</div>
    <button class="card-btn open hidden" data-card></button></div>`;
  return {
    do: 'own',
    html,
    wire(el) {
      const card = el.querySelector<HTMLElement>('[data-card]')!;
      const names = el.querySelector<HTMLElement>('.share-peeks')!;
      const open = (on: boolean) => {
        card.classList.toggle('hidden', !on);
        names.classList.toggle('hidden', on);
      };
      names.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) =>
        b.addEventListener('click', () => {
          const k = b.dataset.k!;
          card.innerHTML = `<small class="muted">${nameOf(players, k)}, you were asked</small><div class="oo-ask">${esc(priv(k)?.question)}</div><small class="muted">Tap to hide</small>`;
          open(true);
        }),
      );
      card.addEventListener('click', () => open(false));
    },
  };
};

export const oddoneViews: GameViews = { host, pad, phone, share };
