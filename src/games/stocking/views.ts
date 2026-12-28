import type { GameViews, Pad, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar } from '../../ui/avatars';
import { listNames, lookAtTv, teamsTip } from '../../ui/common';
import { esc } from '../../ui/dom';
import { theme, themed } from '../../core/theme';
import { COAL_MAX, MAX_RACES, QUESTIONS, SCORE_SCALE, WIN_BONUS, stockingLogic, teamNames } from './logic';

export const TEAM_COLORS = ['#ff6b6b', '#5fd98f', '#74b9ff'];

/** What the answers hide in and what a miss earns: stockings and coal at Christmas. */
interface Words {
  icon: string;
  /** One badge for each team, for the winners. */
  faces: string[];
  /** "Red plays …" */
  play: string;
  gift: string;
  /** "Ann, …" */
  go: string;
  full: string;
  miss: string;
  misses: string;
  /** "A lump of coal for Team Nice." */
  missFor(team: string): string;
  hide: string;
  win: string;
  tie: string;
  most: [string, string];
  worst: [string, string];
  good: string;
  bad: string;
}
const WORDS: Record<'normal' | 'christmas' | 'newyear', Words> = {
  normal: {
    icon: '💬', faces: ['🏆', '🏆', '🏆'], play: 'the board', gift: "They're the furthest behind, so it goes to them.", go: 'give us an answer!', full: 'The board is clear!', miss: 'Strike', misses: 'strikes', missFor: (t) => `A strike for ${t}.`,
    hide: 'Five popular answers hide on the board.', win: 'the feud', tie: "It's a tie! The feud goes on.", most: ['💬', 'found the most answers'], worst: ['❌', 'got the most strikes'], good: '🎯', bad: '❌',
  },
  christmas: {
    icon: '🧦', faces: ['😈', '😇', '🥳'], play: 'the stockings', gift: "They're the furthest behind, so they get the gift.", go: 'fill a stocking!', full: 'Every stocking is full!', miss: 'Coal', misses: 'lumps of coal', missFor: (t) => `A lump of coal for ${t}.`,
    hide: 'Five stockings hide five popular answers.', win: 'Christmas', tie: "It's a Christmas truce!", most: ['🧦', 'filled the most stockings'], worst: ['🪨', 'earned the most coal'], good: '🎁', bad: '🪨',
  },
  newyear: {
    icon: '🎈', faces: ['🥂', '✨', '🌙'], play: 'the balloons', gift: "They're the furthest behind, so it goes to them.", go: 'pop a balloon!', full: 'Every balloon has popped!', miss: 'Strike', misses: 'strikes', missFor: (t) => `A strike for ${t}.`,
    hide: 'Five balloons hide five popular answers.', win: 'New Year’s', tie: "It's a tie! Everybody gets a midnight kiss.", most: ['🎈', 'popped the most balloons'], worst: ['💤', 'got the most strikes'], good: '🎉', bad: '💨',
  },
};
const w = (): Words => themed(WORDS);
const who = (P: Player[], k: string | null | undefined) => P.find((p) => p.key === k);
const rawName = (P: Player[], k: string | null | undefined) => who(P, k)?.name ?? 'Someone';
const nameOf = (P: Player[], k: string | null | undefined) => esc(rawName(P, k));
const inColor = (t: number, html: string) => `<b style="color:${TEAM_COLORS[t]}">${html}</b>`;
/** Short for a scoreboard, long for a sentence. Drafted teams have a name of their own, and those are plural. */
const short = (pub: any, t: number): string => pub.crews?.[t] ?? teamNames()[t];
const long = (pub: any, t: number): string => pub.crews?.[t] ?? `Team ${teamNames()[t]}`;
const verb = (pub: any, one: string, many: string): string => (pub.crews ? many : one);
const tag = (pub: any, t: number) => inColor(t, esc(long(pub, t)));

// ---- TV --------------------------------------------------------------------------

function panel(P: Player[], pub: any, t: number): string {
  const facing = pub.phase === 'read' || pub.phase === 'race';
  const up = facing ? pub.racers[t] : pub.up;
  const members = (pub.teams[t] as string[])
    .map((k) => who(P, k))
    .filter((p): p is Player => !!p)
    .map((p) => `<li class="${up === p.key ? 'up' : ''} ${p.connected ? '' : 'away'}">${avatar(p.look, 28)}<span>${esc(p.name)}</span></li>`)
    .join('');
  const racing = facing && !pub.tried.includes(t);
  const active = racing || (['face', 'turn', 'turnEnd', 'steal', 'stealEnd'].includes(pub.phase) && pub.turn === t);
  return `<div class="su-team ${active ? 'active' : ''}" style="--tc:${TEAM_COLORS[t]}"><h2 class="${pub.crews ? 'named' : ''}"><span>${esc(short(pub, t))}</span><b>${pub.scores[t]}</b></h2><ul>${members}</ul></div>`;
}
const panels = (P: Player[], pub: any) => (pub.teams as string[][]).map((_, t) => panel(P, pub, t)).join('');

const SOCK = `<svg viewBox="0 0 200 250" aria-hidden="true">
  <path class="leg" d="M58 50 H150 V148 Q150 164 140 176 L98 224 Q80 244 54 234 Q24 222 30 192 Q33 178 46 168 L58 156 Z"/>
  <path class="toe" d="M30 192 Q33 178 46 168 Q74 178 82 236 Q68 240 54 234 Q24 222 30 192 Z"/>
  <path class="toe" d="M150 128 V148 Q150 164 140 176 L128 190 Q112 160 150 128 Z"/>
  <path class="loop" d="M140 14 Q140 -4 152 -4 Q164 -4 160 16"/>
  <rect class="cuff" x="46" y="12" width="116" height="48" rx="16"/>
</svg>`;

const BALLOON = `<svg viewBox="0 0 200 250" aria-hidden="true">
  <path class="string" d="M100 196 Q84 214 100 230 T98 262"/>
  <path class="skin" d="M100 6 C150 6 180 44 180 90 C180 140 138 184 100 184 C62 184 20 140 20 90 C20 44 50 6 100 6 Z"/>
  <path class="skin" d="M100 182 L114 200 H86 Z"/>
  <path class="shine" d="M52 84 Q54 44 86 30"/>
</svg>`;
const BURST = `<svg viewBox="0 0 200 250" aria-hidden="true"><g class="burst">${Array.from({ length: 14 }, (_, i) => `<rect x="96" y="${i % 2 ? 12 : 2}" width="8" height="${i % 2 ? 26 : 38}" rx="4" transform="rotate(${(i * 360) / 14} 100 92)"/>`).join('')}</g><circle class="core" cx="100" cy="92" r="46"/></svg>`;

/** Long words need smaller type to fit on a gift tag. */
function tagSize(text: string): string {
  const longest = Math.max(...text.split(/[\s-]+/).map((w) => w.length));
  return longest > 10 || text.length > 26 ? 'small' : '';
}

function sock(pub: any, i: number, fresh: boolean): string {
  const a = pub.board[i];
  const art = themed({ normal: '', christmas: SOCK, newyear: a ? BURST : BALLOON });
  if (!a) return `<div class="su-sock" style="--i:${i}">${art}<b class="su-num">${i + 1}</b></div>`;
  return `<div class="su-sock ${a.by !== null ? 'full' : 'missed'} ${fresh ? 'fresh' : ''}" style="--tc:${a.by !== null ? TEAM_COLORS[a.by] : 'var(--line)'};--i:${i}">${art}<b class="su-num">${a.value}</b><div class="su-tag ${tagSize(a.text)}"><span>${esc(a.text)}</span></div></div>`;
}

/** The playing team's coal, and what the stockings found so far are worth. */
function tally(pub: any): string {
  const coal = Array.from({ length: COAL_MAX }, (_, i) => `<i class="${i < pub.coal ? 'on' : ''}">${theme() === 'christmas' ? '' : '✕'}</i>`).join('');
  return `<div class="su-coal">${coal}</div><div class="su-pot">Pot <b>${pub.pot}</b></div>`;
}

/** The line under the mantel: whose go it is, or what just happened. */
function status(P: Player[], pub: any): string {
  const t = pub.turn as number;
  const up = inColor(t, nameOf(P, pub.up));
  const hit = pub.guess?.hit ?? null;
  const team = pub.teams[t]?.length > 1 ? 'Whisper together, then say' : 'Say';
  switch (pub.phase) {
    case 'read':
      return `${(pub.racers as string[]).map((k, i) => inColor(i, nameOf(P, k))).join(' · ')}, step up!<small>Buzzers open when the host is done reading.</small>`;
    case 'race': {
      const left = (pub.racers as string[]).map((k, i) => ({ k, i })).filter((r) => !pub.tried.includes(r.i));
      return `${pub.guess ? '<span class="t-bad">Not in there!</span> ' : ''}🔔 Buzz! ${left.map((r) => inColor(r.i, nameOf(P, r.k))).join(' · ')}<small>${left.length > 1 ? 'First to buzz answers.' : 'Buzz in for a free shot.'} Get one right and your team plays.</small>`;
    }
    case 'face':
      return `${up} buzzed!<small>Say it out loud. No help from the team.</small>`;
    case 'raceEnd':
      if (pub.control === null) return `<span class="t-bad">Nobody got one!</span><small>Send up the next players.</small>`;
      return pub.gifted
        ? `Still nobody! ${tag(pub, pub.control)} ${verb(pub, 'plays', 'play')} ${w().play}.<small>${w().gift}</small>`
        : `<span class="t-good">“${esc(pub.board[hit!].text)}” is in there!</span><small>${tag(pub, pub.control)} ${verb(pub, 'plays', 'play')} ${w().play}.</small>`;
    case 'turn':
      return `${up}, ${w().go}<small>${team} it out loud. The other teams: plan your steal.</small>`;
    case 'turnEnd':
      if (hit !== null) return `<span class="t-good">“${esc(pub.board[hit].text)}” is in there!</span><small>${(pub.board as unknown[]).every(Boolean) ? w().full : `${pub.board[hit].value} more in the pot.`}</small>`;
      return `<span class="t-bad">Not in there!</span><small>${pub.coal >= COAL_MAX ? `That's ${COAL_MAX} ${w().misses}. Time to steal!` : w().missFor(tag(pub, t))}</small>`;
    case 'steal':
      return `🫳 ${up}, steal ${pub.pot ? `the ${pub.pot} points` : 'this one'}!<small>One guess for ${tag(pub, t)}. ${team} it out loud.</small>`;
    case 'stealEnd':
      if (hit !== null) return `<span class="t-good">“${esc(pub.board[hit].text)}” is in there!</span><small>${tag(pub, t)} ${verb(pub, 'steals', 'steal')} the pot!</small>`;
      return `<span class="t-bad">Not in there!</span><small>${pub.thieves.length ? `${tag(pub, pub.thieves[0])} ${verb(pub, 'gets', 'get')} a shot at it.` : `${tag(pub, pub.control)} ${verb(pub, 'keeps', 'keep')} the pot.`}</small>`;
  }
  const won = pub.won;
  return `💬 ${esc(pub.talk)}<small>${won.pot ? `${tag(pub, won.team)} ${won.stolen ? 'stole' : 'got'} ${won.pot} points.` : 'Nobody scored on that one.'}</small>`;
}

/** Whoever has the most of something, for the final screen. */
function most(P: Player[], counts: Record<string, number>): { names: string; n: number } | null {
  const n = Math.max(0, ...Object.values(counts));
  if (!n) return null;
  const names = Object.keys(counts).filter((k) => counts[k] === n).map((k) => nameOf(P, k));
  return { names: names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join(' and '), n };
}

let last: { step: number; shown: boolean[]; sig: string } | null = null;

const hostView: GameViews['host'] = {
  key: (c) => (c.pub.phase === 'teams' ? `teams:${c.pub.teams}` : ['over', 'rules'].includes(c.pub.phase) ? c.pub.phase : `r${c.pub.round}`),
  slide: ({ pub: p }) =>
    p.phase === 'teams' || p.phase === 'rules'
      ? { id: p.phase, how: 'push' }
      : p.phase === 'over'
        ? { id: 'over', how: 'ribbon', label: 'Final scores' }
        : { id: `r${p.round}`, how: 'ribbon', label: p.last ? 'Last question. Double points!' : `Question ${p.round + 1}` },
  mount(el, c) {
    const p = c.pub;
    const P = c.players;
    if (p.phase === 'teams') {
      c.sfx.whoosh();
      el.innerHTML = `<div class="su-tv intro meet"><div class="kicker">${w().icon} ${stockingLogic.title}</div><h1 class="title-l">Meet the teams</h1><div class="su-intro">${panels(P, p)}</div></div>`;
      return;
    }
    if (p.phase === 'rules') {
      c.sfx.whoosh();
      el.innerHTML = `<div class="su-tv intro">
        <h1 class="title-l">${w().icon} ${stockingLogic.title}</h1>
        <ol class="rules">
          <li>${w().hide} One player from each team <b>steps up</b>, and the first to <b>buzz</b> with a right one wins ${w().play}.</li>
          <li>That team takes turns, <b>out loud</b>, until it has <b>three ${w().misses}</b>.</li>
          <li>Then ${p.teams.length > 2 ? 'the other teams get <b>one guess each</b>, whoever is behind first' : 'the other team gets <b>one guess</b>'}. A right one <b>steals the pot</b>.</li>
          <li>The last question is worth <b>double</b>.</li>
        </ol>
        <p class="muted su-note">📺 ${QUESTIONS[theme()].every((q) => q.aired) ? "Every question was asked on the real show, and the points are the show's own." : 'Look for the TV: those questions were asked on the real show, with the show’s own points.'}</p>
      </div>`;
      return;
    }
    if (p.phase === 'over') {
      c.sfx.fanfare();
      const star = most(P, p.found);
      const coal = most(P, p.lumps);
      el.innerHTML = `<div class="su-tv intro">
        <div class="intro-badge">${p.winner === null ? '🤝' : w().faces[p.winner]}</div>
        <h1 class="title-l">${p.winner === null ? w().tie : `${tag(p, p.winner)} ${verb(p, 'wins', 'win')} ${w().win}!`}</h1>
        <div class="su-intro">${panels(P, p)}</div>
        <div class="su-awards">
          ${star ? `<div><b>${w().most[0]} ${star.names}</b><small>${w().most[1]} (${star.n})</small></div>` : ''}
          ${coal ? `<div><b>${w().worst[0]} ${coal.names}</b><small>${w().worst[1]} (${coal.n})</small></div>` : ''}
        </div>
        <p class="muted su-note">Everyone gets their team's points × ${SCORE_SCALE}${p.winner === null ? '' : `, and the winners get ${WIN_BONUS} extra`}.</p>
      </div>`;
      return;
    }
    c.sfx.whoosh();
    last = null;
    el.innerHTML = `<div class="su-tv su-screen">
      <div class="su-side"></div>
      <div class="su-mid">
        <div class="kicker">${p.last ? '<b class="su-last">Last question · double points</b>' : `Question ${p.round + 1}`}${p.aired ? ` · <b class="su-aired">📺 Asked on the real show, season ${p.aired}</b>` : ''}</div>
        <h1 class="su-q ${p.question.length > 70 ? 'long' : ''}">${esc(p.question)}</h1>
        <div class="su-mantel">${Array.from({ length: 17 }, (_, i) => `<i style="--n:${i}"></i>`).join('')}</div>
        <div class="su-socks"></div>
        <div class="su-tally"></div>
        <div class="su-status"></div>
      </div>
    </div>`;
    hostView.update!(el, c);
  },
  update(el, c) {
    const p = c.pub;
    const P = c.players;
    if (['teams', 'rules', 'over'].includes(p.phase)) return;
    const sig = JSON.stringify([p.step, p.up, p.teams, p.scores, P.map((x) => [x.name, x.look, x.connected])]);
    if (last?.sig === sig) return;
    const prev = last;
    const shown = (p.board as unknown[]).map((b) => !!b);
    last = { step: p.step, shown, sig };
    el.querySelector('.su-side')!.innerHTML = panels(P, p);
    const moved = !!prev && prev.step !== p.step;
    el.querySelector('.su-status')!.innerHTML = `<div class="${moved ? 'su-new' : ''}">${status(P, p)}</div>`;
    if (prev && !moved) return;
    el.querySelector('.su-socks')!.classList.toggle('hang', !prev);
    el.querySelector('.su-socks')!.innerHTML = shown.map((_, i) => sock(p, i, shown[i] && !!prev && !prev.shown[i])).join('');
    el.querySelector('.su-tally')!.innerHTML = tally(p);
    // A miss in the face-off goes straight back to the buzzers.
    if (['race', 'raceEnd', 'turnEnd', 'stealEnd'].includes(p.phase) && p.guess) {
      if (p.guess.hit !== null) c.sfx.good();
      else c.sfx.buzzer();
    } else if (p.phase === 'race') c.sfx.tick();
    else if (p.phase === 'face') c.sfx.join();
    else if (p.phase === 'steal' || p.phase === 'reveal') c.sfx.reveal();
  },
};

// ---- The host's phone --------------------------------------------------------------
const pad: GameViews['pad'] = ({ pub: p, priv: h, players: P }): Pad => {
  /** The stockings, to tap what was said. Nobody else can see it. */
  const socks = {
    title: h.judging ? 'Tap what they said' : 'Answers · only you see this',
    cols: 1,
    small: true,
    buttons: (h.answers as any[]).map((a, i) => ({ id: `hit:${i}`, label: `${a.shown ? '✓ ' : ''}${a.text}`, sub: `${a.value} points${a.also.length ? ` · also ${a.also.slice(0, 4).join(', ')}` : ''}`, disabled: !h.judging || a.shown, tone: a.shown ? ('good' as const) : undefined })),
  };
  const miss = { cols: 1, buttons: [{ id: 'miss', label: '✗ Not in there', tone: 'bad' as const }] };
  const up = `${rawName(P, p.up)} (${short(p, p.turn)})`;
  const say = p.question;
  const undo = h.undo;
  switch (p.phase) {
    case 'teams': {
      const n = p.teams.length;
      const resize = [2, 3].filter((x) => x !== n && x <= h.teamLimit).map((x) => ({ id: `teams:${x}`, label: `Make it ${x} teams` }));
      return {
        title: 'Announce the teams',
        tip: teamsTip(p.crews ? 'The teams the captains drafted.' : h.fixed ? 'One phone per team.' : h.carried ? 'Same teams as Jeopardy.' : undefined, (h.noPhone as number[]).map((t) => short(p, t))),
        groups: h.fixed ? [] : [{ cols: 1, buttons: [{ id: 'shuffle', label: '🔀 Shuffle teams' }, ...resize] }],
        next: 'Show the rules',
      };
    }
    case 'rules':
      return { title: 'Go through the rules', tip: 'They say answers out loud. You have the answers here, and nobody else does.', next: 'Start the game' };
    case 'read':
      return { title: 'Call them up, then read it out', tip: (p.racers as string[]).map((k, t) => `${rawName(P, k)} (${short(p, t)})`).join(', '), say, groups: [socks], next: 'Open the buzzers', undo };
    case 'race': {
      const left = (p.racers as string[]).map((k, t) => ({ k, t })).filter((r) => !p.tried.includes(r.t));
      return {
        title: p.guess ? 'Not in there. The others can buzz' : 'Buzzers are open',
        say,
        groups: [{ title: 'They buzz on their phones, or tap who was first', cols: left.length, buttons: left.map((r) => ({ id: `buzz:${r.k}`, label: rawName(P, r.k), sub: short(p, r.t), color: TEAM_COLORS[r.t] })) }, socks],
        next: p.tried.length ? 'Nobody else knows' : 'Nobody knows',
        undo,
      };
    }
    case 'face':
      return { title: `${up} buzzed. What's the answer?`, say, groups: [socks, miss, { cols: 1, small: true, buttons: [{ id: 'reopen', label: 'Buzzed by mistake? Reopen the buzzers' }] }] };
    case 'raceEnd':
      return { title: p.control === null ? 'Nobody got one' : `${long(p, p.control)} ${verb(p, 'plays', 'play')}`, tip: p.gifted ? `${MAX_RACES} face-offs with no winner, so it goes to the team that's behind.` : undefined, groups: [socks], next: p.control === null ? 'Call up the next players' : 'First player', undo };
    case 'turn':
      return { title: `${up} is up. ${p.coal} of ${COAL_MAX} ${w().misses}`, say, groups: [socks, miss] };
    case 'turnEnd': {
      const full = (h.answers as any[]).every((a) => a.shown);
      return { title: p.guess.hit === null ? `${w().miss} ${p.coal} of ${COAL_MAX}` : `“${h.answers[p.guess.hit].text}” is in there!`, groups: [socks], next: full ? 'Finish the question' : p.coal >= COAL_MAX ? 'Go for the steal' : 'Next player', undo };
    }
    case 'steal':
      return { title: `Steal! One guess from ${up}`, say, groups: [socks, miss] };
    case 'stealEnd':
      return { title: p.guess.hit !== null ? `Stolen by ${short(p, p.turn)}!` : 'No steal', groups: [socks], next: p.guess.hit === null && p.thieves.length ? p.crews ? `Next to steal: ${short(p, p.thieves[0])}` : `${short(p, p.thieves[0])}'s turn to steal` : 'Show every answer', undo };
    case 'reveal':
      return { title: 'Talk about it', say: p.talk, next: p.last ? 'Announce the winner' : 'Next question' };
    default:
      return { title: 'That’s the game!', next: 'Finish' };
  }
};

// ---- Players' phones -----------------------------------------------------------------
const phone: GameViews['phone'] = {
  key: ({ pub: p, priv }) => `${p.step}:${p.phase === 'teams' ? JSON.stringify(p.teams) : ''}:${priv?.team}:${priv?.up}:${p.up}`,
  mount(box, c: PhoneViewCtx) {
    const p = c.pub;
    const P = c.players;
    const t = (c.priv?.team ?? null) as number | null;
    const up = !!c.priv?.up;
    box.innerHTML = `<div class="su-phone"${t === null ? '' : ` style="--me:${TEAM_COLORS[t]}"`}></div>`;
    const el = box.firstElementChild as HTMLElement;
    const tv = (title: string, sub = '') => void (el.innerHTML = lookAtTv(title, sub));
    if (t === null) return tv('Watch the teams battle', 'Heckling is allowed.');
    const ask = `<p class="su-ask">${esc(p.question ?? '')}</p>`;
    const speak = (title: string, sub: string) => void (el.innerHTML = `<div class="screen center">${ask}<h1 class="big">${esc(title)}</h1><p class="muted">${esc(sub)}</p></div>`);
    const name = rawName(P, p.up);
    const mine = p.turn === t;
    switch (p.phase) {
      case 'teams':
      case 'rules': {
        const mates = (p.teams[t] as string[]).filter((k) => k !== c.me.key).map((k) => rawName(P, k));
        return tv(`You're on ${long(p, t)}`, mates.length ? `With ${listNames(mates)}` : 'All by yourself. Good luck!');
      }
      case 'read':
      case 'race': {
        if (!up) return tv("Your team's had its go", 'Now hope the others miss too.');
        const open = p.phase === 'race';
        const racer = p.racers[t] === c.me.key ? "You're up!" : `${rawName(P, p.racers[t])} is up. Buzz for them!`;
        el.innerHTML = `<div class="screen bh-buzz">${ask}<p class="kicker center-t">${esc(racer)}</p><button class="bh-buzzer" ${open ? '' : 'disabled'}>${open ? 'BUZZ' : 'Wait…'}</button></div>`;
        // Stays live after a tap: if the message got lost, tapping again just works.
        el.querySelector('.bh-buzzer')!.addEventListener('pointerdown', () => c.send({ t: 'buzz', step: p.step }));
        return;
      }
      case 'face':
        return up ? speak('You buzzed!', 'Say your answer out loud.') : mine ? speak(`${name}, you're in!`, 'Say your answer out loud. No help from the team.') : tv(`${name} buzzed`, 'If they miss, the others can buzz.');
      case 'raceEnd':
        return tv(p.control === null ? 'Nobody got one' : p.control === t ? 'Your team plays!' : `${long(p, p.control)} ${verb(p, 'plays', 'play')}`, p.control === null ? 'The next players step up.' : p.control === t ? 'Get your answers ready.' : 'Start planning your steal.');
      case 'turn':
        if (!mine) return tv(`${long(p, p.turn)} ${verb(p, 'is', 'are')} guessing`, `Three ${w().misses} and you can steal. Whisper a plan.`);
        return speak(up ? "You're up!" : `Help ${name}!`, up ? 'Ask your team, then say it out loud.' : 'Whisper your ideas.');
      case 'steal':
        if (mine) return speak(up ? 'Steal it!' : `Help ${name} steal it!`, up ? 'Ask your team, then say one answer out loud.' : 'Whisper your ideas.');
        return tv(`${long(p, p.turn)} ${verb(p, 'is', 'are')} trying to steal`, p.thieves.includes(t) ? "If they miss, it's your team's shot." : 'Fingers crossed they miss.');
      case 'turnEnd':
      case 'stealEnd': {
        const hit = p.guess.hit !== null;
        return void (el.innerHTML = `<div class="screen center ${hit === mine ? 'good-bg' : 'bad-bg'}"><div class="result-face">${hit ? w().good : w().bad}</div><h1 class="big">${hit ? "It's in there!" : 'Not in there!'}</h1><p>Look at the TV!</p></div>`);
      }
      case 'reveal': {
        const got = p.won.team === t && p.won.pot > 0;
        return void (el.innerHTML = `<div class="screen center ${got ? 'good-bg' : ''}"><h1 class="big">${got ? `+${p.won.pot} for your team!` : p.won.pot ? `${esc(long(p, p.won.team))} got ${p.won.pot}` : 'Nobody scored'}</h1><div class="secret su-talk"><small>Talk about it</small><b>${esc(p.talk)}</b></div></div>`);
      }
      case 'over': {
        const won = p.winner === t;
        const tie = p.winner === null;
        return void (el.innerHTML = `<div class="screen center ${tie ? '' : won ? 'good-bg' : 'bad-bg'}"><div class="result-face">${tie ? '🤝' : won ? w().good : w().bad}</div><h1 class="big">${tie ? "It's a tie!" : won ? 'Your team wins!' : `${esc(long(p, p.winner))} ${verb(p, 'wins', 'win')}`}</h1><p class="muted">Your team made ${p.scores[t]}.</p></div>`);
      }
    }
    el.innerHTML = lookAtTv();
  },
};

const share: GameViews['share'] = ({ pub: p, priv, mine, players: P, send }) => {
  const seated = mine.filter((k) => priv(k)?.team != null);
  // One button for each team on this phone, under the name of whoever is up. They may not be on this phone themselves.
  const facing = p.phase === 'read' || p.phase === 'race';
  const teams = facing ? [...new Set(seated.filter((k) => priv(k).up).map((k) => priv(k).team as number))].sort() : [];
  if (teams.length) {
    const open = p.phase === 'race';
    return {
      do: 'own',
      html: `<div class="screen share-buzz"><p class="su-ask">${esc(p.question)}</p><p class="kicker center-t">${!open ? 'Wait for it…' : teams.length > 1 ? 'Tap whoever shouts first!' : 'Know it? Tap your name!'}</p>
        <div class="share-buzzers" style="--cols:1">${teams.map((t) => `<button data-k="${seated.find((k) => priv(k).team === t)}" style="--tc:${TEAM_COLORS[t]}" ${open ? '' : 'disabled'}>${nameOf(P, p.racers[t])}<small>${esc(short(p, t))}</small></button>`).join('')}</div></div>`,
      // Stays live after a tap: if the message got lost, tapping again just works.
      wire: (el) => el.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) => b.addEventListener('pointerdown', () => send({ t: 'buzz', step: p.step }, [b.dataset.k!]))),
    };
  }
  if (seated.every((k) => priv(k).team === priv(seated[0]).team)) return { do: 'as', key: seated.find((k) => priv(k).up) ?? seated[0] };
  return { do: 'tv', title: p.phase === 'teams' ? 'Find your team' : undefined, sub: p.phase === 'reveal' ? p.talk : p.phase === 'teams' ? 'The teams are on the TV.' : '' };
};

export const stockingViews: GameViews = { host: hostView, pad, phone, share };
