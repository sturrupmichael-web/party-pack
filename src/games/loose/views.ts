import type { GameViews, HostViewCtx, Pad, PadButton, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar } from '../../ui/avatars';
import { listNames, lookAtTv, plural } from '../../ui/common';
import { esc } from '../../ui/dom';
import type { Slide } from '../../ui/slides';
import { themed } from '../../core/theme';
import { CONSONANTS, JUMP_MISS, PETALS, type Petal, ROW, VOWELS, looseLogic, teamNames } from './logic';

const TEAM_COLORS = ['#ff6b6b', '#3ddc97', '#6cc8ff', '#d59bff'];
/** How long the weathervane turns. The TV and phones keep quiet about where it stops until then. */
const SPIN_MS = 3200;
const banner = (): string => `${themed({ normal: '🧺', christmas: '🧣', newyear: '🎩' })} ${looseLogic.title}`;
const tc = (t: number) => `--tc:${TEAM_COLORS[t]}`;
const who = (P: Player[], k: string | null) => P.find((p) => p.key === k);
const nameOf = (P: Player[], k: string | null) => esc(who(P, k)?.name ?? 'Someone');
const face = (P: Player[], k: string | null, size: number) => avatar(who(P, k)?.look ?? 0, size);
/** Every team's name is a plural ("The Ants", "Socks"). */
const nameT = (pub: any, t: number): string => pub.crews?.[t] ?? teamNames()[t];
/** The same, for HTML. */
const html = (pub: any, t: number): string => esc(nameT(pub, t));
const teamTag = (pub: any, t: number) => `<b style="color:${TEAM_COLORS[t]}">${html(pub, t)}</b>`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const petalName = (p: Petal, times: number): string => (typeof p === 'number' ? String(p * times) : { magpie: 'Magpie', tangle: 'Tangle', gust: 'Gust' }[p]);
const goesLeft = (n: number): string => (n ? `${plural(n, 'go', 'goes')} left` : 'Solve it or pass');

/** Set innerHTML only when it differs, so animations don't restart and taps aren't eaten. */
function put(el: Element | null, content: string): boolean {
  const box = el as (Element & { ll?: string }) | null;
  if (!box || box.ll === content) return false;
  box.ll = content;
  box.innerHTML = content;
  return true;
}

// ---- TV --------------------------------------------------------------------------
function teamCard(P: Player[], pub: any, t: number): string {
  return `<div class="bh-team" style="${tc(t)}"><h2>${html(pub, t)}</h2><ul>${(pub.teams[t] as string[]).map((k) => `<li>${face(P, k, 56)}<span>${nameOf(P, k)}</span></li>`).join('')}</ul></div>`;
}

/** Every team's score along the bottom, with whoever is up picked out. */
function teamBar(P: Player[], pub: any): string {
  return (pub.teams as string[][])
    .map((team, t) => {
      const on = pub.solver ? pub.solver.team === t : pub.phase === 'reveal' ? pub.won?.team === t : !pub.flurry && pub.control === t;
      const tag = pub.phase === 'reveal' ? '' : pub.jumped[t] ? (pub.flurry ? 'Had their go' : 'No jump left') : '';
      return `<div class="bh-chip ${on ? 'on' : ''} ${pub.flurry && pub.jumped[t] ? 'out' : ''}" style="${tc(t)}"><div><b>${html(pub, t)}</b><span>${team.map((k) => face(P, k, team.length > 4 ? 32 : 44)).join('')}${tag ? `<em class="ll-tag">${tag}</em>` : ''}</span></div><strong>${pub.scores[t]}</strong></div>`;
    })
    .join('');
}

/** The phrase in rows that fit the TV, as few as it takes. */
export function rows<T>(words: T[][], max = ROW): T[][][] {
  const out: T[][][] = [];
  let width = Infinity;
  for (const w of words) {
    if (width + 1 + w.length > max) {
      out.push([]);
      width = -1;
    }
    out[out.length - 1].push(w);
    width += 1 + w.length;
  }
  return out;
}

/** The washing line. Built once a puzzle, then letters are pegged up in place so only new ones move. */
function lineHtml(words: Array<Array<string | null>>): string {
  return rows(words)
    .map((row) => `<div class="ll-row">${row.map((w) => `<span class="ll-word">${w.map((c) => (c && !/[A-Z]/.test(c) ? `<i class="ll-mark">${esc(c)}</i>` : '<i class="ll-card"><b></b></i>')).join('')}</span>`).join('')}</div>`)
    .join('');
}

function pegUp(box: HTMLElement, words: Array<Array<string | null>>): void {
  const cards = box.querySelectorAll<HTMLElement>('.ll-card');
  let fresh = 0;
  words
    .flat()
    .filter((c) => c === null || /[A-Z]/.test(c))
    .forEach((c, i) => {
      const card = cards[i];
      const had = card.classList.contains('up');
      card.classList.toggle('up', !!c);
      card.querySelector('b')!.textContent = c ?? '';
      if (c && !had) card.style.setProperty('--d', `${Math.min(fresh++, 12) * 0.12}s`);
    });
}

/** The weathervane: an arrow with a bird on it, in a ring of places it can stop. */
function vaneHtml(times: number): string {
  const petals = PETALS.map((p, i) => {
    const a = (i / PETALS.length) * 2 * Math.PI;
    const kind = typeof p === 'number' ? (p >= 300 ? 'rich' : '') : p;
    const icon = typeof p === 'number' ? '' : { magpie: '🐦‍⬛', tangle: '🪢', gust: '💨' }[p];
    return `<div class="ll-petal ${kind}" data-i="${i}" style="left:${50 + 40 * Math.sin(a)}%;top:${50 - 40 * Math.cos(a)}%">${icon ? `<i>${icon}</i>` : ''}<span>${petalName(p, times)}</span></div>`;
  }).join('');
  return `<div class="ll-ring">${petals}<svg class="ll-arrow" viewBox="-100 -100 200 200"><path d="M-5 88V-50H5V88Z"/><path class="tip" d="M0-100L26-50H-26Z"/><circle r="15"/><path class="bird" d="M-30 6q14-24 34-16 8-14 20-5l10 5-10 4q-2 20-24 22-12 1-18-6l-18 6z"/></svg></div>`;
}

const petalAngle = (vane: { spins: number; at: number }) => vane.spins * 1440 + (vane.at / PETALS.length) * 360;

function lettersHtml(pub: any): string {
  return [...VOWELS, '', ...CONSONANTS].map((l) => (l ? `<span class="${pub.called.includes(l) ? 'gone' : ''}">${l}</span>` : '<i></i>')).join('');
}

/** What just happened, in a few words. */
function newsHtml(pub: any): string {
  const n = pub.news;
  if (!n) return '';
  const change = n.points ? ` <strong class="${n.points > 0 ? 't-good' : 't-bad'}">${signed(n.points)}</strong>` : '';
  switch (n.what) {
    case 'hit':
      return `${plural(n.count, `${n.letter}`, `${n.letter}s`)} for ${teamTag(pub, n.team)}${change}${n.from !== undefined ? ` <small>straight from ${teamTag(pub, n.from)}</small>` : ''}`;
    case 'miss':
      return `No ${n.letter}. Bad luck, ${teamTag(pub, n.team)}.${change}`;
    case 'gust':
      return `💨 Gust! ${n.points ? `${teamTag(pub, n.team)} lose their letter points from this phrase` : `${teamTag(pub, n.team)} had nothing to lose, but their turn’s over`}.${change}`;
    case 'tangle':
      return `🪢 Tangle! ${teamTag(pub, n.team)} lose the rest of their turn.`;
    default:
      return `Not quite, ${teamTag(pub, n.team)}.${change}`;
  }
}

function statusHtml(P: Player[], pub: any): string {
  const up = `${face(P, pub.picker, 72)} ${nameOf(P, pub.picker)}`;
  switch (pub.phase) {
    case 'flurry':
      return `<h2 class="bh-open">Know it? Buzz!</h2><p>${newsHtml(pub) || 'Letters blow back one at a time. Every one makes it worth less.'}</p>`;
    case 'turn':
      return `<h2 class="bh-buzzed" style="${tc(pub.control)}">${up}, ${pub.goes ? 'spin, or buy a vowel' : 'solve it or pass'}</h2><p>${newsHtml(pub) || `${teamTag(pub, pub.control)}, ${goesLeft(pub.goes)}. Everyone else can jump in.`}</p>`;
    case 'letter':
      return `<h2 class="bh-buzzed" style="${tc(pub.control)}">${up}, call a consonant</h2><p>${PETALS[pub.vane.at] === 'magpie' ? 'Magpie! Whatever it scores comes off the leaders.' : `${petalName(PETALS[pub.vane.at], pub.times)} for every one there is.`}</p>`;
    case 'oops':
      return `<h2 class="ll-oops">${newsHtml(pub)}</h2>`;
    case 'answer': {
      const { team, key, jump } = pub.solver;
      return `<h2 class="bh-buzzed" style="${tc(team)}">${key ? `${face(P, key, 72)} ${nameOf(P, key)}` : html(pub, team)} ${pub.flurry ? 'buzzed' : jump ? 'jumped in' : 'will solve it'}!</h2><p>Say the whole phrase out loud.</p>`;
    }
    default:
      return pub.won ? `<h2 class="bh-buzzed" style="${tc(pub.won.team)}">${pub.won.key ? `${face(P, pub.won.key, 72)} ` : ''}${html(pub, pub.won.team)} got it! +${pub.won.points}</h2>` : '<h2>Nobody got that one.</h2>';
  }
}

const standing = (pub: any): number[] => (pub.scores as number[]).map((_, t) => t).sort((a, b) => pub.scores[b] - pub.scores[a]);
const label = (p: any): string => (p.last ? 'Last one, double points!' : p.flurry ? 'Flurry!' : `Phrase ${p.round + 1}`);

function slide({ pub: p }: HostViewCtx): Slide {
  if (p.phase === 'teams' || p.phase === 'rules') return { id: p.phase, how: 'push' };
  if (p.phase === 'over' || p.phase === 'done') return { id: 'over', how: 'ribbon', label: 'Final scores' };
  return { id: `round:${p.round}`, how: 'ribbon', label: label(p) };
}

/** The step we last made a sound for. */
let heard = '';
function sounds(c: HostViewCtx): void {
  const p = c.pub;
  const now = `${p.round}:${p.step}`;
  if (now === heard) return;
  heard = now;
  if (p.phase === 'teams' || p.phase === 'rules') c.sfx.whoosh();
  else if (p.phase === 'over') c.sfx.fanfare();
  else if (p.phase === 'reveal') (p.won ? c.sfx.fanfare : c.sfx.buzzer).call(c.sfx);
  else if (p.phase === 'answer') c.sfx.join();
  else if (p.phase === 'oops') c.sfx.buzzer();
  else if (p.news?.what === 'hit') c.sfx.good();
  else if (p.news) c.sfx.bad();
  else if (p.phase === 'flurry') c.sfx.lock();
}

/** The turning weathervane: which spin the screen has shown, and what to draw once it stops. */
let turning: { spins: number; until: number; latest: HostViewCtx } | null = null;

const host: GameViews['host'] = {
  key: ({ pub: p }) => (['teams', 'rules', 'over', 'done'].includes(p.phase) ? p.phase : `round:${p.round}`),
  slide,
  mount(el, c) {
    const p = c.pub;
    turning = null;
    if (p.phase === 'teams') {
      el.innerHTML = `<div class="intro meet"><div class="kicker">${banner()}</div><h1 class="title-l">Meet the teams</h1><div class="bh-teams"></div></div>`;
    } else if (p.phase === 'rules') {
      el.innerHTML = `<div class="intro">
        <h1 class="title-l">${banner()}</h1>
        <ol class="rules">
          <li>The wind took the letters. Put the phrase back together.</li>
          <li>Each turn is <b>two goes</b>: spin and call a consonant, or buy a vowel.</li>
          <li>Find some and you score for each one. <b>Solve it</b> for ${p.worth} more.</li>
          <li>Not your turn? <b>Jump in</b> once a phrase. Miss, and it costs ${JUMP_MISS}.</li>
          <li>A <b>gust</b> takes your letter points. A <b>tangle</b> ends your turn.</li>
          <li>In a <b>Flurry</b>, letters blow back by themselves and anyone can buzz.</li>
        </ol></div>`;
    } else if (p.phase === 'over' || p.phase === 'done') {
      const order = standing(p);
      const won = order.filter((t) => p.scores[t] === p.scores[order[0]]);
      el.innerHTML = `<div class="intro"><div class="intro-badge">🏆</div><h1 class="title-l">${won.length > 1 ? `It's a tie: ${listNames(won.map((t) => teamTag(p, t)))}!` : `${teamTag(p, won[0])} win!`}</h1>
        <div class="bh-teams">${order.map((t) => `<div class="bh-final"><strong style="color:${TEAM_COLORS[t]}">${p.scores[t]}</strong>${teamCard(c.players, p, t)}</div>`).join('')}</div></div>`;
    } else {
      el.innerHTML = `<div class="bh-screen ll-screen"><div class="ll-head"><span class="ll-cat">${esc(p.cat)}</span><span class="ll-worth"></span></div>
        <div class="ll-main">${p.flurry ? '' : vaneHtml(p.times)}<div class="ll-lines">${lineHtml(p.words)}</div></div>
        <div class="bh-status ll-status"></div>${p.flurry ? '' : '<div class="ll-letters"></div>'}<div class="bh-bar"></div></div>`;
      const arrow = el.querySelector<SVGElement>('.ll-arrow');
      if (arrow) arrow.style.transform = `rotate(${petalAngle(p.vane)}deg)`;
      el.dataset.spins = String(p.vane.spins);
    }
    host.update!(el, c);
  },
  update(el, c) {
    const p = c.pub;
    const P = c.players;
    if (['rules', 'over', 'done'].includes(p.phase)) return sounds(c);
    if (p.phase === 'teams') {
      sounds(c);
      put(el.querySelector('.bh-teams'), (p.teams as string[][]).map((_, t) => teamCard(P, p, t)).join(''));
      return;
    }
    if (el.dataset.spins !== String(p.vane.spins)) {
      // A new spin: turn the arrow, and hold everything else until it stops.
      el.dataset.spins = String(p.vane.spins);
      const arrow = el.querySelector<SVGElement>('.ll-arrow');
      if (arrow) {
        arrow.style.transform = `rotate(${petalAngle(p.vane)}deg)`;
        el.querySelectorAll('.ll-petal.on').forEach((x) => x.classList.remove('on'));
        put(el.querySelector('.ll-status'), `<h2>Round it goes…</h2>`);
        c.sfx.whoosh();
        const mine = (turning = { spins: p.vane.spins, until: Date.now() + SPIN_MS, latest: c });
        setTimeout(() => {
          if (turning !== mine || !el.isConnected) return;
          turning = null;
          host.update!(el, mine.latest);
        }, SPIN_MS);
        return;
      }
    }
    if (turning) {
      turning.latest = c;
      // Until it has stopped, unless the game has moved on without it.
      if (['letter', 'oops'].includes(p.phase)) return;
      turning = null;
    }
    sounds(c);
    pegUp(el, p.words);
    el.querySelectorAll<HTMLElement>('.ll-petal').forEach((x) => x.classList.toggle('on', ['letter', 'oops'].includes(p.phase) && Number(x.dataset.i) === p.vane.at));
    el.querySelector('.ll-screen')!.classList.toggle('told', p.phase === 'reveal');
    put(el.querySelector('.ll-worth'), p.phase === 'reveal' ? '' : `${p.last ? 'Double points! ' : ''}Solve it for <b>${p.worth}</b>`);
    put(el.querySelector('.ll-status'), statusHtml(P, p));
    put(el.querySelector('.ll-letters'), lettersHtml(p));
    put(el.querySelector('.bh-bar'), teamBar(P, p));
  },
};

// ---- The host's phone --------------------------------------------------------------
const key = (kind: string, l: string, pub: any): PadButton => ({ id: `${kind}:${l}`, label: l, disabled: pub.called.includes(l) });

const pad: GameViews['pad'] = ({ pub: p, priv: h, players: P }): Pad => {
  const secret = h.answer ? { text: h.answer, note: p.cat } : undefined;
  const undo = h.undo;
  const up = who(P, p.picker)?.name ?? 'Somebody';
  const buzzers = (title: string) => (p.canBuzz.length ? [{ title, cols: p.canBuzz.length > 2 ? 2 : p.canBuzz.length, small: true, buttons: (p.canBuzz as number[]).map((t) => ({ id: `buzz:${t}`, label: nameT(p, t), color: TEAM_COLORS[t] })) }] : []);
  switch (p.phase) {
    case 'teams': {
      const counts = Array.from({ length: p.teamLimit - 1 }, (_, i) => i + 2).filter((n) => n !== p.teams.length);
      return {
        title: 'Announce the teams',
        tip: p.crews ? 'The teams the captains drafted.' : p.fixed ? 'One phone per team.' : 'To choose who plays together, use 👥 to move people.',
        groups: p.fixed
          ? []
          : [
              { cols: 1, buttons: [{ id: 'shuffle', label: '🔀 Shuffle teams' }] },
              ...(counts.length ? [{ cols: counts.length, small: true, buttons: counts.map((n) => ({ id: `teams:${n}`, label: `${n} teams` })) }] : []),
            ],
        next: 'Show the rules',
      };
    }
    case 'rules':
      return { title: 'Go through the rules', tip: 'You see every phrase here, and nobody else does. When someone solves, they have to say the whole thing.', next: 'Start the game' };
    case 'flurry':
      return {
        title: `Flurry, worth ${p.worth}`,
        secret,
        tip: 'Blow in a letter every few seconds until somebody buzzes.',
        groups: [...buzzers('No phone? Tap the first team to shout'), { cols: 1, small: true, buttons: [{ id: 'giveup', label: 'Stumped? Show the phrase' }] }],
        next: 'Blow in a letter',
        undo,
      };
    case 'turn':
      return {
        title: `${nameT(p, p.control)}: ${goesLeft(p.goes)}`,
        secret,
        tip: `${up} can do this on ${p.standIn ? `${who(P, p.standIn)?.name}'s` : 'their'} phone, or call it out and you tap it here.`,
        groups: [
          {
            cols: 2,
            buttons: [
              { id: 'spin', label: '🌀 Spin', sub: p.noConsonants ? 'No consonants left' : undefined, tone: 'on', disabled: !p.goes || p.noConsonants },
              { id: 'solve', label: '💡 Solve' },
            ],
          },
          ...(p.goes ? [{ title: p.vowelPrice ? `Buy a vowel for ${p.vowelPrice}` : 'Vowels are free at zero', cols: 5, small: true, buttons: VOWELS.map((l) => key('vowel', l, p)) }] : []),
          ...buzzers('Another team jumps in'),
          { cols: 2, small: true, buttons: [{ id: 'pass', label: 'Pass the turn on' }, { id: 'giveup', label: 'Show the phrase' }] },
        ],
        undo,
      };
    case 'letter':
      return {
        title: `${up} calls a consonant`,
        secret,
        tip: `Let the arrow stop first. ${PETALS[p.vane.at] === 'magpie' ? 'It’s the magpie: the points come off the leaders.' : `It’s ${petalName(PETALS[p.vane.at], p.times)} a letter.`}`,
        groups: [{ cols: 7, small: true, buttons: CONSONANTS.map((l) => key('letter', l, p)) }, ...buzzers('Another team jumps in')],
        next: 'Nothing? Pass the turn on',
      };
    case 'oops':
      return { title: p.news.what === 'gust' ? '💨 A gust!' : '🪢 A tangle!', tip: `Let the arrow stop, then break it to ${nameT(p, p.control)}.`, next: `${nameT(p, (p.control + 1) % p.teams.length)} are up` };
    case 'answer':
      return {
        title: `${p.solver.key ? `${who(P, p.solver.key)?.name}, ` : ''}${nameT(p, p.solver.team)}: what's the phrase?`,
        secret,
        tip: p.solver.key ? 'It has to be the whole phrase, word for word.' : 'Tap who’s answering, so the points go to them too.',
        groups: [
          { cols: 3, small: true, buttons: (p.teams[p.solver.team] as string[]).map((k) => ({ id: `who:${k}`, label: who(P, k)?.name ?? 'Someone', tone: p.solver.key === k ? ('on' as const) : undefined })) },
          { cols: 2, buttons: [{ id: 'right', label: '✓ Right', tone: 'good' }, { id: 'wrong', label: '✗ Wrong', tone: 'bad' }] },
          { cols: 1, small: true, buttons: [{ id: 'reopen', label: 'Tapped by mistake? Go back' }] },
        ],
      };
    case 'reveal':
      return { title: p.won ? `${nameT(p, p.won.team)} got it` : 'Nobody got it', say: p.answer, next: p.last ? 'Announce the winner' : 'Next phrase', undo };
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

/** The phrase so far, small. */
const mini = (pub: any): string => `<div class="ll-mini" aria-hidden="true">${(pub.words as Array<Array<string | null>>).map((w) => `<span>${w.map((c) => `<i class="${c === null ? 'gone' : ''}">${c === null ? '' : esc(c)}</i>`).join('')}</span>`).join('')}</div>`;
const keys = (letters: string[], pub: any, kind: string): string => `<div class="ll-keys ${kind}">${letters.map((l) => `<button data-${kind}="${l}" ${pub.called.includes(l) ? 'disabled' : ''}>${l}</button>`).join('')}</div>`;

const phone: GameViews['phone'] = {
  key({ pub: p }) {
    return p.phase === 'teams' ? `teams:${JSON.stringify(p.teams)}` : `${p.step}:${p.picker}:${p.solver?.key}`;
  },
  mount(el, c: PhoneViewCtx) {
    const p = c.pub;
    const P = c.players;
    if (!c.priv || c.priv.team === null) return void (el.innerHTML = lookAtTv('Watch the letters', "You're in the audience. Keep the answer to yourself."));
    const t = c.priv.team as number;
    el.parentElement?.style.setProperty('--me', TEAM_COLORS[t]);
    const send = (data: Record<string, unknown>) => c.send({ ...data, step: p.step });
    const on = (sel: string, data: (b: HTMLElement) => Record<string, unknown>, how = 'click') =>
      el.querySelectorAll<HTMLElement>(sel).forEach((b) =>
        b.addEventListener(how, () => {
          buzz();
          send(data(b));
        }),
      );
    const mates = (p.teams[t] as string[]).filter((k) => k !== c.me.key);
    const mine = p.picker === c.me.key;
    switch (p.phase) {
      case 'teams':
      case 'rules':
        return void (el.innerHTML = `<div class="screen center"><p class="kicker">You're on${p.crews ? '' : ' team'}</p><h1 class="big bh-mine">${html(p, t)}</h1>
          <div class="bh-faces">${mates.map((k) => face(P, k, mates.length > 3 ? 52 : 80)).join('')}</div><p>with ${listNames(mates.map((k) => nameOf(P, k)))}</p></div>`);
      case 'flurry':
        if (p.jumped[t]) return void (el.innerHTML = lookAtTv("You've had your go", 'Now hope the others miss too.'));
        el.innerHTML = `<div class="screen bh-buzz"><p class="kicker">${esc(p.cat)}</p>${mini(p)}<button class="bh-buzzer">BUZZ</button><p class="center-t">Worth <b>${p.worth}</b> now</p></div>`;
        // Stays live after a tap: if the message got lost, tapping again just works.
        return on('.bh-buzzer', () => ({ t: 'buzz' }), 'pointerdown');
      case 'turn':
        if (mine) {
          el.innerHTML = `<div class="screen ll-turn"><p class="kicker center-t">Your turn · ${goesLeft(p.goes)}</p>${mini(p)}
            ${p.goes ? `<button class="btn primary huge" data-spin ${p.noConsonants ? 'disabled' : ''}>🌀 ${p.noConsonants ? 'Only vowels left' : 'Spin'}</button><p class="center-t">or buy a vowel${p.vowelPrice ? ` for <b>${p.vowelPrice}</b>` : ', free at zero'}</p>${keys(VOWELS, p, 'vowel')}` : ''}
            <button class="btn huge ${p.goes ? '' : 'primary'}" data-solve>💡 Solve it</button>${p.goes ? '' : '<button class="btn huge" data-pass>Pass</button>'}</div>`;
          on('[data-spin]', () => ({ t: 'spin' }));
          on('[data-vowel]', (b) => ({ t: 'vowel', l: b.dataset.vowel }));
          on('[data-solve]', () => ({ t: 'solve' }));
          return on('[data-pass]', () => ({ t: 'pass' }));
        }
        break;
      case 'letter':
        if (mine) {
          const petal = PETALS[p.vane.at];
          el.innerHTML = `<div class="screen ll-turn"><div class="ll-after"><p class="kicker center-t">${petal === 'magpie' ? 'Magpie! Points come off the leaders' : `${petalName(petal, p.times)} a letter`}</p>${mini(p)}<h1 class="big center-t">Call a consonant</h1>${keys(CONSONANTS, p, 'letter')}</div><div class="ll-wait"><h1 class="big">Round it goes…</h1></div></div>`;
          return on('[data-letter]', (b) => ({ t: 'letter', l: b.dataset.letter }));
        }
        break;
      case 'oops':
        return void (el.innerHTML = lookAtTv('Round it goes…', 'Watch the arrow.'));
      case 'answer':
        if (p.solver.key === c.me.key) return void (el.innerHTML = `<div class="screen center">${mini(p)}<h1 class="big">It's yours!</h1><p>Say the whole phrase out loud.</p></div>`);
        return void (el.innerHTML = p.solver.team === t ? lookAtTv(p.solver.key ? `Help ${who(P, p.solver.key)?.name}!` : 'Your team is up!', 'Say the whole phrase out loud.') : lookAtTv(`${nameT(p, p.solver.team)} think they know it`, p.flurry ? 'If they miss, you can still buzz.' : 'Fingers crossed.'));
      case 'reveal':
        return void (el.innerHTML = `<div class="screen center bh-told"><p class="kicker">${esc(p.cat)}</p><h1 class="big">${esc(p.answer)}</h1>${p.won?.team === t ? `<p class="bh-got t-good">+${p.won.points} for ${html(p, t)}</p>` : ''}</div>`);
      case 'over':
      case 'done': {
        const best = Math.max(...p.scores);
        const won = p.scores[t] === best;
        const tied = won && p.scores.filter((x: number) => x === best).length > 1;
        return void (el.innerHTML = `<div class="screen center ${won ? 'good-bg' : ''}"><div class="result-face">${won ? '🏆' : themed({ normal: '👏', christmas: '🎄', newyear: '🎉' })}</div><h1 class="big">${tied ? "It's a tie!" : won ? 'You win!' : 'Good game'}</h1><p>${html(p, t)} finished with ${p.scores[t]}.</p></div>`);
      }
    }
    // Somebody else is up, in the turn or letter phase.
    if (p.control === t) return void (el.innerHTML = lookAtTv(`Help ${who(P, p.picker)?.name ?? 'your partner'}!`, 'Next turn, it’s somebody else’s go at the vane.'));
    if (p.jumped[t]) return void (el.innerHTML = lookAtTv(`${nameT(p, p.control)} are up`, 'You’ve used your jump on this phrase.'));
    el.innerHTML = `<div class="screen bh-buzz"><p class="kicker">${html(p, p.control)} are up</p>${mini(p)}<button class="bh-buzzer ll-jump">Jump in!</button><p class="center-t">Only if you know it. Once a phrase, and a miss costs ${JUMP_MISS}.</p></div>`;
    on('.bh-buzzer', () => ({ t: 'buzz' }));
  },
};

const share: GameViews['share'] = ({ pub: p, priv, mine, players: P, send }) => {
  const seated = mine.filter((k) => priv(k)?.team != null);
  const teams = [...new Set(seated.map((k) => priv(k).team as number))].sort();
  if ((p.phase === 'turn' || p.phase === 'letter') && seated.includes(p.picker)) return { do: 'each', keys: [p.picker] };
  if (p.phase === 'answer' && seated.includes(p.solver.key)) return { do: 'as', key: p.solver.key };
  // Whoever on this phone may buzz: tap a name.
  const able = seated.filter((k) => p.canBuzz.includes(priv(k).team));
  if (able.length) {
    const many = teams.length > 1;
    return {
      do: 'own',
      html: `<div class="screen share-buzz">${mini(p)}<p class="kicker center-t">${p.flurry ? `Know it? Worth ${p.worth} now` : `Jump in? A miss costs ${JUMP_MISS}`}</p>
        <div class="share-buzzers" style="--cols:${able.length > 3 ? 2 : 1}${able.length > 8 ? ';font-size:.7em' : ''}">${able.map((k) => `<button data-k="${k}" style="${tc(priv(k).team)}">${nameOf(P, k)}${many ? `<small>${html(p, priv(k).team)}</small>` : ''}</button>`).join('')}</div></div>`,
      wire: (el) =>
        el.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) =>
          b.addEventListener('click', () => {
            buzz();
            send({ t: 'buzz', step: p.step }, [b.dataset.k!]);
          }),
        ),
    };
  }
  if (teams.length === 1) return { do: 'as', key: seated[0] };
  return p.phase === 'teams' ? { do: 'tv', title: 'Find your team', sub: 'The teams are on the TV.' } : { do: 'tv' };
};

/** A teammate's turn at the vane. Nothing secret about it. */
const lend: GameViews['lend'] = ({ pub: p, mine }) => ((p.phase === 'turn' || p.phase === 'letter') && mine.includes(p.standIn) && !mine.includes(p.picker) ? { to: p.picker, from: p.standIn, secret: false } : null);

export const looseViews: GameViews = { host, pad, phone, share, lend };
