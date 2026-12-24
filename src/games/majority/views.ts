import type { GameViews, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar } from '../../ui/avatars';
import { listNames, lookAtTv } from '../../ui/common';
import { sentScreen, textForm } from '../../ui/components';
import { esc } from '../../ui/dom';
import { ANSWER_MAX, DOUBLE_ROUNDS, STRIKES, TEAM_NAMES, WIN_BONUS } from './logic';

export const TEAM_COLORS = ['#ffd166', '#ff6b6b'];
const who = (P: Player[], k: string | null | undefined) => P.find((p) => p.key === k);
const nameOf = (P: Player[], k: string | null | undefined) => esc(who(P, k)?.name ?? 'Someone');
const teamOf = (pub: any, k: string): 0 | 1 => (pub.teams[1].includes(k) ? 1 : 0);
const tag = (t: number) => `<b style="color:${TEAM_COLORS[t]}">Team ${TEAM_NAMES[t]}</b>`;
/** A player's name in their team's colour. */
const teamName = (P: Player[], pub: any, k: string) => `<b style="color:${TEAM_COLORS[teamOf(pub, k)]}">${nameOf(P, k)}</b>`;

// ---- TV --------------------------------------------------------------------------

function panel(P: Player[], pub: any, t: 0 | 1): string {
  const busy = ['race', 'turn', 'steal'].includes(pub.phase);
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
      const line = (pub.up as string[]).map((k) => `${teamName(P, pub, k)}${pub.sent.includes(k) ? ' ✓' : ''}`).join(' <small>vs</small> ');
      return `🏁 ${line}<small>${pub.races > 1 ? 'Nobody hit the board, so new racers. ' : ''}Best answer wins the board. Type fast!</small>`;
    }
    case 'raceEnd': {
      const lines = (pub.tries as any[]).map((x) => `${teamName(P, pub, x.key)}: “${esc(x.text)}” ${x.hit === null ? '✗' : `is #${x.hit + 1}`}`).join(' · ');
      const out = pub.control === null ? 'Nobody hit the board. Next racers!' : pub.coinFlip ? `Coin flip: ${tag(pub.control)} plays the board` : `${tag(pub.control)} plays the board`;
      return `${out}<small>${lines || 'Nobody answered in time.'}</small>`;
    }
    case 'turn':
      return `${teamName(P, pub, pub.up[0])}, you're up!<small>Type an answer on your phone.</small>`;
    case 'turnEnd':
    case 'stealEnd': {
      const said = t.text ? `“${esc(t.text)}”` : 'Out of time';
      const steal = pub.phase === 'stealEnd';
      if (t.hit !== null) return `<span class="t-good">${said} is on the board!</span><small>${steal ? `Stolen! ${tag(teamOf(pub, t.key))} takes the pot.` : `Nice one, ${nameOf(P, t.key)}.`}</small>`;
      return `<span class="t-bad">${said}${t.text ? ' is not up there' : '!'}</span><small>${steal ? `No steal. ${tag(pub.control)} keeps the pot.` : `Miss ${pub.strikes} of ${STRIKES}.`}</small>`;
    }
    case 'steal':
      return `🚨 ${tag(teamOf(pub, pub.up[0]))} can steal ${pub.bank}!<small>Huddle up. ${nameOf(P, pub.up[0])} sends the one answer that counts${pub.tipped.length ? ` (${pub.tipped.length} idea${pub.tipped.length === 1 ? '' : 's'} sent)` : ''}.</small>`;
    case 'reveal':
      return `💬 ${esc(pub.talk)}<small>${tag(pub.last.team)} ${pub.last.stolen ? 'stole' : 'banked'} ${pub.last.pot} points.</small>`;
  }
  return '';
}

function strikes(pub: any): string {
  return Array.from({ length: STRIKES }, (_, i) => `<span class="${i < pub.strikes ? 'on' : ''}">✗</span>`).join('');
}

let last: { step: number; phase: string; shown: boolean[]; sent: number; sig: string } | null = null;

export const majorityViews: GameViews = {
  host: {
    key: (c) => (c.pub.phase === 'teams' ? `teams:${c.pub.teams}` : c.pub.phase === 'over' ? 'over' : `r${c.pub.round}`),
    mount(el, c) {
      const p = c.pub;
      const P = c.players;
      if (p.phase === 'teams') {
        c.sfx.whoosh();
        el.innerHTML = `<div class="intro">
          <h1 class="title-l">📣 Family Feud</h1>
          <div class="mj-intro">${panel(P, p, 0)}${panel(P, p, 1)}</div>
          <ol class="rules small-rules">
            <li>One player from each team <b>races</b> to name a popular answer. The better one takes the board.</li>
            <li>That team takes turns filling it in. <b>Three misses</b> and the other team gets one try to <b>steal the pot</b>.</li>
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
      if (p.phase === 'teams' || p.phase === 'over') return;
      const sig = JSON.stringify([p.step, p.sent, p.tipped, p.up, P.map((x) => [x.name, x.look, x.connected])]);
      if (last?.sig === sig) return;
      const prev = last;
      const shown = (p.board as unknown[]).map((b) => !!b);
      last = { step: p.step, phase: p.phase, shown, sent: p.sent.length + p.tipped.length, sig };
      el.querySelectorAll<HTMLElement>('.mj-side').forEach((s) => (s.innerHTML = panel(P, p, Number(s.dataset.team) as 0 | 1)));
      el.querySelector('.mj-status')!.innerHTML = status(P, p);
      if (prev?.step === p.step) {
        // Same step: only the "sent" ticks and idea count moved.
        if (last.sent > prev!.sent) c.sfx.lock();
        return;
      }
      el.querySelector('.mj-board')!.innerHTML = shown.map((_, i) => tile(P, p, i, shown[i] && !!prev && !prev.shown[i])).join('');
      el.querySelector('.mj-strikes')!.innerHTML = strikes(p);
      el.querySelector('.mj-pot')!.innerHTML = `Pot <b>${p.bank}</b>`;
      if (p.phase === 'raceEnd' || p.phase === 'turnEnd' || p.phase === 'stealEnd') {
        if ((p.tries as any[]).some((t) => t.hit !== null)) c.sfx.good();
        else c.sfx.buzzer();
      } else if (p.phase === 'steal' || p.phase === 'reveal') c.sfx.reveal();
    },
  },
  phone: phoneView(),
  share({ pub: p, priv, mine }) {
    const seated = mine.filter((k) => priv(k)?.team != null);
    const oneTeam = seated.every((k) => priv(k).team === priv(seated[0]).team);
    const up = seated.filter((k) => priv(k).up && !priv(k).sent);
    if (up.length > 1) return { do: 'first', keys: up, title: '🏁 Race! Shout an answer', sub: `${p.question} Tap whoever shouts first. The other one still gets a go.` };
    if (up.length) return { do: 'each', keys: up };
    // A team mate's screen, so the team can still send ideas to a phone elsewhere.
    const helper = p.phase === 'steal' && seated.find((k) => priv(k).team === teamOf(p, p.up[0]));
    if (helper && !seated.includes(p.up[0])) return { do: 'as', key: helper };
    if (oneTeam) return { do: 'as', key: seated[0] };
    return { do: 'tv', title: p.phase === 'teams' ? 'Find your team' : undefined, sub: p.phase === 'reveal' ? p.talk : p.phase === 'teams' ? 'The teams are on the TV.' : '' };
  },
};

// ---- Phone -------------------------------------------------------------------------

function phoneView(): GameViews['phone'] {
  /** The last answer sent, so it can be sent again if the TV never got it. */
  let sent: { key: string; text: string; at: number } | null = null;
  const nopes = (c: PhoneViewCtx) => c.priv?.nope?.n ?? 0;
  const sentKey = (c: PhoneViewCtx) => `${c.me.key}:${c.pub.step}:${nopes(c)}`;

  const view: GameViews['phone'] = {
    key: (c) => {
      const p = c.pub;
      const pr = c.priv ?? {};
      if (pr.up) return `up:${p.step}:${nopes(c)}:${pr.sent ? 1 : 0}`;
      return `w:${p.step}:${p.phase}${p.phase === 'teams' ? p.teams : ''}`;
    },
    mount(el, c: PhoneViewCtx) {
      const p = c.pub;
      const pr = c.priv ?? {};
      const P = c.players;
      const t = pr.team as 0 | 1 | null;
      const ask = `<div class="mj-ask">${esc(p.question ?? '')}</div>`;
      if (t == null) return void (el.innerHTML = lookAtTv('Watch the teams battle', 'Shouting unhelpful answers is allowed.'));
      el.parentElement?.style.setProperty('--me', TEAM_COLORS[t]);

      if (pr.up) {
        if (pr.sent) return void (el.innerHTML = sentScreen(`“${pr.sent}” sent`));
        const steal = p.phase === 'steal';
        textForm(el, {
          title: p.phase === 'race' ? '🏁 Race! Name a popular answer' : steal ? `🚨 Steal ${p.bank} points! One try` : `You're up! ${STRIKES - p.strikes} ${STRIKES - p.strikes === 1 ? 'miss' : 'misses'} left`,
          above: `${ask}${pr.nope ? `<p class="warn center-t">${esc(pr.nope.text)}</p>` : ''}${steal ? '<div class="mj-tips"></div>' : ''}`,
          placeholder: 'Your answer',
          max: ANSWER_MAX,
          button: steal ? 'Steal it' : 'Send',
          draft: { get: () => (pr.nope ? '' : c.draft.get(`a${p.step}`)), set: (v) => c.draft.set(`a${p.step}`, v) },
          onSubmit: (text) => {
            sent = { key: sentKey(c), text, at: Date.now() };
            c.send({ t: 'answer', text, step: p.step });
            el.innerHTML = sentScreen(`“${text}” sent`);
          },
        });
        if (steal) drawTips(el, c);
        return;
      }

      if (p.phase === 'steal' && teamOf(p, p.up[0]) === t) {
        textForm(el, {
          title: `🚨 Help ${who(P, p.up[0])?.name ?? 'your team'} steal ${p.bank}`,
          above: ask,
          placeholder: 'Your idea',
          max: ANSWER_MAX,
          button: 'Send idea',
          onSubmit: (text) => {
            c.send({ t: 'tip', text, step: p.step });
            el.querySelector<HTMLInputElement>('.tin')!.value = '';
          },
        });
        el.querySelector('form')!.insertAdjacentHTML('beforeend', '<p class="muted center-t mj-mytip">Only your team sees it.</p>');
        view.update!(el, c);
        return;
      }

      const won = p.phase === 'reveal' ? p.last.team === t : p.winner === t;
      if (p.phase === 'over') {
        const face = p.winner === null ? '🤝' : won ? '🏆' : '😵';
        return void (el.innerHTML = `<div class="screen center ${p.winner === null ? '' : won ? 'good-bg' : 'bad-bg'}"><div class="result-face">${face}</div><h1 class="big">${p.winner === null ? "It's a tie!" : won ? 'Your team rules!' : `Team ${TEAM_NAMES[p.winner]} wins`}</h1><p class="muted">${p.scores[t]} to ${p.scores[1 - t]}</p></div>`);
      }
      if (p.phase === 'reveal') {
        return void (el.innerHTML = `<div class="screen center ${won ? 'good-bg' : ''}"><h1 class="big">${won ? `+${p.last.pot} for your team!` : `Team ${TEAM_NAMES[p.last.team]} got ${p.last.pot}`}</h1><div class="secret mj-talk"><small>Talk about it</small><b>${esc(p.talk)}</b></div></div>`);
      }
      if (p.phase === 'turnEnd' || p.phase === 'stealEnd') {
        const hit = p.tries[0].hit !== null;
        const mine = teamOf(p, p.tries[0].key) === t;
        return void (el.innerHTML = `<div class="screen center ${hit === mine ? 'good-bg' : 'bad-bg'}"><div class="result-face">${hit ? '✅' : '❌'}</div><h1 class="big">${hit ? "It's on the board!" : 'Not up there!'}</h1><p>Look at the TV!</p></div>`);
      }
      const names = (p.up as string[]).map((k) => who(P, k)?.name ?? 'Someone');
      if (p.phase === 'teams') return void (el.innerHTML = lookAtTv(`You're on Team ${TEAM_NAMES[t]}`, `With ${listNames((p.teams[t] as string[]).filter((k) => k !== c.me.key).map((k) => who(P, k)?.name ?? ''))}`));
      if (p.phase === 'race') return void (el.innerHTML = lookAtTv(`${names.join(' vs ')}`, 'No helping the racers!'));
      if (p.phase === 'raceEnd') return void (el.innerHTML = lookAtTv(p.control === null ? 'Racing again!' : p.control === t ? 'Your team plays the board!' : `Team ${TEAM_NAMES[p.control]} plays the board`));
      if (p.phase === 'steal') return void (el.innerHTML = lookAtTv(`${names[0]} is trying to steal`, 'Fingers crossed they miss.'));
      const mine = p.control === t;
      el.innerHTML = lookAtTv(`${names[0]} is up`, mine ? 'Think of yours. You could be next!' : 'Think up a steal in case they miss three.');
    },
    update(el, c) {
      const pr = c.priv ?? {};
      if (pr.up) {
        if (c.pub.phase === 'steal') drawTips(el, c);
        // An answer that never reached the TV: send it again.
        if (sent && sent.key === sentKey(c) && !pr.sent && Date.now() - sent.at > 2000) {
          sent.at = Date.now();
          c.send({ t: 'answer', text: sent.text, step: c.pub.step });
        }
        return;
      }
      const note = el.querySelector('.mj-mytip');
      if (note && pr.myTip) note.textContent = `Sent “${pr.myTip}”. You can send a better one.`;
    },
  };
  return view;
}

/** Team mates' ideas on the stealer's phone: tap one to use it. */
function drawTips(el: HTMLElement, c: PhoneViewCtx): void {
  const box = el.querySelector('.mj-tips');
  if (!box) return;
  const tips = (c.priv?.tips ?? []) as Array<{ key: string; text: string }>;
  const html = tips.length
    ? tips.map((x) => `<button type="button" data-tip="${esc(x.text)}"><small>${esc(who(c.players, x.key)?.name ?? '')}</small>${esc(x.text)}</button>`).join('')
    : `<p class="muted center-t">Ask your team!${c.shared ? '' : ' Their ideas show up here.'}</p>`;
  if (box.innerHTML === html) return;
  box.innerHTML = html;
  box.querySelectorAll<HTMLButtonElement>('[data-tip]').forEach((b) =>
    b.addEventListener('click', () => {
      const input = el.querySelector<HTMLInputElement>('.tin')!;
      input.value = b.dataset.tip!;
      input.dispatchEvent(new Event('input'));
    }),
  );
}
