import type { GameViews, Pad, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar } from '../../ui/avatars';
import { listNames, lookAtTv, teamsTip } from '../../ui/common';
import { esc } from '../../ui/dom';
import { DOUBLE_ROUNDS, STRIKES, TEAM_NAMES, WIN_BONUS } from './logic';

export const TEAM_COLORS = ['#ffd166', '#ff6b6b'];
const who = (P: Player[], k: string | null | undefined) => P.find((p) => p.key === k);
const nameOf = (P: Player[], k: string | null | undefined) => esc(who(P, k)?.name ?? 'Someone');
const teamOf = (pub: any, k: string): 0 | 1 => (pub.teams[1].includes(k) ? 1 : 0);
const tag = (t: number) => `<b style="color:${TEAM_COLORS[t]}">Team ${TEAM_NAMES[t]}</b>`;
/** A player's name in their team's colour. */
const teamName = (P: Player[], pub: any, k: string) => `<b style="color:${TEAM_COLORS[teamOf(pub, k)]}">${nameOf(P, k)}</b>`;

// ---- TV --------------------------------------------------------------------------

function panel(P: Player[], pub: any, t: 0 | 1): string {
  const busy = ['race', 'face', 'turn', 'steal'].includes(pub.phase);
  const members = (pub.teams[t] as string[])
    .map((k) => who(P, k))
    .filter((p): p is Player => !!p)
    .map((p) => `<li class="${busy && pub.up.includes(p.key) ? 'up' : ''} ${p.connected ? '' : 'away'}">${avatar(p.look, 52)}<span>${esc(p.name)}</span></li>`)
    .join('');
  const active = busy && (pub.up as string[]).some((k) => pub.teams[t].includes(k));
  return `<div class="mj-team ${active ? 'active' : ''}" style="--tc:${TEAM_COLORS[t]}"><h2>${TEAM_NAMES[t]}</h2><div class="mj-score">${pub.scores[t]}</div><ul>${members}</ul></div>`;
}

function tile(P: Player[], pub: any, i: number, fresh: boolean): string {
  const a = pub.board[i];
  if (!a) return `<div class="mj-tile"><i>${i + 1}</i></div>`;
  return `<div class="mj-tile open ${a.found ? 'found' : 'missed'} ${fresh ? 'flip' : ''}" style="--tc:${a.by ? TEAM_COLORS[teamOf(pub, a.by)] : 'var(--line)'}"><span>${esc(a.text)}</span><b>${a.value}</b></div>`;
}

/** The line under the board: whose go it is, or what just happened. */
function status(P: Player[], pub: any): string {
  const t = pub.tries[0];
  switch (pub.phase) {
    case 'race': {
      const line = (pub.up as string[]).map((k) => teamName(P, pub, k)).join(' <small>vs</small> ');
      return `🏁 ${line}<small>${pub.races > 1 ? 'Nobody hit the board, so new racers. ' : ''}Buzz first, then say your answer out loud!</small>`;
    }
    case 'face':
      return `🔔 ${teamName(P, pub, pub.up[0])}${pub.tries.length ? `, ${t.hit === null ? 'can you hit the board?' : 'can you beat that?'}` : ' buzzed first!'}<small>Say it out loud.</small>`;
    case 'raceEnd': {
      const lines = (pub.tries as any[]).map((x) => `${teamName(P, pub, x.key)}: ${x.hit === null ? '✗' : `“${esc(pub.board[x.hit].text)}” is #${x.hit + 1}`}`).join(' · ');
      const out = pub.control === null ? 'Nobody hit the board. Next racers!' : pub.coinFlip ? `Coin flip: ${tag(pub.control)} plays the board` : `${tag(pub.control)} plays the board`;
      return `${out}<small>${lines}</small>`;
    }
    case 'turn':
      return `${teamName(P, pub, pub.up[0])}, you're up!<small>Say it out loud. ${pub.strikes ? `${STRIKES - pub.strikes} more ${STRIKES - pub.strikes === 1 ? 'miss' : 'misses'} and they can steal.` : 'No helping!'}</small>`;
    case 'turnEnd':
    case 'stealEnd': {
      const steal = pub.phase === 'stealEnd';
      if (t.hit !== null) return `<span class="t-good">“${esc(pub.board[t.hit].text)}” is on the board!</span><small>${steal ? `Stolen! ${tag(teamOf(pub, t.key))} takes the pot.` : `Nice one, ${nameOf(P, t.key)}.`}</small>`;
      return `<span class="t-bad">Not up there!</span><small>${steal ? `No steal. ${tag(pub.control)} keeps the pot.` : `Miss ${pub.strikes} of ${STRIKES}.`}</small>`;
    }
    case 'steal':
      return `🚨 ${tag(teamOf(pub, pub.up[0]))} can steal ${pub.bank}!<small>Huddle up. ${nameOf(P, pub.up[0])} says the one answer that counts.</small>`;
    case 'reveal':
      return `💬 ${esc(pub.talk)}<small>${tag(pub.last.team)} ${pub.last.stolen ? 'stole' : 'banked'} ${pub.last.pot} points.</small>`;
  }
  return '';
}

function strikes(pub: any): string {
  return Array.from({ length: STRIKES }, (_, i) => `<span class="${i < pub.strikes ? 'on' : ''}">✗</span>`).join('');
}

let last: { step: number; shown: boolean[]; sig: string } | null = null;

// ---- The host's phone --------------------------------------------------------------
function feudPad({ pub: p, priv: h, players: P }: Parameters<NonNullable<GameViews['pad']>>[0]): Pad {
  const name = (k: string) => `${who(P, k)?.name ?? 'Someone'} (${TEAM_NAMES[teamOf(p, k)]})`;
  /** The board, to tap what was said. Nobody else can see it. */
  const board = {
    title: h.judging ? 'Tap what they said' : 'Answers · only you see this',
    cols: 1,
    small: true,
    buttons: (h.answers as any[]).map((a, i) => ({ id: `hit:${i}`, label: `${a.shown ? '✓ ' : ''}${a.text}`, sub: `${a.value} points${a.also.length ? ` · also ${a.also.slice(0, 4).join(', ')}` : ''}`, disabled: !h.judging || a.shown, tone: a.shown ? ('good' as const) : undefined })),
  };
  const miss = { cols: 1, buttons: [{ id: 'miss', label: '✗ Not up there', tone: 'bad' as const }] };
  const say = p.question;
  switch (p.phase) {
    case 'teams':
      return { title: 'Announce the teams', tip: teamsTip(h.fixed ? 'One phone per team.' : undefined, (h.noPhone as number[]).map((t) => `Team ${TEAM_NAMES[t]}`)), groups: h.fixed ? [] : [{ cols: 1, buttons: [{ id: 'shuffle', label: '🔀 Shuffle teams' }] }], next: 'Show the rules' };
    case 'rules':
      return { title: 'Go through the rules', tip: 'They say answers out loud. You have the board here, and nobody else does.', next: 'Start the game' };
    case 'race':
      return { title: 'Call them up, then read it out', say, groups: [{ title: 'They buzz on their phones, or tap who was first', cols: 2, buttons: (p.up as string[]).map((k) => ({ id: `buzz:${k}`, label: who(P, k)?.name ?? '', color: TEAM_COLORS[teamOf(p, k)] })) }, board], next: 'Neither knows' };
    case 'face':
      return { title: `${name(p.up[0])}: what's your answer?`, say, groups: [board, miss], undo: h.undo };
    case 'turn':
      return { title: `${name(p.up[0])} is up. ${p.strikes} of ${STRIKES} misses`, say, groups: [board, miss] };
    case 'steal':
      return { title: `Steal! One answer from ${name(p.up[0])}`, say, groups: [board, miss] };
    case 'raceEnd':
      return { title: p.control === null ? 'Nobody hit the board' : `Team ${TEAM_NAMES[p.control]} plays`, groups: [board], next: p.control === null ? 'Next racers' : 'First player', undo: h.undo };
    case 'turnEnd': {
      const full = (h.answers as any[]).every((a) => a.shown);
      return { title: p.tries[0].hit === null ? `Miss ${p.strikes} of ${STRIKES}` : 'Up it goes!', groups: [board], next: full ? 'Finish the round' : p.strikes >= STRIKES ? 'Go for the steal' : 'Next player', undo: h.undo };
    }
    case 'stealEnd':
      return { title: p.tries[0].hit === null ? 'No steal' : 'Stolen!', groups: [board], next: 'Show the whole board', undo: h.undo };
    case 'reveal':
      return { title: 'Talk about it', say: p.talk, next: p.round + 1 >= p.rounds ? 'Announce the winner' : 'Next question' };
    default:
      return { title: 'That’s the game!', next: 'Finish' };
  }
}

// ---- Players' phones -----------------------------------------------------------------
const phone: GameViews['phone'] = {
  key: ({ pub: p }) => `${p.step}:${p.phase === 'teams' ? p.teams : ''}`,
  mount(el, c: PhoneViewCtx) {
    const p = c.pub;
    const P = c.players;
    const t = (c.priv?.team ?? null) as 0 | 1 | null;
    const up = !!c.priv?.up;
    if (t === null) return void (el.innerHTML = lookAtTv('Watch the teams battle', 'Shouting unhelpful answers is allowed.'));
    el.parentElement?.style.setProperty('--me', TEAM_COLORS[t]);
    const ask = `<p class="mj-ask">${esc(p.question ?? '')}</p>`;
    const names = (p.up as string[]).map((k) => who(P, k)?.name ?? 'Someone');
    const tv = (title: string, sub = '') => void (el.innerHTML = lookAtTv(title, sub));
    const speak = (title: string, sub: string) => void (el.innerHTML = `<div class="screen center">${ask}<h1 class="big">${esc(title)}</h1><p class="muted">${esc(sub)}</p></div>`);
    switch (p.phase) {
      case 'teams':
      case 'rules':
        return tv(`You're on Team ${TEAM_NAMES[t]}`, `With ${listNames((p.teams[t] as string[]).filter((k) => k !== c.me.key).map((k) => who(P, k)?.name ?? ''))}`);
      case 'race':
        el.innerHTML = `<div class="screen bh-buzz">${ask}<p class="kicker center-t">${p.racers[t] === c.me.key ? 'You’re up!' : `${nameOf(P, p.racers[t])} is up. Buzz for them!`}</p><button class="bh-buzzer">BUZZ</button></div>`;
        // Stays live after a tap: if the message got lost, tapping again just works.
        el.querySelector('.bh-buzzer')!.addEventListener('pointerdown', () => c.send({ t: 'buzz', step: p.step }));
        return;
      case 'face':
        return up ? speak(p.tries.length ? 'Your turn!' : 'You buzzed first!', 'Say your answer out loud.') : tv(`${names[0]} is answering`, 'No helping!');
      case 'raceEnd':
        return tv(p.control === null ? 'Racing again!' : p.control === t ? 'Your team plays the board!' : `Team ${TEAM_NAMES[p.control]} plays the board`);
      case 'turn':
        return up ? speak("You're up!", 'Say your answer out loud.') : tv(`${names[0]} is up`, p.control === t ? 'Think of yours. You could be next!' : 'Think up a steal in case they miss three.');
      case 'steal':
        return up ? speak(`Steal ${p.bank}!`, 'Ask your team, then say one answer out loud.') : teamOf(p, p.up[0]) === t ? speak(`Help ${names[0]} steal ${p.bank}`, 'Whisper your ideas.') : tv(`${names[0]} is trying to steal`, 'Fingers crossed they miss.');
      case 'turnEnd':
      case 'stealEnd': {
        const hit = p.tries[0].hit !== null;
        const mine = teamOf(p, p.tries[0].key) === t;
        return void (el.innerHTML = `<div class="screen center ${hit === mine ? 'good-bg' : 'bad-bg'}"><div class="result-face">${hit ? '✅' : '❌'}</div><h1 class="big">${hit ? "It's on the board!" : 'Not up there!'}</h1><p>Look at the TV!</p></div>`);
      }
      case 'reveal': {
        const won = p.last.team === t;
        return void (el.innerHTML = `<div class="screen center ${won ? 'good-bg' : ''}"><h1 class="big">${won ? `+${p.last.pot} for your team!` : `Team ${TEAM_NAMES[p.last.team]} got ${p.last.pot}`}</h1><div class="secret mj-talk"><small>Talk about it</small><b>${esc(p.talk)}</b></div></div>`);
      }
      case 'over': {
        const won = p.winner === t;
        const face = p.winner === null ? '🤝' : won ? '🏆' : '😵';
        return void (el.innerHTML = `<div class="screen center ${p.winner === null ? '' : won ? 'good-bg' : 'bad-bg'}"><div class="result-face">${face}</div><h1 class="big">${p.winner === null ? "It's a tie!" : won ? 'Your team rules!' : `Team ${TEAM_NAMES[p.winner]} wins`}</h1><p class="muted">${p.scores[t]} to ${p.scores[1 - t]}</p></div>`);
      }
    }
    el.innerHTML = lookAtTv();
  },
};

export const majorityViews: GameViews = {
  host: {
    key: (c) => (c.pub.phase === 'teams' ? `teams:${c.pub.teams}` : ['over', 'rules'].includes(c.pub.phase) ? c.pub.phase : `r${c.pub.round}`),
    mount(el, c) {
      const p = c.pub;
      const P = c.players;
      if (p.phase === 'teams') {
        c.sfx.whoosh();
        el.innerHTML = `<div class="intro meet"><div class="kicker">📣 Family Feud</div><h1 class="title-l">Meet the teams</h1><div class="mj-intro">${panel(P, p, 0)}${panel(P, p, 1)}</div></div>`;
        return;
      }
      if (p.phase === 'rules') {
        c.sfx.whoosh();
        el.innerHTML = `<div class="intro">
          <h1 class="title-l">📣 Family Feud</h1>
          <ol class="rules">
            <li>One player from each team <b>buzzes</b> to name a popular answer. The better one takes the board.</li>
            <li>That team takes turns, <b>out loud</b>. After <b>three misses</b> the others get one try to <b>steal the pot</b>.</li>
            <li>${p.rounds} questions, and the last ${DOUBLE_ROUNDS} are worth <b>double</b>.</li>
          </ol>
          <p class="muted mj-note">The rankings are our own opinion, not a real survey. Arguing with them is half the game.</p>
        </div>`;
        return;
      }
      if (p.phase === 'over') {
        c.sfx.fanfare();
        el.innerHTML = `<div class="intro">
          <div class="intro-badge">${p.winner === null ? '🤝' : '🏆'}</div>
          <h1 class="title-l">${p.winner === null ? "It's a dead heat!" : `${tag(p.winner)} rules!`}</h1>
          <div class="mj-intro">${panel(P, p, 0)}${panel(P, p, 1)}</div>
          <p class="muted">Everyone on a team gets its points${p.winner === null ? '' : `, and the winners get ${WIN_BONUS} extra`}.</p>
        </div>`;
        return;
      }
      c.sfx.whoosh();
      last = null;
      el.innerHTML = `<div class="mj-screen">
        <div class="mj-side" data-team="0"></div>
        <div class="mj-mid">
          <div class="kicker">Question ${p.round + 1} of ${p.rounds}${p.double ? ' · <b class="t-good">Double points</b>' : ''}</div>
          <h1 class="mj-q">${esc(p.question)}</h1>
          <div class="mj-board"></div>
          <div class="mj-row"><div class="mj-strikes"></div><div class="mj-pot"></div></div>
          <div class="mj-status"></div>
        </div>
        <div class="mj-side" data-team="1"></div>
      </div>`;
      majorityViews.host.update!(el, c);
    },
    update(el, c) {
      const p = c.pub;
      const P = c.players;
      if (['teams', 'rules', 'over'].includes(p.phase)) return;
      const sig = JSON.stringify([p.step, p.up, P.map((x) => [x.name, x.look, x.connected])]);
      if (last?.sig === sig) return;
      const prev = last;
      const shown = (p.board as unknown[]).map((b) => !!b);
      last = { step: p.step, shown, sig };
      el.querySelectorAll<HTMLElement>('.mj-side').forEach((s) => (s.innerHTML = panel(P, p, Number(s.dataset.team) as 0 | 1)));
      el.querySelector('.mj-status')!.innerHTML = status(P, p);
      if (prev?.step === p.step) return;
      el.querySelector('.mj-board')!.innerHTML = shown.map((_, i) => tile(P, p, i, shown[i] && !!prev && !prev.shown[i])).join('');
      el.querySelector('.mj-strikes')!.innerHTML = strikes(p);
      el.querySelector('.mj-pot')!.innerHTML = `Pot <b>${p.bank}</b>`;
      const tries = p.tries as any[];
      if (p.phase === 'raceEnd' || p.phase === 'turnEnd' || p.phase === 'stealEnd' || (p.phase === 'face' && tries.length)) {
        // In a race only the answer just given matters.
        if (tries[tries.length - 1].hit !== null) c.sfx.good();
        else c.sfx.buzzer();
      } else if (p.phase === 'face') c.sfx.join();
      else if (p.phase === 'steal' || p.phase === 'reveal') c.sfx.reveal();
    },
  },
  pad: feudPad,
  phone,
  share({ pub: p, priv, mine, players: P, send }) {
    const seated = mine.filter((k) => priv(k)?.team != null);
    // One button for each team on this phone, under the name of whoever is up. They may not be on this phone themselves.
    const teams = p.phase === 'race' ? [...new Set(seated.map((k) => priv(k).team as number))].sort() : [];
    if (teams.length)
      return {
        do: 'own',
        html: `<div class="screen share-buzz"><p class="mj-ask">${esc(p.question)}</p><p class="kicker center-t">${teams.length > 1 ? 'Tap whoever shouts first!' : 'Know it? Tap your name!'}</p>
          <div class="share-buzzers" style="--cols:1">${teams.map((t) => `<button data-k="${seated.find((k) => priv(k).team === t)}" style="--tc:${TEAM_COLORS[t]}">${nameOf(P, p.racers[t])}</button>`).join('')}</div></div>`,
        wire: (el) => el.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) => b.addEventListener('pointerdown', () => send({ t: 'buzz', step: p.step }, [b.dataset.k!]))),
      };
    if (seated.every((k) => priv(k).team === priv(seated[0]).team)) return { do: 'as', key: seated.find((k) => priv(k).up) ?? seated[0] };
    return { do: 'tv', title: p.phase === 'teams' ? 'Find your team' : undefined, sub: p.phase === 'reveal' ? p.talk : p.phase === 'teams' ? 'The teams are on the TV.' : '' };
  },
};
