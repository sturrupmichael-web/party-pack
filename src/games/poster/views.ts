import type { GameViews, HostViewCtx, PhoneViewCtx } from '../../core/game';
import { NAME_MAX } from '../../core/room';
import { color } from '../../ui/avatars';
import { CREW_NAMES } from '../../core/share';
import { listNames, lookAtTv, plural } from '../../ui/common';
import { clock, pickList } from '../../ui/components';
import { esc } from '../../ui/dom';
import { type Award, MAX_NAMES, MAX_SOLO, MIN_NAMES, MIN_TEAM_NAMES, OPEN_AT, TEAM_DRAW_MS, type Topic } from './logic';

/** "Ann", "Ann and Bob", "Ann, Bob and Cy" (already escaped). */
const list = (names: string[]): string => listNames(names.map(esc));
const TEAM_COLORS = ['#ff6b6b', '#6cc8ff', '#5fd98f'];
/** Whoever scores: a team in a team game, or else a player. */
const scorer = (p: any, i: number): string => (p.teams ? CREW_NAMES[i] : p.names[i]);
const drawer = (p: any): string => p.names[p.drawer] ?? '';
const nextUp = (p: any): string => p.names[p.nextDrawer];
/** The last drawer of a lap: the game may end after this turn. */
const lapEnds = (p: any): boolean => p.lapEnds;

// ---- TV ----------------------------------------------------------------------------
/** The teams, with this turn's artist picked out. */
function teamBoard(p: any): string {
  const drawing = ['pick', 'ready', 'draw', 'call', 'result'].includes(p.phase);
  return `<div class="pc-teams">${(p.teams as number[][])
    .map((team, t) => {
      const gained = p.phase === 'result' && p.last?.winner === t ? `<em>+${p.last.topic.pts}</em>` : '';
      return `<div class="pc-team ${drawing && t === p.drawTeam ? 'on' : ''}" style="--tc:${TEAM_COLORS[t]}"><h2><span>${CREW_NAMES[t]}</span>${gained}<b>${p.phase === 'teams' ? '' : p.scores[t]}</b></h2>
        <p>${team.map((i) => (drawing && i === p.drawer ? `<b>🖍️ ${esc(p.names[i])}</b>` : `<span>${esc(p.names[i])}</span>`)).join('')}</p></div>`;
    })
    .join('')}</div>`;
}

/** Highest score first, with shared places for ties. */
function board(p: any): string {
  if (p.teams) return teamBoard(p);
  const rows = (p.names as string[]).map((name, i) => ({ name, i, pts: p.scores[i] as number })).sort((a, b) => b.pts - a.pts || a.i - b.i);
  const drawing = p.phase !== 'names' && p.phase !== 'final' ? p.drawer : -1;
  const gained = (i: number) => (p.phase === 'result' && p.last?.winner != null && (i === p.last.winner || i === p.last.drawer) ? `<em>+${p.last.topic.pts}</em>` : '');
  return `<h2>Scoreboard</h2><ol>${rows
    .map(
      ({ name, i, pts }) =>
        `<li class="${i === drawing ? 'on' : ''}" style="--pc:${color(i)}"><span class="pl">${rows.findIndex((r) => r.pts === pts) + 1}</span><span class="nm">${i === drawing ? '🖍️ ' : ''}${esc(name)}</span>${gained(i)}<b>${pts}</b></li>`,
    )
    .join('')}</ol>`;
}

function namesList(p: any): string {
  return (p.names as string[]).map((n, i) => `<li style="--pc:${color(i)}">${esc(n)}</li>`).join('');
}

function sheet(c: HostViewCtx): string {
  const p = c.pub;
  const who = `<span class="pc-who" style="--pc:${color(p.drawer)}">${esc(drawer(p))}</span>`;
  const kicker = `<div class="kicker">Round ${p.turn + 1}${p.lastLap ? ' · Last time around' : ''}</div>`;
  if (p.phase === 'names') {
    const owner = c.players.find((x) => x.key === p.phone)?.name ?? 'the first player';
    return `<h1>Pictionary</h1>
      <ol class="pc-rules"><li>Pass the phone to whoever is drawing. They secretly pick a topic worth <b>100</b>, <b>200</b> or <b>300</b>.</li><li>They draw it on the poster board. No letters, no numbers, no talking.</li><li>Everyone else shouts. The <b>first right answer</b> and the <b>artist</b> both score.</li></ol>
      <p class="pc-kit">You need: poster board, a marker, and ${esc(owner)}'s phone.</p>
      <p class="pc-say">Type everyone's names on ${esc(owner)}'s phone.</p>`;
  }
  const team = p.teams ? `<b class="pc-mark" style="--pc:${TEAM_COLORS[p.drawTeam]}">${CREW_NAMES[p.drawTeam]}</b>` : '';
  if (p.phase === 'teams') {
    const secs = TEAM_DRAW_MS / 1000;
    return `<h1>Pictionary</h1>
      <ol class="pc-rules"><li>Teams take turns to send up an artist, who secretly picks a topic worth <b>100</b>, <b>200</b> or <b>300</b>.</li><li>They draw it on the poster board. No letters, no numbers, no talking.</li><li>For the first <b>${secs * OPEN_AT} seconds</b>, only the artist's team may guess.</li><li>Then it's a <b>steal</b>: any team can shout it. Whoever gets it scores.</li></ol>
      <p class="pc-say">Find your team!</p>`;
  }
  if (p.phase === 'pick') return `${kicker}<h1>${who} is up${team ? ` for ${team}` : ''}</h1><p class="pc-say">Give them the phone and a clean bit of paper.</p><p>They're picking a topic. No peeking at the phone!</p>`;
  if (p.phase === 'ready') return `${kicker}<h1>${who} picked a ${p.hint.pts}-pointer</h1><p class="pc-say">Marker at the ready…</p>`;
  if (p.phase === 'draw')
    return `${kicker}<h2>${who} is drawing</h2>
      ${p.teams ? `<p class="pc-turn ${p.open ? 'steal' : ''}">${!p.timer ? `${team} first, then anyone` : p.open ? 'Steal! Anyone can guess' : `Only ${team} can guess`}</p>` : ''}
      <div class="pc-clock">${p.timer ? '' : '<span class="pc-shout">Shout it out!</span>'}</div>
      <div class="pc-hint"><span>${esc(p.hint.kind)}</span><span>${plural(p.hint.words, 'word')}</span><span>${p.hint.pts} points</span></div>
      <p>No letters, no numbers, no talking.</p>`;
  if (p.phase === 'call') return `${kicker}<h1>Marker down!</h1><p class="pc-say">Did anyone get it?</p><p>${who} has the final say.</p>`;
  if (p.phase === 'result') {
    const t = p.last.topic as Topic;
    return `${kicker}<p class="pc-was">It was</p><h1 class="pc-topic">${esc(t.text)}</h1>
      <p class="pc-say">${p.last.winner === null ? 'Nobody got it. Admire the art anyway.' : p.teams ? `${CREW_NAMES[p.last.winner]} ${p.last.winner === p.drawTeam ? 'got it' : 'stole it'}! +${t.pts}` : `${esc(p.names[p.last.winner])} got it! +${t.pts} each for ${esc(p.names[p.last.winner])} and ${esc(p.names[p.last.drawer])}.`}</p>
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
/**
 * The phone gets handed around and lies on the table while someone draws, so stop it
 * locking itself (only its owner could unlock it). Browsers drop the lock when the page
 * is hidden, so ask again on every screen and whenever the page comes back.
 */
let lock: WakeLockSentinel | null = null;
let watching = false;
function stayAwake(): void {
  const ask = async () => {
    if (document.visibilityState !== 'visible' || (lock && !lock.released)) return;
    if (!document.querySelector('.pc-phone')) return;
    try {
      lock = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      /* not allowed (low power mode): the phone just locks as usual */
    }
  };
  void ask();
  if (watching) return;
  watching = true;
  document.addEventListener('visibilitychange', () => void ask());
  document.addEventListener('pointerdown', () => void ask());
  setInterval(() => {
    if (lock && !document.querySelector('.pc-phone')) {
      void lock.release().catch(() => {});
      lock = null;
    }
  }, 5000);
}

function drawNames(el: HTMLElement, c: PhoneViewCtx): void {
  const names = c.pub.names as string[];
  const box = el.querySelector<HTMLElement>('.pc-names')!;
  box.innerHTML = names.map((n, i) => `<button type="button" data-n="${esc(n)}" style="--pc:${color(i)}" aria-label="Remove ${esc(n)}"><span>${esc(n)}</span><i>✕</i></button>`).join('');
  box.querySelectorAll<HTMLButtonElement>('[data-n]').forEach((b) => b.addEventListener('click', () => c.send({ t: 'remove', name: b.dataset.n })));
  const go = el.querySelector<HTMLButtonElement>('[data-go]')!;
  go.disabled = names.length < MIN_NAMES;
  const choice = el.querySelector<HTMLButtonElement>('[data-teams]')!;
  // Too few for teams, or too many for anything else: nothing to choose.
  choice.classList.toggle('hidden', names.length < MIN_TEAM_NAMES || names.length > MAX_SOLO);
  choice.setAttribute('aria-checked', String(c.pub.byTeams));
  choice.onclick = () => c.send({ t: 'teams', on: !c.pub.byTeams });
  el.querySelector('.pc-tip')!.textContent = names.length > MAX_SOLO ? 'With this many, you play in teams.' : 'Only this phone is needed. Tap a name to take it off.';
  go.textContent = names.length < MIN_NAMES ? `Add ${plural(MIN_NAMES - names.length, 'more name')}` : c.pub.byTeams ? `Deal ${names.length} players into teams` : `Start with ${names.length} players`;
  const full = names.length >= MAX_NAMES;
  el.querySelector<HTMLInputElement>('.tin')!.disabled = full;
  el.querySelector<HTMLInputElement>('.tin')!.placeholder = full ? "That's everyone!" : 'Name';
}

function mountNames(el: HTMLElement, c: PhoneViewCtx): void {
  el.innerHTML = `<div class="screen pc-phone">
    <p class="kicker">Add names in seating order</p>
    <form class="pc-add"><input class="tin" maxlength="${NAME_MAX}" autocomplete="off" autocorrect="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" /><button class="btn primary">Add</button></form>
    <div class="pc-names"></div>
    <p class="muted pc-tip">Only this phone is needed. Tap a name to take it off.</p>
    <button class="switch hidden" role="switch" data-teams>Play in teams<i></i></button>
    <button class="btn primary huge" data-go></button>
  </div>`;
  const input = el.querySelector<HTMLInputElement>('.tin')!;
  el.querySelector('form')!.addEventListener('submit', (e) => {
    e.preventDefault();
    if (input.value.trim()) c.send({ t: 'add', name: input.value });
    input.value = '';
    input.focus();
  });
  el.querySelector('[data-go]')!.addEventListener('click', () => c.send({ t: 'begin' }));
  drawNames(el, c);
}

function mountPick(el: HTMLElement, c: PhoneViewCtx, send: (d: object) => void): void {
  const me = esc(drawer(c.pub));
  // The topics stay hidden until the phone has changed hands.
  el.innerHTML = `<div class="screen pc-phone"><p class="kicker center-t">Pass the phone to</p><button class="card-btn"><span class="big">${me}</span><span class="muted">Only ${me} should see what's next.</span><span class="btn primary">I'm ${me}, show my topics</span></button></div>`;
  el.querySelector('button')!.addEventListener('click', () => {
    const choices = (c.priv?.choices ?? []) as Topic[];
    el.innerHTML = `<div class="screen pc-phone"><p class="kicker center-t">Pick one to draw. Keep it secret!</p>${choices
      .map((t, i) => `<button class="pc-choice l${i}" data-i="${i}"><small>${esc(t.kind)} · ${t.pts} points</small><b>${esc(t.text)}</b></button>`)
      .join('')}</div>`;
    el.querySelectorAll<HTMLButtonElement>('[data-i]').forEach((b) => b.addEventListener('click', () => send({ t: 'choose', i: Number(b.dataset.i) })));
  });
}

/** Tap who got it. Used while drawing and after time runs out. */
function mountWho(el: HTMLElement, c: PhoneViewCtx, send: (d: object) => void): void {
  const p = c.pub;
  const names = p.names as string[];
  const items = p.teams
    ? CREW_NAMES.slice(0, p.teams.length).map((label, i) => ({ id: String(i), label: i === p.drawTeam ? `${label} (your team)` : label, icon: `<i class="pc-dot" style="--pc:${TEAM_COLORS[i]}"></i>`, disabled: !p.open && i !== p.drawTeam }))
    : names.map((label, i) => ({ id: String(i), label, icon: `<i class="pc-dot" style="--pc:${color(i)}"></i>` })).filter((x) => Number(x.id) !== p.drawer);
  const box = document.createElement('div');
  pickList(box, {
    title: p.phase === 'call' ? 'Did anyone get it?' : p.teams ? (p.open ? 'Tap the team that gets it' : 'Only your team can guess for now') : 'Tap whoever gets it first',
    items,
    cols: items.length > 3 ? 2 : 1,
    onPick: (id) => send({ t: 'won', i: Number(id) }),
  });
  const scr = box.firstElementChild as HTMLElement;
  scr.classList.add('pc-phone', 'pc-call');
  scr.insertAdjacentHTML('afterbegin', `<div class="secret"><small>${esc(drawer(p))}, draw this</small><b>${esc(c.priv?.topic?.text)}</b></div>`);
  if (p.phase === 'call' || !p.timer) {
    scr.insertAdjacentHTML('beforeend', '<button class="btn pc-none">Nobody got it</button>');
    scr.querySelector('.pc-none')!.addEventListener('click', () => send({ t: 'won', i: null }));
  }
  el.replaceChildren(scr);
}

function mountPhone(el: HTMLElement, c: PhoneViewCtx): void {
  const p = c.pub;
  if (c.me.key !== p.phone) {
    const owner = c.players.find((x) => x.key === p.phone)?.name ?? 'one';
    el.innerHTML = lookAtTv('Look at the paper!', `This game only uses ${owner}'s phone.`);
    return;
  }
  const send = (d: object) => c.send({ turn: p.turn, ...d });
  if (p.phase === 'names') mountNames(el, c);
  else if (p.phase === 'teams') {
    el.innerHTML = `<div class="screen center pc-phone"><h1 class="big">Teams are on the TV</h1><p class="muted">Find your people. The artist's own team guesses first, then anyone can steal.</p>
      <button class="btn big" data-t="shuffle">🔀 Shuffle teams</button><button class="btn primary huge" data-t="start">Start</button><button class="link" data-t="names">Change the names</button></div>`;
    el.querySelectorAll<HTMLButtonElement>('[data-t]').forEach((b) => b.addEventListener('click', () => c.send({ t: b.dataset.t })));
  } else if (p.phase === 'pick') mountPick(el, c, send);
  else if (p.phase === 'ready') {
    el.innerHTML = `<div class="screen pc-phone pc-ready"><div class="secret"><small>${esc(p.hint.kind)} · ${p.hint.pts} points</small><b>${esc(c.priv?.topic?.text)}</b></div>
      <p class="muted center-t">Get to the poster board. No letters, no numbers, no talking.</p>
      <button class="btn primary huge" data-go>Start the clock</button><button class="link" data-back>Pick a different one</button></div>`;
    el.querySelector('[data-go]')!.addEventListener('click', () => send({ t: 'go' }));
    el.querySelector('[data-back]')!.addEventListener('click', () => send({ t: 'back' }));
  } else if (p.phase === 'draw' || p.phase === 'call') mountWho(el, c, send);
  else if (p.phase === 'result') {
    const w = p.last.winner;
    const end = lapEnds(p) && p.lastLap;
    el.innerHTML = `<div class="screen center pc-phone"><h1 class="big">${w === null ? 'Nobody got it' : `${esc(scorer(p, w))} got it!`}</h1><p class="muted">${w === null ? 'No points this round.' : p.teams ? `+${p.last.topic.pts} for the team` : `+${p.last.topic.pts} each for ${esc(p.names[w])} and ${esc(drawer(p))}`}</p>
      <button class="btn primary huge" data-next>${end ? 'Final scores' : lapEnds(p) ? 'Next' : `Next: ${esc(nextUp(p))} draws`}</button><button class="link" data-fix>${p.teams ? 'Wrong team?' : 'Wrong person?'} Change it</button></div>`;
    el.querySelector('[data-next]')!.addEventListener('click', () => send({ t: 'next' }));
    el.querySelector('[data-fix]')!.addEventListener('click', () => send({ t: 'fix' }));
  } else {
    el.innerHTML = `<div class="screen center pc-phone"><h1 class="big">That's the game!</h1><p class="muted">The final scores stay on the TV until you tap this.</p><button class="btn primary huge" data-end>Back to the menu</button></div>`;
    el.querySelector('[data-end]')!.addEventListener('click', () => send({ t: 'finish' }));
  }
  stayAwake();
}

export const posterViews: GameViews = {
  host: {
    key: (c) => `${c.pub.turn}:${c.pub.phase}:${c.pub.open}:${c.pub.phase === 'teams' ? c.pub.teams : ''}`,
    mount(el, c) {
      const p = c.pub;
      if (p.phase === 'names' || p.phase === 'draw') c.sfx.whoosh();
      else if (p.phase === 'pick' || p.phase === 'teams') c.sfx.lock();
      else if (p.phase === 'result') p.last.winner === null ? c.sfx.bad() : c.sfx.good();
      else if (p.phase === 'final') c.sfx.fanfare();
      el.innerHTML = `<div class="pc-tv ${p.phase}"><section class="pc-sheet">${sheet(c)}</section><aside class="pc-board">${p.phase === 'names' ? `<h2>Players</h2><ol class="pc-in">${namesList(p)}</ol>` : board(p)}</aside></div>`;
      const box = el.querySelector<HTMLElement>('.pc-clock');
      if (box && p.timer) runClock(box, p.timer.endsAt);
    },
    update(el, c) {
      const box = el.querySelector('.pc-in');
      if (!box) return;
      const html = namesList(c.pub);
      if (box.children.length !== c.pub.names.length) c.sfx.join();
      box.innerHTML = html;
    },
  },
  phone: {
    key: (c) => `${c.pub.turn}:${c.pub.phase}:${c.pub.open}:${c.pub.phase === 'teams' ? c.pub.teams : ''}`,
    mount: mountPhone,
    update(el, c) {
      if (c.pub.phase === 'names' && el.querySelector('.pc-names')) drawNames(el, c);
    },
  },
};
