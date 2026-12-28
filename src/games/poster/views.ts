import type { GameViews, HostViewCtx, Pad, PadButton, PhoneViewCtx } from '../../core/game';
import { color } from '../../ui/avatars';
import { DRAFT_COLORS } from '../../core/draft';
import { crewName } from '../../core/share';
import { listNames, lookAtTv, plural } from '../../ui/common';
import { clock } from '../../ui/components';
import { esc } from '../../ui/dom';
import { meet } from '../../ui/meet';
import { type Award, TEAM_DRAW_MS, type Topic } from './logic';

/** "Ann", "Ann and Bob", "Ann, Bob and Cy" (already escaped). */
const list = (names: string[]): string => listNames(names.map(esc));
const TEAM_COLORS = ['#ff6b6b', '#6cc8ff', '#5fd98f'];
/** Drafted teams keep their name and colour from the draft. */
const nameT = (p: any, t: number): string => p.crews?.[t] ?? crewName(t);
const tint = (p: any, t: number): string => (p.crews ? DRAFT_COLORS : TEAM_COLORS)[t];
/** The name inside a sentence. */
const theT = (p: any, t: number): string => (p.crews ? nameT(p, t) : `the ${nameT(p, t)}`);
/** Whoever scores: a team in a team game, or else a player. */
const scorer = (p: any, i: number): string => (p.teams ? nameT(p, i) : p.names[i]);
const drawer = (p: any): string => p.names[p.drawer] ?? '';
const nextUp = (p: any): string => p.names[p.nextDrawer];
/** The last drawer of a lap: the game may end after this turn. */
const lapEnds = (p: any): boolean => p.lapEnds;

// ---- TV ----------------------------------------------------------------------------
/** The teams, with this turn's artist picked out. */
function teamBoard(p: any): string {
  const drawing = ['pick', 'ready', 'draw', 'result'].includes(p.phase);
  return `<div class="pc-teams">${(p.teams as number[][])
    .map((team, t) => {
      const gained = p.phase === 'result' && p.last?.winner === t ? `<em>+${p.last.topic.pts}</em>` : '';
      return `<div class="pc-team ${drawing && t === p.drawTeam ? 'on' : ''}" style="--tc:${tint(p, t)}"><h2><span>${esc(nameT(p, t))}</span>${gained}<b>${p.scores[t]}</b></h2>
        <p>${team.map((i) => (drawing && i === p.drawer ? `<b>🖍️ ${esc(p.names[i])}</b>` : `<span>${esc(p.names[i])}</span>`)).join('')}</p></div>`;
    })
    .join('')}</div>`;
}

/** Highest score first, with shared places for ties. */
function board(p: any): string {
  if (p.teams) return teamBoard(p);
  const rows = (p.names as string[]).map((name, i) => ({ name, i, pts: p.scores[i] as number })).filter((r) => p.here.includes(r.i) || r.pts).sort((a, b) => b.pts - a.pts || a.i - b.i);
  const drawing = p.phase !== 'over' ? p.drawer : -1;
  const gained = (i: number) => (p.phase === 'result' && p.last?.winner != null && (i === p.last.winner || i === p.last.drawer) ? `<em>+${p.last.topic.pts}</em>` : '');
  return `<h2>Scoreboard</h2><ol>${rows
    .map(
      ({ name, i, pts }) =>
        `<li class="${i === drawing ? 'on' : ''}" style="--pc:${color(i)}"><span class="pl">${rows.findIndex((r) => r.pts === pts) + 1}</span><span class="nm">${i === drawing ? '🖍️ ' : ''}${esc(name)}</span>${gained(i)}<b>${pts}</b></li>`,
    )
    .join('')}</ol>`;
}

function sheet(c: HostViewCtx): string {
  const p = c.pub;
  const who = `<span class="pc-who" style="--pc:${color(p.drawer)}">${esc(drawer(p))}</span>`;
  const kicker = `<div class="kicker">Round ${p.turn + 1}${p.lastLap ? ' · Last time around' : ''}</div>`;
  const team = p.teams ? `<b class="pc-mark" style="--pc:${tint(p, p.drawTeam)}">${esc(nameT(p, p.drawTeam))}</b>` : '';
  if (p.phase === 'pick') return `${kicker}<h1>${who} is up${team ? ` for ${team}` : ''}</h1><p class="pc-say">Give them a clean bit of paper.</p><p>They're picking a secret topic on the phone. No peeking!</p>`;
  if (p.phase === 'ready') return `${kicker}<h1>${who} picked a ${p.hint.pts}-pointer</h1><p class="pc-say">Marker at the ready…</p>`;
  if (p.phase === 'draw')
    return `${kicker}<h2>${who} is drawing</h2>
      ${p.teams ? `<p class="pc-turn ${p.open ? 'steal' : ''}">${p.open ? 'Steal! Anyone can guess' : `Only ${team} can guess`}</p>` : ''}
      <div class="pc-clock">${p.timer ? '' : '<span class="pc-shout">Shout it out!</span>'}</div>
      <div class="pc-hint"><span>${esc(p.hint.kind)}</span><span>${plural(p.hint.words, 'word')}</span><span>${p.hint.pts} points</span></div>
      <p>No letters, no numbers, no talking.</p>`;
  if (p.phase === 'result') {
    const t = p.last.topic as Topic;
    return `${kicker}<p class="pc-was">It was</p><h1 class="pc-topic">${esc(t.text)}</h1>
      <p class="pc-say">${p.last.winner === null ? 'Nobody got it. Admire the art anyway.' : p.teams ? `${p.last.by != null ? `${esc(p.names[p.last.by])} ${p.last.winner === p.drawTeam ? 'got it' : 'stole it'} for ` : ''}${esc(p.last.by != null ? theT(p, p.last.winner) : nameT(p, p.last.winner))}${p.last.by != null ? '' : p.last.winner === p.drawTeam ? ' got it' : ' stole it'}! +${t.pts}` : `${esc(p.names[p.last.winner])} got it! +${t.pts} each for ${esc(p.names[p.last.winner])} and ${esc(p.names[p.last.drawer])}.`}</p>
      ${lapEnds(p) ? '' : `<p>Next at the poster board: <b>${esc(nextUp(p))}</b></p>`}`;
  }
  const top = Math.max(...p.scores);
  const won = (p.scores as number[]).map((_, i) => i).filter((i) => p.scores[i] === top).map((i) => scorer(p, i));
  // An award most of the table shares isn't worth showing.
  const award = (a: Award, title: string, one: string, many: string) => (a.n && a.names.length <= 3 ? `<div><small>${title}</small><b>${list(a.names)}</b><span>${plural(a.n, one, many)}</span></div>` : '');
  return `<p class="pc-was">${top ? (won.length > 1 ? "It's a tie!" : p.teams ? 'Tonight’s Pictionary champs' : 'Tonight’s Pictionary champ') : 'Final score'}</p>
    <h1>${top ? list(won) : 'Nobody scored. Stick to crosswords.'}</h1>
    ${top ? `<p class="pc-say">${top} points</p>` : ''}
    <div class="pc-awards">${award(p.awards.drew, 'Best artist', 'drawing guessed', 'drawings guessed')}${award(p.awards.guessed, 'Best guesser', 'right answer', 'right answers')}</div>`;
}

/** The big clock on the TV. Stops by itself once its screen is gone. */
function runClock(box: HTMLElement, endsAt: number): void {
  const draw = () => {
    const left = Math.max(0, endsAt - Date.now());
    box.textContent = clock(left);
    box.classList.toggle('urgent', left <= 10_000);
    if (!box.isConnected) clearInterval(id);
  };
  const id = setInterval(draw, 200);
  draw();
}

// ---- Phone ---------------------------------------------------------------------------
function rules(p: any): string {
  const how = p.teams
    ? `<li>Their team guesses alone for <b>${TEAM_DRAW_MS / 1000} seconds</b>. Then any team can <b>steal</b>.</li><li>Whoever gets it first scores.</li>`
    : '<li>Everyone else shouts. The <b>first right answer</b> and the <b>artist</b> both score.</li>';
  return `<div class="intro"><h1 class="title-l">🖍️ Pictionary</h1><ol class="rules">
    <li>The artist secretly picks a topic worth <b>100</b>, <b>200</b> or <b>300</b>.</li>
    <li>They draw it on the poster board. No letters, no numbers, no talking.</li>${how}
    <li>The host hears you shout and decides who was first.</li></ol><p class="muted">You need: poster board and a marker.</p></div>`;
}

// ---- The host's phone ------------------------------------------------------------------
const pad: GameViews['pad'] = ({ pub: p, priv: h }): Pad => {
  const me = drawer(p);
  const topic = h.topic as Topic | null;
  const secret = topic ? { text: topic.text, note: `${topic.kind} · ${topic.pts} points` } : undefined;
  switch (p.phase) {
    case 'teams':
      return {
        title: p.teams ? 'Announce the teams' : 'Introduce the players',
        tip: p.crews ? 'The teams the captains drafted.' : undefined,
        groups: [{ cols: 1, buttons: [...(p.teams && !p.crews ? [{ id: 'shuffle', label: '🔀 Shuffle teams' }] : []), ...(h.canChoose ? [{ id: 'mode', label: p.teams ? 'Everyone for themselves instead' : 'Play in teams instead' }] : [])] }],
        next: 'Show the rules',
      };
    case 'rules':
      return { title: 'Go through the rules', tip: 'You see the topic, so you can tell who gets it first.', next: 'Start the game' };
    case 'pick':
      return {
        title: `${me} picks a topic`,
        tip: p.standIn ? `It's on ${p.names[p.seats.indexOf(p.standIn)]}'s phone, to pass to ${me}. Or pass them yours.` : `It's on ${me}'s phone. No phone? Pass them yours.`,
        peeks: [{ key: String(p.drawer), name: me, kicker: 'Pick one to draw. Keep it secret!', choices: ((h.choices ?? []) as Topic[]).map((t, i) => ({ id: `pick:${i}`, label: t.text, sub: `${t.kind} · ${t.pts} points` })) }],
        groups: [{ cols: 1, small: true, buttons: [{ id: 'skip', label: `Skip ${me}` }] }],
      };
    case 'ready':
      return { title: `Is ${me} ready to draw?`, secret, groups: [{ cols: 1, small: true, buttons: [{ id: 'back', label: 'Pick a different topic' }] }], next: 'Start the clock' };
    case 'draw': {
      // One tap says who got it, and so which team. Only the artist's own team until it's open to steals.
      const people = (team: number[], t: number | null) => team.filter((i) => i !== p.drawer).map((i) => ({ id: t === null ? `won:${i}` : `won:${t}:${i}`, label: p.names[i] as string, color: t === null ? undefined : tint(p, t) }));
      const sides = p.teams
        ? (p.teams as number[][]).map((team, t) => ({ title: nameT(p, t), cols: 3, small: true, buttons: people(team, t) })).filter((_, t) => t === p.drawTeam)
        : [{ cols: p.here.length > 4 ? 2 : 1, buttons: people(p.here, null) }];
      // Open to everyone, a column for each team keeps every name in reach without scrolling.
      const columns = ((p.teams ?? []) as number[][]).map((team, t) => people(team, t));
      const rows = Array.from({ length: Math.max(0, ...columns.map((c) => c.length)) }, (_, r) => columns.map((c): PadButton => c[r] ?? { id: '', label: '', tone: 'gap', disabled: true }));
      const steal = { cols: columns.length, small: true, buttons: [...columns.map((_, t): PadButton => ({ id: '', label: nameT(p, t), tone: 'head', color: tint(p, t), disabled: true })), ...rows.flat()] };
      return {
        title: !p.teams ? `${me} is drawing` : p.open ? 'Steal! Tap who got it first' : `Only ${theT(p, p.drawTeam)} can guess`,
        secret: p.teams && p.open && topic ? { text: topic.text } : secret,
        tip: p.teams && p.open ? undefined : 'Tap whoever gets it first.',
        groups: p.teams && p.open ? [steal] : sides,
        next: p.open ? 'Nobody got it' : 'Open it to steals',
      };
    }
    case 'result': {
      const w = p.last.winner;
      const mates = p.teams && w !== null ? (p.teams[w] as number[]).filter((i) => i !== p.last.drawer) : [];
      return { groups: mates.length ? [{ title: p.last.by == null ? 'Who got it? Tap their name' : 'Who got it', cols: 3, small: true, buttons: mates.map((i) => ({ id: `who:${i}`, label: p.names[i], tone: p.last.by === i ? ('on' as const) : undefined })) }] : [], title: w === null ? 'Nobody got it' : `${scorer(p, w)} got it! +${p.last.topic.pts}`, next: lapEnds(p) && p.lastLap ? 'Final scores' : lapEnds(p) ? 'Next' : `Next: ${nextUp(p)} draws`, undo: h.undo };
    }
    default:
      return { title: 'That’s the game!', next: 'Finish' };
  }
};

function mountPhone(el: HTMLElement, c: PhoneViewCtx): void {
  const p = c.pub;
  const topic = c.priv?.topic as Topic | null;
  const mine = p.seats[p.drawer] === c.me.key;
  if (p.phase === 'teams' && p.teams) {
    const i = p.seats.indexOf(c.me.key);
    const t = (p.teams as number[][]).findIndex((x) => x.includes(i));
    if (t >= 0) return void (el.innerHTML = lookAtTv(`You're with ${theT(p, t)}`, `With ${listNames(p.teams[t].filter((x: number) => x !== i).map((x: number) => p.names[x]))}`));
  }
  if (mine && p.phase === 'pick') {
    el.innerHTML = `<div class="screen pc-phone"><p class="kicker center-t">Pick one to draw. Keep it secret!</p>${((c.priv?.choices ?? []) as Topic[])
      .map((t, i) => `<button class="pc-choice l${i}" data-i="${i}"><small>${esc(t.kind)} · ${t.pts} points</small><b>${esc(t.text)}</b></button>`)
      .join('')}</div>`;
    el.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) => b.addEventListener('click', () => c.send({ t: 'choose', turn: p.turn, i: Number(b.dataset.i) })));
    return;
  }
  if (mine && topic && (p.phase === 'ready' || p.phase === 'draw')) {
    el.innerHTML = `<div class="screen center pc-phone"><div class="secret"><small>${esc(topic.kind)} · ${topic.pts} points</small><b>${esc(topic.text)}</b></div><p class="muted center-t">No letters, no numbers, no talking.</p></div>`;
    return;
  }
  if (p.phase === 'pick' || p.phase === 'ready') el.innerHTML = lookAtTv(`${drawer(p)} is up`, 'Get ready to shout.');
  else if (p.phase === 'draw') el.innerHTML = lookAtTv('Look at the paper!', 'Shout it out.');
  else el.innerHTML = lookAtTv();
}

/** On a shared phone, the artist gets it handed to them. */
const share: GameViews['share'] = ({ pub: p, mine }) => {
  const artist = p.seats[p.drawer];
  if (p.phase === 'pick' && mine.includes(artist)) return { do: 'pass', keys: [artist] };
  if (p.phase === 'ready' || p.phase === 'draw') return { do: 'tv', title: 'Look at the paper!', sub: 'Shout it out.' };
  return { do: 'tv', title: p.phase === 'teams' && p.teams ? 'Find your team' : undefined };
};

/** The captain's phone always offers to go to the artist, who may not have one. */
const lend: GameViews['lend'] = ({ pub: p, mine }) => {
  const artist = p.seats[p.drawer];
  return p.phase === 'pick' && mine.includes(p.standIn) && !mine.includes(artist) ? { to: artist, from: p.standIn, secret: true } : null;
};

export const posterViews: GameViews = {
  pad,
  share,
  lend,
  host: {
    key: (c) => `${c.pub.step}:${JSON.stringify([c.pub.teams, c.pub.here, c.pub.last?.by])}`,
    slide: ({ pub: p }) => {
      if (p.phase === 'teams' || p.phase === 'rules') return { id: p.phase, how: 'push' };
      if (p.phase === 'over') return { id: 'over', how: 'ribbon', label: 'Final scores' };
      const id = `${p.turn}:${p.phase}:${p.drawer}:${!!p.open}`;
      if (p.phase !== 'pick') return { id, how: 'write' };
      return p.turn ? { id, how: 'paper' } : { id, how: 'ribbon', label: 'Markers ready!' };
    },
    mount(el, c) {
      const p = c.pub;
      if (p.phase === 'pick') c.sfx.lock();
      else if (p.phase === 'result') p.last.winner === null ? c.sfx.bad() : c.sfx.good();
      else if (p.phase === 'over') c.sfx.fanfare();
      else c.sfx.whoosh();
      if (p.phase === 'teams') {
        const keys = (t: number[]) => t.map((i) => p.seats[i] as string);
        el.innerHTML = meet('🖍️ Pictionary', c.players, p.teams ? (p.teams as number[][]).map((t, i) => ({ name: nameT(p, i), color: tint(p, i), keys: keys(t) })) : [{ color: TEAM_COLORS[0], keys: (p.here as number[]).map((i) => p.seats[i]) }]);
        return;
      }
      if (p.phase === 'rules') return void (el.innerHTML = rules(p));
      el.innerHTML = `<div class="pc-tv ${p.phase}"><section class="pc-sheet">${sheet(c)}</section><aside class="pc-board">${board(p)}</aside></div>`;
      const box = el.querySelector<HTMLElement>('.pc-clock');
      if (box && p.timer) runClock(box, p.timer.endsAt);
    },
  },
  phone: {
    key: (c) => `${c.me.key}:${c.pub.step}:${c.pub.phase === 'teams' ? JSON.stringify(c.pub.teams) : ''}`,
    mount: mountPhone,
  },
};
