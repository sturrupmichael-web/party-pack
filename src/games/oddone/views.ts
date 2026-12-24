import type { GameViews, HostViewCtx, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar, color } from '../../ui/avatars';
import { CREW_NAMES } from '../../core/share';
import { lookAtTv, plural } from '../../ui/common';
import { pickList, sentScreen, textForm } from '../../ui/components';
import { esc } from '../../ui/dom';
import { ANSWER_MAX, CROWD_POINTS, POINTS, tally } from './logic';

const who = (P: Player[], k: string | null | undefined) => P.find((p) => p.key === k);
const nameOf = (P: Player[], k: string | null | undefined) => esc(who(P, k)?.name ?? '?');
const chip = (P: Player[], k: string | null | undefined, size = 64) => {
  const p = who(P, k);
  return p ? `<span class="pchip" style="--pc:${color(p.look)}">${avatar(p.look, size)}<b>${esc(p.name)}</b></span>` : '';
};

/** One answer as people should read it ("who" answers are player keys). */
function answerText(p: any, P: Player[], k: string): string {
  const a = p.answers?.[k];
  if (a == null) return '<i>No answer</i>';
  return p.kind === 'who' ? nameOf(P, a) : esc(a);
}

function chips(c: HostViewCtx, done: string[], keys: string[] = c.pub.seats): string {
  const on = new Set(done);
  return keys
    .map((k) => who(c.players, k))
    .filter((p): p is Player => !!p)
    .map((p) => `<div class="lock-chip ${on.has(p.key) ? 'in' : ''}" style="--pc:${color(p.look)}">${avatar(p.look, 56)}<span>${esc(p.name)}</span><b>${on.has(p.key) ? '✓' : '…'}</b></div>`)
    .join('');
}

function answerCards(c: HostViewCtx): string {
  const p = c.pub;
  const P = c.players;
  return `<div class="oo-cards n${p.panel.length}">${(p.panel as string[])
    .map((k, i) => {
      const pl = who(P, k);
      const a = p.answers?.[k];
      const long = p.kind === 'text' && String(a ?? '').length > 16;
      return `<div class="oo-card ${long ? 'long' : ''}" style="--pc:${pl ? color(pl.look) : '#888'};animation-delay:${i * 0.35}s">
        <div class="oo-name">${pl ? avatar(pl.look, 60) : ''}<span>${nameOf(P, k)}</span></div>
        <b>${answerText(p, P, k)}</b>
      </div>`;
    })
    .join('')}</div>`;
}

function boardHead(p: any): string {
  if (p.phase === 'show') return `<div class="kicker">Round ${p.round + 1} of ${p.rounds}</div><h1 class="oo-q wait">${p.team === null ? "Here's what you all said…" : `Here's what the ${CREW_NAMES[p.team]} said…`}</h1>`;
  return `<div class="kicker">${p.team === null ? 'Most of you were' : p.panel.length > 2 ? 'Most of them were' : 'Just one of them was'} asked</div><h1 class="oo-q pop">${esc(p.question)}</h1>`;
}

function boardFoot(c: HostViewCtx): string {
  const p = c.pub;
  if (p.phase === 'show') return '<p class="oo-say">One of these is an answer to a different question.</p>';
  if (p.team !== null) {
    if (p.phase === 'talk') return `<p class="oo-say"><b>Interrogate the ${CREW_NAMES[p.team]}.</b> They explain their answers, everyone else asks the questions.</p><p class="oo-say muted">${plural(p.ready.length, 'player')} of ${p.seats.length} ready to vote</p>`;
    return `<p class="oo-say"><b>Who had the different question?</b> The other teams vote.</p><div class="lock-row mid tiny">${chips(c, p.voted, p.voters)}</div>`;
  }
  if (p.phase === 'talk') return `<p class="oo-say"><b>Talk it out.</b> Explain your answer, then tap Ready on your phone.</p><div class="lock-row mid">${chips(c, p.ready)}</div>`;
  return `<p class="oo-say"><b>Who's the odd one in?</b> Vote on your phone.</p><div class="lock-row mid">${chips(c, p.voted)}</div>`;
}

/** Everyone who got votes, most first, with the voters under them. */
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

/** The start of a round when teams take turns: who's on the spot. */
function crowdReady(c: HostViewCtx): string {
  const p = c.pub;
  const rules = `<h1 class="title-l">Odd One In</h1><ol class="rules small-rules"><li>One team is on the spot. They answer a question in secret, on their phone.</li><li>One of them gets a <b>slightly different question</b>. Nobody's told, not even them.</li><li>See the answers, ask them questions, then the <b>other teams vote</b> for the odd one.</li><li>Spot them: <b>${CROWD_POINTS.spot}</b>, and <b>${CROWD_POINTS.mates}</b> for the rest of their team. Odd one: <b>${CROWD_POINTS.fool}</b> per person fooled, <b>${CROWD_POINTS.escape}</b> for escaping.</li></ol>`;
  return `${p.round === 0 ? rules : ''}<h1 class="${p.round === 0 ? 'title-m' : 'title-l'}">${CREW_NAMES[p.team]}, you're on the spot!</h1><div class="lock-row oo-spot">${(p.panel as string[]).map((k) => chip(c.players, k, 72)).join('')}</div>`;
}

const isBoard = (phase: string) => phase === 'show' || phase === 'talk' || phase === 'vote';
let shown = '';
let count = 0;

export const oddoneViews: GameViews = {
  host: {
    // The answers stay put while people talk and vote; only what's around them changes.
    key: (c) => `${c.pub.round}:${isBoard(c.pub.phase) ? 'board' : c.pub.phase}`,
    mount(el, c) {
      const p = c.pub;
      const P = c.players;
      count = 0;
      shown = p.phase;
      if (p.phase === 'ready') {
        c.sfx.whoosh();
        el.innerHTML = `<div class="intro">
          <div class="intro-badge">🤨</div>
          <div class="kicker">Round ${p.round + 1} of ${p.rounds}</div>
          ${p.team !== null ? crowdReady(c) : p.round === 0
            ? `<h1 class="title-l">Odd One In</h1><ol class="rules"><li>Answer the question on your phone. <b>Keep it to yourself!</b></li><li>One of you gets a <b>slightly different question</b>. Nobody's told, not even them.</li><li>See the answers, argue about them, then vote for the odd one.</li><li>Spot them: <b>${POINTS.spot}</b>. Odd one: <b>${POINTS.fool}</b> per person fooled, and <b>${POINTS.escape}</b> if you get away with it.</li></ol>`
            : '<h1 class="title-l">New question. Is it you this time?</h1>'}
        </div>`;
        return;
      }
      if (p.phase === 'answer') {
        count = p.sent.length;
        el.innerHTML = `<div class="intro">
          <div class="kicker">Round ${p.round + 1} of ${p.rounds}</div>
          <h1 class="title-l">${p.team === null ? 'Answer on your phone' : `${CREW_NAMES[p.team]}, answer in secret`}</h1>
          <p class="oo-say">Be honest, and don't read your question out loud.</p>
          <div class="lock-row mid">${chips(c, p.sent, p.panel)}</div>
        </div>`;
        return;
      }
      if (isBoard(p.phase)) {
        c.sfx.reveal();
        count = p.phase === 'talk' ? p.ready.length : p.voted.length;
        el.innerHTML = `<div class="oo-board"><div class="oo-head">${boardHead(p)}</div>${answerCards(c)}<div class="oo-foot">${boardFoot(c)}</div></div>`;
        return;
      }
      if (p.phase === 'verdict') {
        c.sfx.whoosh();
        el.innerHTML = `<div class="intro"><h1 class="title-l">The votes are in…</h1>${voteRows(c)}</div>`;
        return;
      }
      if (p.void) {
        c.sfx.bad();
        el.innerHTML = `<div class="intro"><div class="intro-badge">🤷</div><h1 class="title-l">Not enough answers</h1><p class="oo-say">Nobody scores this round.</p></div>`;
        return;
      }
      if (p.phase === 'reveal') {
        c.sfx.reveal();
        setTimeout(() => (p.caught ? c.sfx.good() : c.sfx.bad()), 500);
        const gains = (p.seats as string[]).filter((k) => p.last?.[k]);
        const odd = who(P, p.odd);
        el.innerHTML = `<div class="intro oo-reveal">
          <div class="kicker">The odd one in was</div>
          <h1 class="title-xl pop">${chip(P, p.odd, 120)}</h1>
          <p class="outcome ${p.caught ? 't-good' : 't-bad'}">${p.caught ? 'Caught!' : 'Got away with it!'}</p>
          <div class="oo-two">
            <div><small>${p.team === null ? 'Most of you' : 'The others'} were asked</small><b>${esc(p.question)}</b></div>
            <div class="odd" style="--pc:${odd ? color(odd.look) : '#888'}"><small>${nameOf(P, p.odd)} was asked</small><b>${esc(p.oddQuestion)}</b><p>and said “${answerText(p, P, p.odd)}”</p></div>
          </div>
          <div class="picks center ${gains.length > 6 ? 'many' : ''}">${gains.map((k) => `<div class="pick-chip right">${avatar(who(P, k)?.look ?? 0, 52)}<span class="nm">${nameOf(P, k)}</span><b>+${p.last[k]}</b></div>`).join('')}</div>
        </div>`;
      }
    },
    update(el, c) {
      const p = c.pub;
      if (p.phase === 'answer') {
        el.querySelector('.lock-row')!.innerHTML = chips(c, p.sent, p.panel);
        if (p.sent.length > count) c.sfx.lock();
        count = p.sent.length;
        return;
      }
      if (!isBoard(p.phase)) return;
      if (shown !== p.phase) {
        if (shown === 'show') {
          c.sfx.reveal();
          el.querySelector('.oo-head')!.innerHTML = boardHead(p);
        } else c.sfx.whoosh();
        shown = p.phase;
        count = 0;
      }
      el.querySelector('.oo-foot')!.innerHTML = boardFoot(c);
      const n = p.phase === 'talk' ? p.ready.length : p.phase === 'vote' ? p.voted.length : 0;
      if (n > count) c.sfx.lock();
      count = n;
    },
  },
  phone: phoneView(),
  share({ pub: p, priv, mine, players, send }) {
    const seated = mine.filter((k) => p.seats.includes(k));
    if (p.phase === 'answer' || p.phase === 'vote') {
      const acting = (p.phase === 'answer' ? p.panel : p.voters) as string[];
      const due = seated.filter((k) => acting.includes(k));
      if (!due.length) return p.phase === 'vote' ? { do: 'tv', title: 'They are voting on you', sub: 'Look innocent.' } : { do: 'tv', title: `The ${CREW_NAMES[p.team]} are answering`, sub: 'You vote on them next. Watch their faces.' };
      const keys = due.filter((k) => priv(k)?.[p.phase] == null);
      return keys.length ? { do: 'pass', keys } : { do: 'tv', title: 'All in!' };
    }
    if (p.phase !== 'talk') return { do: 'tv', sub: p.phase === 'show' ? 'Whose answer looks strange?' : '' };
    const ready = seated.every((k) => p.ready.includes(k));
    const asked = seated.filter((k) => p.panel.includes(k));
    const html = `<div class="screen oo-talk">
      <p class="kicker center-t">${asked.length ? "Forgot your question? Tap your name, and don't let anyone see." : 'Ask them anything. One of them had a different question.'}</p>
      <div class="share-peeks">${asked.map((k) => `<button class="pbtn" data-k="${k}">${avatar(who(players, k)?.look ?? 0, 34)}<span>${esc(who(players, k)?.name)}</span></button>`).join('')}</div>
      <button class="card-btn open hidden" data-card></button>
      ${ready ? '<p class="oo-readied">✓ Ready. Waiting for the others.</p>' : '<button class="btn primary huge" data-ready>Everyone\'s ready to vote</button>'}
    </div>`;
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
            card.innerHTML = `<small class="muted">${esc(who(players, k)?.name)}, you were asked</small><div class="oo-ask">${esc(priv(k)?.question)}</div><small class="muted">You said</small><b class="big">${answerText(p, players, k)}</b><small class="muted">Tap to hide</small>`;
            open(true);
          }),
        );
        card.addEventListener('click', () => open(false));
        el.querySelector('[data-ready]')?.addEventListener('click', () => send({ t: 'ready', round: p.round }, seated));
      },
    };
  },
};

function phoneView(): GameViews['phone'] {
  // What we last sent, until the host's state shows it arrived.
  let out: { step: string; data: Record<string, unknown>; at: number } | null = null;
  const step = (c: PhoneViewCtx) => `${c.me.key}:${c.pub.round}:${c.pub.phase}`;
  const landed = (c: PhoneViewCtx) => {
    const pr = c.priv ?? {};
    if (c.pub.phase === 'answer') return pr.answer != null;
    if (c.pub.phase === 'talk') return !!pr.ready;
    if (c.pub.phase === 'vote') return pr.vote != null;
    return false;
  };
  const send = (el: HTMLElement, c: PhoneViewCtx, data: Record<string, unknown>) => {
    const d = { ...data, round: c.pub.round };
    out = { step: step(c), data: d, at: Date.now() };
    c.send(d);
    view.mount(el, c);
  };
  const view: GameViews['phone'] = {
    key: (c) => `${step(c)}:${landed(c)}`,
    mount(el, c) {
      const p = c.pub;
      const pr = c.priv ?? {};
      const P = c.players;
      const sent = landed(c) || out?.step === step(c);
      if (pr.audience && p.phase !== 'reveal') return void (el.innerHTML = lookAtTv('Look at the TV!', "You're watching this one. Who do you think it is?"));

      const onSpot = (p.panel as string[]).includes(c.me.key);
      if (p.phase === 'answer') {
        if (!onSpot) return void (el.innerHTML = lookAtTv(`The ${CREW_NAMES[p.team]} are answering`, 'You vote on them next. Watch their faces.'));
        if (sent) return void (el.innerHTML = sentScreen('Answer in', 'Keep your question to yourself.'));
        if (p.kind === 'who') {
          pickList(el, {
            title: 'Your question',
            sub: pr.question,
            items: (p.seats as string[]).map((k) => ({ id: k, label: k === c.me.key ? `${who(P, k)?.name} (you)` : (who(P, k)?.name ?? '?'), icon: avatar(who(P, k)?.look ?? 0, 36) })),
            onPick: (id) => send(el, c, { t: 'answer', text: id }),
          });
          // The question is the main thing here, not a footnote.
          el.querySelector('.sub')!.className = 'oo-ask';
          return;
        }
        const draft = { get: () => c.draft.get(`a${p.round}`), set: (v: string) => c.draft.set(`a${p.round}`, v) };
        textForm(el, {
          title: 'Your question',
          above: `<div class="oo-ask">${esc(pr.question)}</div>`,
          placeholder: p.kind === 'number' ? 'A number' : 'Your answer',
          max: p.kind === 'number' ? 9 : ANSWER_MAX,
          button: 'Send answer',
          draft,
          onSubmit: (text) => send(el, c, { t: 'answer', text }),
        });
        if (p.kind === 'number') {
          const input = el.querySelector<HTMLInputElement>('.tin')!;
          input.inputMode = 'numeric';
          // Runs after the form's own listener, so the draft is saved clean too.
          input.addEventListener('input', () => {
            input.value = input.value.replace(/\D/g, '');
            draft.set(input.value);
          });
        }
        return;
      }
      if (p.phase === 'talk') {
        el.innerHTML = `<div class="screen oo-talk">
          <p class="kicker">${onSpot ? 'Explain yourself' : 'Interrogate them'}</p>
          ${onSpot ? '<button class="card-btn" data-peek></button>' : '<p class="oo-ask">One of them had a different question. Ask them anything.</p>'}
          ${sent ? '<p class="oo-readied">✓ Ready. Waiting for the others.</p>' : '<button class="btn primary huge" data-ready>Ready to vote</button>'}
        </div>`;
        el.querySelector('[data-ready]')?.addEventListener('click', () => send(el, c, { t: 'ready' }));
        const peek = el.querySelector<HTMLButtonElement>('[data-peek]');
        if (!peek) return;
        const draw = (open: boolean) => {
          peek.classList.toggle('open', open);
          peek.innerHTML = open
            ? `<small class="muted">You were asked</small><div class="oo-ask">${esc(pr.question)}</div><small class="muted">You said</small><b class="big">${answerText(p, P, c.me.key)}</b><small class="muted">Tap to hide</small>`
            : '<span class="big">🙈</span><b>Tap to check your question</b><small class="muted">Does it match the one on the TV? Don\'t let anyone see.</small>';
        };
        draw(false);
        peek.addEventListener('click', () => draw(!peek.classList.contains('open')));
        return;
      }
      if (p.phase === 'vote') {
        if (!(p.voters as string[]).includes(c.me.key)) return void (el.innerHTML = lookAtTv('They are voting on you', 'Look innocent.'));
        if (sent) return void (el.innerHTML = sentScreen('Vote in', pr.vote ? `You voted for ${who(P, pr.vote)?.name ?? '?'}.` : ''));
        return pickList(el, {
          title: "Who's the odd one in?",
          sub: p.team === null ? 'If you think it’s you, vote for someone else and look confident.' : 'Whose answer fits a different question?',
          items: (p.panel as string[]).filter((k) => k !== c.me.key).map((k) => ({ id: k, label: who(P, k)?.name ?? '?', icon: avatar(who(P, k)?.look ?? 0, 36) })),
          onPick: (id) => send(el, c, { t: 'vote', target: id }),
        });
      }
      if (p.phase === 'reveal' && !p.void) {
        const got = p.last?.[c.me.key] ?? 0;
        const wasMe = p.odd === c.me.key;
        const line = wasMe ? (p.caught ? 'You were the odd one, and they caught you.' : 'You were the odd one, and you got away with it!') : `It was ${who(P, p.odd)?.name ?? '?'}.`;
        const face = pr.audience ? '👀' : wasMe ? '🤨' : got ? '🎉' : '😵';
        return void (el.innerHTML = `<div class="screen center ${got ? 'good-bg' : pr.audience ? '' : 'bad-bg'}"><div class="result-face">${face}</div>${pr.audience ? '' : `<h1 class="big">${got ? `+${got}` : 'No points'}</h1>`}<p>${esc(line)}</p></div>`);
      }
      el.innerHTML = p.phase === 'show' ? lookAtTv('Look at the TV!', 'Whose answer looks strange?') : lookAtTv();
    },
    update(_el, c) {
      // Something we sent never reached the host: send it again.
      if (out && out.step === step(c) && !landed(c) && Date.now() - out.at > 2000) {
        out.at = Date.now();
        c.send(out.data);
      }
    },
  };
  return view;
}
