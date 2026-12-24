import type { GameViews, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar } from '../../ui/avatars';
import { listNames, lookAtTv, plural } from '../../ui/common';
import { sentScreen, textForm } from '../../ui/components';
import { esc } from '../../ui/dom';
import { ANSWER_MAX, COAL_MAX, SCORE_SCALE, TEAM_NAMES, WIN_BONUS } from './logic';

export const TEAM_COLORS = ['#ff6b6b', '#5fd98f'];
const who = (P: Player[], k: string | null | undefined) => P.find((p) => p.key === k);
const rawName = (P: Player[], k: string | null | undefined) => who(P, k)?.name ?? 'Someone';
const nameOf = (P: Player[], k: string | null | undefined) => esc(rawName(P, k));
const teamOf = (pub: any, k: string): 0 | 1 => (pub.teams[1].includes(k) ? 1 : 0);
const inColor = (t: number, html: string) => `<b style="color:${TEAM_COLORS[t]}">${html}</b>`;
const tag = (t: number) => inColor(t, `Team ${TEAM_NAMES[t]}`);

// ---- TV --------------------------------------------------------------------------

function panel(P: Player[], pub: any, t: 0 | 1): string {
  const members = (pub.teams[t] as string[])
    .map((k) => who(P, k))
    .filter((p): p is Player => !!p)
    .map((p) => `<li class="${pub.up === p.key ? 'up' : ''} ${p.connected ? '' : 'away'}">${avatar(p.look, 52)}<span>${esc(p.name)}</span></li>`)
    .join('');
  const inRound = ['turn', 'turnEnd', 'reveal'].includes(pub.phase);
  const out = pub.coal[t] >= COAL_MAX;
  const coal = Array.from({ length: COAL_MAX }, (_, i) => `<i class="${i < pub.coal[t] ? 'on' : ''}"></i>`).join('');
  return `<div class="su-team ${pub.phase === 'turn' && pub.turn === t ? 'active' : ''} ${inRound && out ? 'out' : ''}" style="--tc:${TEAM_COLORS[t]}">
    <h2>${TEAM_NAMES[t]}</h2><div class="su-score">${pub.scores[t]}</div><ul>${members}</ul>
    ${inRound ? `<div class="su-coal">${coal}<small>${out ? 'Out of guesses' : 'Coal'}</small></div>` : ''}</div>`;
}

const SOCK = `<svg viewBox="0 0 200 250" aria-hidden="true">
  <path class="leg" d="M58 50 H150 V148 Q150 164 140 176 L98 224 Q80 244 54 234 Q24 222 30 192 Q33 178 46 168 L58 156 Z"/>
  <path class="toe" d="M30 192 Q33 178 46 168 Q74 178 82 236 Q68 240 54 234 Q24 222 30 192 Z"/>
  <path class="toe" d="M150 128 V148 Q150 164 140 176 L128 190 Q112 160 150 128 Z"/>
  <path class="loop" d="M140 14 Q140 -4 152 -4 Q164 -4 160 16"/>
  <rect class="cuff" x="46" y="12" width="116" height="48" rx="16"/>
</svg>`;

/** Long words need smaller type to fit on a gift tag. */
function tagSize(text: string): string {
  const longest = Math.max(...text.split(/[\s-]+/).map((w) => w.length));
  return longest > 11 || text.length > 26 ? 'small' : '';
}

function sock(pub: any, i: number, fresh: boolean): string {
  const a = pub.board[i];
  if (!a) return `<div class="su-sock">${SOCK}<b class="su-num">${i + 1}</b></div>`;
  return `<div class="su-sock ${a.by ? 'full' : 'missed'} ${fresh ? 'fresh' : ''}" style="--tc:${a.by ? TEAM_COLORS[teamOf(pub, a.by)] : 'var(--line)'};--i:${i}">${SOCK}<b class="su-num">${a.value}</b><div class="su-tag ${tagSize(a.text)}"><span>${esc(a.text)}</span></div></div>`;
}

/** The line under the mantel: whose go it is, or what just happened. */
function status(P: Player[], pub: any): string {
  const t = pub.turn as 0 | 1;
  if (pub.phase === 'turn') {
    const rivalOut = pub.coal[1 - t] >= COAL_MAX;
    const mates = pub.teams[t].length > 1;
    const how = mates ? `Whisper together! ${pub.tipped ? `${plural(pub.tipped, 'idea')} sent.` : 'Team mates can send ideas from their phones.'}` : 'Type an answer on your phone.';
    return `${inColor(t, nameOf(P, pub.up))}, fill a stocking!<small>${rivalOut ? `${tag(1 - t)} is out, so keep going. ` : ''}${how}</small>`;
  }
  if (pub.phase === 'turnEnd') {
    const g = pub.guess;
    if (g.hit !== null) return `<span class="t-good">“${esc(g.text)}” is in there!</span><small>${pub.board[g.hit].value} points for ${tag(t)}.</small>`;
    return `<span class="t-bad">${g.text ? `“${esc(g.text)}” is not up there` : 'Out of time!'}</span><small>${pub.coal[t] >= COAL_MAX ? `That's ${COAL_MAX} lumps of coal. ${tag(t)} is out of this one.` : `A lump of coal for ${tag(t)}.`}</small>`;
  }
  return `💬 ${esc(pub.talk)}<small>${tag(0)} +${pub.gained[0]} · ${tag(1)} +${pub.gained[1]}</small>`;
}

/** Whoever has the most of something, for the final screen. */
function most(P: Player[], counts: Record<string, number>): { names: string; n: number } | null {
  const n = Math.max(0, ...Object.values(counts));
  if (!n) return null;
  const names = Object.keys(counts).filter((k) => counts[k] === n).map((k) => nameOf(P, k));
  return { names: names.length > 2 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names.join(' and '), n };
}

let last: { step: number; shown: boolean[]; tipped: number; sig: string } | null = null;

const hostView: GameViews['host'] = {
  key: (c) => (c.pub.phase === 'teams' ? `teams:${c.pub.teams}` : c.pub.phase === 'over' ? 'over' : `r${c.pub.round}`),
  mount(el, c) {
    const p = c.pub;
    const P = c.players;
    if (p.phase === 'teams') {
      c.sfx.whoosh();
      el.innerHTML = `<div class="su-tv intro">
        <h1 class="title-l">🧦 Christmas Family Feud</h1>
        <div class="su-intro">${panel(P, p, 0)}${panel(P, p, 1)}</div>
        <ol class="rules small-rules">
          <li>Five stockings hide five popular answers. Teams <b>take turns</b> to guess one.</li>
          <li>One of you sends the guess. The rest <b>whisper</b>, or send ideas from your phones.</li>
          <li>Right: your team gets the points. Wrong: a <b>lump of coal</b>. Two lumps and you sit out the question.</li>
          <li>The last question is worth <b>double</b>, and whoever is behind goes first.</li>
        </ol>
        <p class="muted su-note">The answers and points are made up for game night. No real survey was harmed.</p>
      </div>`;
      return;
    }
    if (p.phase === 'over') {
      c.sfx.fanfare();
      const star = most(P, p.found);
      const coal = most(P, p.lumps);
      el.innerHTML = `<div class="su-tv intro">
        <div class="intro-badge">${p.winner === null ? '🤝' : p.winner === 0 ? '😈' : '😇'}</div>
        <h1 class="title-l">${p.winner === null ? "It's a Christmas truce!" : `${tag(p.winner)} wins Christmas!`}</h1>
        <div class="su-intro">${panel(P, p, 0)}${panel(P, p, 1)}</div>
        <div class="su-awards">
          ${star ? `<div><b>🧦 ${star.names}</b><small>filled the most stockings (${star.n})</small></div>` : ''}
          ${coal ? `<div><b>🪨 ${coal.names}</b><small>earned the most coal (${coal.n})</small></div>` : ''}
        </div>
        <p class="muted su-note">Everyone gets their team's points × ${SCORE_SCALE}${p.winner === null ? '' : `, and the winners get ${WIN_BONUS} extra`}.</p>
      </div>`;
      return;
    }
    c.sfx.whoosh();
    last = null;
    el.innerHTML = `<div class="su-tv su-screen">
      <div class="su-side" data-team="0"></div>
      <div class="su-mid">
        <div class="kicker">${p.last ? '<b class="su-last">Last question · double points</b>' : `Question ${p.round + 1}`}</div>
        <h1 class="su-q">${esc(p.question)}</h1>
        <div class="su-mantel">${Array.from({ length: 17 }, (_, i) => `<i style="--n:${i}"></i>`).join('')}</div>
        <div class="su-socks"></div>
        <div class="su-status"></div>
      </div>
      <div class="su-side" data-team="1"></div>
    </div>`;
    hostView.update!(el, c);
  },
  update(el, c) {
    const p = c.pub;
    const P = c.players;
    if (p.phase === 'teams' || p.phase === 'over') return;
    const sig = JSON.stringify([p.step, p.tipped, p.up, P.map((x) => [x.name, x.look, x.connected])]);
    if (last?.sig === sig) return;
    const prev = last;
    const shown = (p.board as unknown[]).map((b) => !!b);
    last = { step: p.step, shown, tipped: p.tipped, sig };
    el.querySelectorAll<HTMLElement>('.su-side').forEach((s) => (s.innerHTML = panel(P, p, Number(s.dataset.team) as 0 | 1)));
    el.querySelector('.su-status')!.innerHTML = status(P, p);
    if (prev?.step === p.step) {
      // Same step: only the idea count or somebody's connection moved.
      if (p.tipped > prev!.tipped) c.sfx.lock();
      return;
    }
    el.querySelector('.su-socks')!.innerHTML = shown.map((_, i) => sock(p, i, shown[i] && !!prev && !prev.shown[i])).join('');
    if (p.phase === 'turnEnd') {
      if (p.guess.hit !== null) c.sfx.good();
      else c.sfx.buzzer();
    } else if (p.phase === 'reveal') c.sfx.reveal();
  },
};

// ---- Phone -------------------------------------------------------------------------

function phoneView(): GameViews['phone'] {
  /** The last guess sent, so it can be sent again if the TV never got it. */
  let sent: { key: string; text: string; at: number } | null = null;
  const sentKey = (c: PhoneViewCtx) => `${c.pub.step}:${c.priv?.nope?.n ?? 0}`;

  const view: GameViews['phone'] = {
    key: (c) => (c.priv?.up ? `up:${sentKey(c)}` : `w:${c.pub.step}:${c.pub.phase}${c.pub.phase === 'teams' ? c.pub.teams : ''}`),
    mount(box, c) {
      const p = c.pub;
      const pr = c.priv ?? {};
      const P = c.players;
      const t = pr.team as 0 | 1 | null;
      box.innerHTML = `<div class="su-phone"${t == null ? '' : ` style="--me:${TEAM_COLORS[t]}"`}></div>`;
      const el = box.firstElementChild as HTMLElement;
      if (t == null) return void (el.innerHTML = lookAtTv('Watch Naughty take on Nice', 'Heckling is allowed.'));

      if (p.phase === 'teams') {
        const mates = (p.teams[t] as string[]).filter((k) => k !== c.me.key).map((k) => rawName(P, k));
        return void (el.innerHTML = lookAtTv(`You're on Team ${TEAM_NAMES[t]}`, mates.length ? `With ${listNames(mates)}` : 'All by yourself. Good luck!'));
      }
      if (p.phase === 'over') {
        const won = p.winner === t;
        const tie = p.winner === null;
        return void (el.innerHTML = `<div class="screen center ${tie ? '' : won ? 'good-bg' : 'bad-bg'}"><div class="result-face">${tie ? '🤝' : won ? '🎁' : '🪨'}</div><h1 class="big">${tie ? "It's a tie!" : won ? 'Your team wins!' : `Team ${TEAM_NAMES[p.winner]} wins`}</h1><p class="muted">${p.scores[t]} to ${p.scores[1 - t]}</p></div>`);
      }
      if (p.phase === 'reveal') {
        return void (el.innerHTML = `<div class="screen center"><h1 class="big">+${p.gained[t]} for your team</h1><div class="secret su-talk"><small>Talk about it</small><b>${esc(p.talk)}</b></div></div>`);
      }
      if (p.phase === 'turnEnd') {
        const hit = p.guess.hit !== null;
        return void (el.innerHTML = `<div class="screen center ${hit === (p.turn === t) ? 'good-bg' : 'bad-bg'}"><div class="result-face">${hit ? '🎁' : '🪨'}</div><h1 class="big">${hit ? "It's in there!" : `Coal for ${p.turn === t ? 'your team' : `Team ${TEAM_NAMES[p.turn]}`}`}</h1><p>Look at the TV!</p></div>`);
      }

      const ask = `<div class="su-ask">${esc(p.question)}</div>`;
      if (pr.up) {
        const left = COAL_MAX - p.coal[t];
        textForm(el, {
          title: left === 1 ? "You're up! One more miss and you're out" : `You're up! ${left} misses and you're out`,
          above: `${ask}${pr.nope ? `<p class="warn center-t">${esc(pr.nope.text)}</p>` : ''}${p.teams[t].length > 1 ? '<div class="su-tips"></div>' : ''}`,
          placeholder: 'Your guess',
          max: ANSWER_MAX,
          button: 'Send guess',
          draft: { get: () => (pr.nope ? '' : c.draft.get(`g${p.step}`)), set: (v) => c.draft.set(`g${p.step}`, v) },
          onSubmit: (text) => {
            sent = { key: sentKey(c), text, at: Date.now() };
            c.send({ t: 'answer', text, step: p.step });
            el.innerHTML = sentScreen(`“${text}” sent`);
          },
        });
        drawTips(el, c);
        return;
      }
      if (p.turn === t) {
        textForm(el, {
          title: `Help ${rawName(P, p.up)} guess`,
          above: ask,
          placeholder: 'Your idea',
          max: ANSWER_MAX,
          button: 'Send idea',
          onSubmit: (text) => {
            c.send({ t: 'tip', text, step: p.step });
            el.querySelector<HTMLInputElement>('.tin')!.value = '';
          },
        });
        el.querySelector('form')!.insertAdjacentHTML('beforeend', `<p class="muted center-t su-mytip">Only ${nameOf(P, p.up)} sees it.</p>`);
        view.update!(box, c);
        return;
      }
      el.innerHTML = lookAtTv(`Team ${TEAM_NAMES[p.turn]} is guessing`, p.coal[t] >= COAL_MAX ? 'Two lumps of coal: your team is out until the next question.' : 'Listen in, and plan your next guess.');
    },
    update(el, c) {
      const pr = c.priv ?? {};
      if (pr.up) {
        drawTips(el, c);
        // A guess that never reached the TV: send it again.
        if (sent && sent.key === sentKey(c) && Date.now() - sent.at > 2000) {
          sent.at = Date.now();
          c.send({ t: 'answer', text: sent.text, step: c.pub.step });
        }
        return;
      }
      const note = el.querySelector('.su-mytip');
      if (note && pr.myTip) note.textContent = `Sent “${pr.myTip}”. You can send a better one.`;
    },
  };
  return view;
}

/** Team mates' ideas on the guesser's phone: tap one to use it. */
function drawTips(el: HTMLElement, c: PhoneViewCtx): void {
  const box = el.querySelector<HTMLElement>('.su-tips');
  if (!box) return;
  const tips = (c.priv?.tips ?? []) as Array<{ key: string; text: string }>;
  const sig = JSON.stringify(tips);
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig;
  box.innerHTML = tips.length
    ? tips.map((x) => `<button type="button" data-tip="${esc(x.text)}"><small>${nameOf(c.players, x.key)}</small>${esc(x.text)}</button>`).join('')
    : `<p class="muted center-t">${c.shared ? 'Ask your team!' : "Your team's ideas show up here."}</p>`;
  box.querySelectorAll<HTMLButtonElement>('[data-tip]').forEach((b) =>
    b.addEventListener('click', () => {
      const input = el.querySelector<HTMLInputElement>('.tin')!;
      input.value = b.dataset.tip!;
      input.dispatchEvent(new Event('input'));
    }),
  );
}

const share: GameViews['share'] = ({ pub: p, priv, mine }) => {
  const seated = mine.filter((k) => priv(k)?.team != null);
  const oneTeam = seated.every((k) => priv(k).team === priv(seated[0]).team);
  const up = seated.filter((k) => priv(k).up);
  if (up.length) return { do: 'each', keys: up };
  // A team mate's screen, so the team can still send ideas to a phone elsewhere.
  const helper = p.phase === 'turn' && seated.find((k) => priv(k).team === p.turn);
  if (helper) return { do: 'as', key: helper };
  if (oneTeam) return { do: 'as', key: seated[0] };
  return { do: 'tv', title: p.phase === 'teams' ? 'Find your team' : undefined, sub: p.phase === 'reveal' ? p.talk : p.phase === 'teams' ? 'The teams are on the TV.' : '' };
};

export const stockingViews: GameViews = { host: hostView, phone: phoneView(), share };
