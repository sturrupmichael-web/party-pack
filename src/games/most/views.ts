import type { GameViews, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar, color } from '../../ui/avatars';
import { listNames as list, lookAtTv, plural } from '../../ui/common';
import { pickList, sentScreen, yesNo } from '../../ui/components';
import { esc } from '../../ui/dom';
import { DEFENCE_POINTS, MATCH_POINTS, TIE_POINTS } from './logic';

const who = (P: Player[], k: string | null | undefined) => P.find((p) => p.key === k);
const name = (P: Player[], k: string | null | undefined) => who(P, k)?.name ?? 'Someone';
const chip = (P: Player[], k: string, size = 64) => {
  const p = who(P, k);
  return p ? `<span class="pchip" style="--pc:${color(p.look)}">${avatar(p.look, size)}<b>${esc(p.name)}</b></span>` : '';
};
const names = (P: Player[], keys: string[]) => list(keys.map((k) => name(P, k)));
const chips = (P: Player[], keys: string[], size = 64) => keys.map((k) => chip(P, k, size)).join(' ');
const kicker = (p: any) => `<div class="kicker">${p.lastRound ? 'Last round' : `Round ${p.round + 1}`} · Most likely to…</div>`;

function lockRow(P: Player[], keys: string[], done: string[]): string {
  return keys
    .map((k) => who(P, k))
    .filter((p): p is Player => !!p)
    .map((p) => {
      const on = done.includes(p.key);
      return `<div class="lock-chip ${on ? 'in' : ''}" style="--pc:${color(p.look)}">${avatar(p.look, 56)}<span>${esc(p.name)}</span><b>${on ? '✓' : '…'}</b></div>`;
    })
    .join('');
}

/** One column per picked player, with the faces of everyone who picked them. */
function voteCards(P: Player[], p: any): string {
  const by: Record<string, string[]> = {};
  for (const [v, t] of Object.entries(p.votes as Record<string, string>)) (by[t] ??= []).push(v);
  const rows = Object.entries(by).sort((a, b) => b[1].length - a[1].length);
  // A crowd's votes: smaller cards on as many rows as it takes, voters as faces.
  const many = Object.keys(p.votes).length > 8;
  return `<div class="ml-cards ${many ? 'many' : ''}">${rows
    .map(([k, vs], i) => {
      const t = who(P, k);
      return `<div class="ml-card ${p.picked.includes(k) ? 'top' : ''}" style="--pc:${color(t?.look ?? 0)};animation-delay:${(rows.length - 1 - i) * (many ? 0.15 : 0.35)}s">
        ${avatar(t?.look ?? 0, many ? 72 : 110)}<b>${esc(name(P, k))}</b><em>${plural(vs.length, 'vote')}</em>
        <div class="ml-by">${vs.map((v) => `<span>${avatar(who(P, v)?.look ?? 0, 40, name(P, v))}${v === k ? 'Themselves!' : many ? '' : esc(name(P, v))}</span>`).join('')}</div>
      </div>`;
    })
    .join('')}</div>`;
}

function crowdLine(P: Player[], crowd: string[]): string {
  if (!crowd.length) return '';
  const n: Record<string, number> = {};
  for (const k of crowd) n[k] = (n[k] ?? 0) + 1;
  return `<p class="crowd">Audience: ${Object.entries(n)
    .sort((a, b) => b[1] - a[1])
    .map(([k, c]) => `${esc(name(P, k))} ${c}`)
    .join(' · ')}</p>`;
}

/** How many of a player's titles fit on their final card. */
const TITLES_SHOWN = 4;

function finalCards(P: Player[], p: any): string {
  const seats = (p.seats as string[]).filter((k) => who(P, k)).sort((a, b) => p.titles[b].length - p.titles[a].length);
  const many = seats.length > 8;
  const fits = many ? 2 : TITLES_SHOWN;
  return `<div class="ml-final ${many ? 'many' : ''}" style="--cols:${many ? 5 : seats.length <= 4 ? seats.length : Math.ceil(seats.length / 2)}">${seats
    .map((k, i) => {
      const t = p.titles[k] as string[];
      return `<div class="ml-sum" style="--pc:${color(who(P, k)!.look)};animation-delay:${i * (many ? 0.06 : 0.15)}s">${chip(P, k, many ? 40 : 56)}
        ${t.length ? `<ul>${t.slice(0, fits).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>${t.length > fits ? `<small>and ${t.length - fits} more</small>` : ''}` : '<p class="muted">Got away with everything. Suspicious.</p>'}
      </div>`;
    })
    .join('')}</div>`;
}

let lastIn = 0;

export const mostViews: GameViews = {
  host: {
    key: (c) => `${c.pub.round}:${c.pub.phase}`,
    mount(el, c) {
      const p = c.pub;
      const P = c.players;
      lastIn = 0;
      if (p.phase === 'intro') {
        c.sfx.whoosh();
        el.innerHTML = `<div class="intro">
          <div class="intro-badge">🎅</div>
          <h1 class="title-l">Most Likely To</h1>
          <ol class="rules"><li>Secretly pick who fits the prompt best. Yes, you can pick yourself.</li><li>Match the most popular pick for <b>${MATCH_POINTS}</b>, or <b>${TIE_POINTS}</b> if it's a tie.</li><li>Whoever gets picked has a minute to <b>defend themselves</b>.</li><li>If the table buys it, they get <b>${DEFENCE_POINTS}</b>.</li><li>We play for about 20 minutes. Most points wins.</li></ol>
        </div>`;
        return;
      }
      if (p.phase === 'vote') {
        lastIn = p.voted.length;
        c.sfx.reveal();
        el.innerHTML = `<div class="intro">
          ${kicker(p)}
          <h1 class="ml-prompt pop">${esc(p.prompt)}</h1>
          <p class="rules">Vote on your phone. No conferring!</p>
          <div class="lock-row ml-row">${lockRow(P, p.seats, p.voted)}</div>
        </div>`;
        return;
      }
      if (p.phase === 'reveal') {
        c.sfx.reveal();
        const any = Object.keys(p.votes).length > 0;
        const all = p.picked.length === 1 && Object.keys(p.votes).length > 2 && Object.values(p.votes).every((v) => v === p.picked[0]);
        const line = !any
          ? 'Nobody voted. Cowards.'
          : !p.picked.length
            ? 'No two of you agree! Nobody scores.'
            : p.picked.length > 1
              ? `It's a tie! +${TIE_POINTS} for picking ${p.picked.length > 2 ? 'any' : 'either'} of them.`
              : `${all ? "Unanimous! It's" : "It's"} ${esc(name(P, p.picked[0]))}. +${MATCH_POINTS} for everyone who said so.`;
        setTimeout(() => (p.picked.length ? c.sfx.good() : c.sfx.bad()), 700);
        el.innerHTML = `<div class="intro">
          ${kicker(p)}
          <h1 class="ml-prompt mid">${esc(p.prompt)}</h1>
          ${any ? voteCards(P, p) : ''}
          <p class="outcome">${line}</p>
          ${crowdLine(P, p.crowd ?? [])}
        </div>`;
        return;
      }
      if (p.phase === 'defend') {
        c.sfx.whoosh();
        const tie = p.picked.length > 1;
        const face = p.picked.length > 3 ? 72 : 110;
        const accusers = Object.entries(p.votes as Record<string, string>)
          .filter(([v, t]) => p.picked.includes(t) && !p.picked.includes(v))
          .map(([v]) => v);
        el.innerHTML = `<div class="intro">
          ${kicker(p)}
          <h1 class="ml-prompt mid">${esc(p.prompt)}</h1>
          <div class="ml-floor">${chips(P, p.picked, face)}</div>
          <h2 class="title-m">${tie ? 'Argue why it’s not you.' : 'The floor is yours. Defend yourself!'}</h2>
          ${accusers.length ? `<p class="ml-back">${esc(names(P, accusers))}: you said it, so what's the evidence?</p>` : ''}
          <p class="muted">Tap “I rest my case” on your phone when you're done.</p>
        </div>`;
        return;
      }
      if (p.phase === 'verdict') {
        lastIn = p.judged.length;
        c.sfx.reveal();
        el.innerHTML = `<div class="intro">
          ${kicker(p)}
          <h1 class="ml-prompt mid">${esc(p.prompt)}</h1>
          <div class="ml-floor">${chips(P, p.picked, 110)}</div>
          <h2 class="title-m">${p.picked.length > 1 ? 'So who is it really?' : 'Do you buy it?'}</h2>
          <div class="lock-row ml-row">${juryRow(P, p)}</div>
        </div>`;
        return;
      }
      if (p.phase === 'result') {
        const tie = p.picked.length > 1;
        const ok = p.cleared.length > 0;
        const votes = Object.values(p.jury as Record<string, string>);
        const n = (v: string) => votes.filter((x) => x === v).length;
        (ok ? c.sfx.good : c.sfx.bad).call(c.sfx);
        const blamed = (p.picked as string[]).filter((k) => !p.cleared.includes(k));
        const stamp = tie ? (ok ? `It's ${esc(names(P, blamed))}` : 'All as bad as each other') : ok ? 'We buy it' : 'Not buying it';
        const tally = !votes.length
          ? 'Nobody gave a verdict.'
          : tie
            ? (p.picked as string[]).map((k) => `${esc(name(P, k))} ${n(k)}`).join(' · ')
            : `${n('yes')} bought it, ${n('no')} did not.`;
        el.innerHTML = `<div class="intro">
          ${kicker(p)}
          <h1 class="ml-prompt mid">${esc(p.prompt)}</h1>
          <div class="ml-floor">${chips(P, p.picked, 110)}</div>
          <div class="stamp ${ok && !tie ? 'good' : 'bad'}">${stamp}</div>
          <p class="outcome ml-tally">${tally}${ok ? ` <span class="t-good">+${DEFENCE_POINTS} for ${esc(names(P, p.cleared))}.</span>` : ''}</p>
        </div>`;
        return;
      }
      c.sfx.fanfare();
      el.innerHTML = `<div class="intro ml-end"><div class="kicker">It's official. Most likely to…</div>${finalCards(P, p)}</div>`;
    },
    update(el, c) {
      const p = c.pub;
      if (p.phase !== 'vote' && p.phase !== 'verdict') return;
      const n = (p.phase === 'vote' ? p.voted : p.judged).length;
      const row = el.querySelector('.lock-row');
      if (row && n !== lastIn) row.innerHTML = p.phase === 'vote' ? lockRow(c.players, p.seats, p.voted) : juryRow(c.players, p);
      if (n > lastIn) c.sfx.lock();
      lastIn = n;
    },
  },
  phone: phoneView(),
  share({ pub: p, priv, mine, players }) {
    const seated = mine.filter((k) => p.seats.includes(k));
    if (p.phase === 'vote') {
      const keys = seated.filter((k) => priv(k)?.vote == null);
      return keys.length ? { do: 'pass', keys } : { do: 'tv', title: 'All in!' };
    }
    const talking = seated.filter((k) => p.picked.includes(k) && !p.rested.includes(k));
    if (p.phase === 'reveal' && talking.length) return { do: 'tv', title: `They picked ${names(players, talking)}!`, sub: 'Get that defence ready.' };
    if (p.phase === 'defend') {
      if (talking.length) return { do: 'each', keys: talking };
      return { do: 'tv', title: 'Listen up', sub: 'Next you decide if you buy it.' };
    }
    if (p.phase === 'verdict') {
      const keys = seated.filter((k) => !p.picked.includes(k) && priv(k)?.jury == null);
      if (keys.length) return { do: 'each', keys };
    }
    return { do: 'tv' };
  },
};

function juryRow(P: Player[], p: any): string {
  return lockRow(P, (p.seats as string[]).filter((k) => !p.picked.includes(k)), p.judged);
}

function phoneView(): GameViews['phone'] {
  // The input we last sent and when, so one that got lost can be sent again.
  let sent = { step: '', data: null as unknown, at: 0 };
  const step = (c: PhoneViewCtx) => `${c.me.key}:${c.pub.round}:${c.pub.phase}`;
  /** The host has our answer for this step. */
  const got = (c: PhoneViewCtx) => {
    const p = c.pub;
    if (p.phase === 'vote') return c.priv?.vote != null;
    if (p.phase === 'verdict') return c.priv?.jury != null;
    return p.phase === 'defend' && p.rested.includes(c.me.key);
  };
  const view: GameViews['phone'] = {
    key: (c) => `${step(c)}:${got(c)}:${sent.step === step(c)}`,
    mount(el, c) {
      const p = c.pub;
      const P = c.players;
      const answered = got(c) || sent.step === step(c);
      const send = (data: Record<string, unknown>) => {
        const full = { ...data, round: p.round };
        c.send(full);
        sent = { step: step(c), data: full, at: Date.now() };
        view.mount(el, c);
      };
      const label = (k: string) => (k === c.me.key ? 'Me' : name(P, k));
      const people = (keys: string[]) =>
        keys.filter((k) => who(P, k)).map((k) => ({ id: k, label: label(k), icon: avatar(who(P, k)!.look, 40) }));
      const picked = p.picked as string[];
      const mine = picked.includes(c.me.key);
      const audience = !!c.priv?.audience;

      if (p.phase === 'vote') {
        const pick = c.priv?.vote ?? (sent.step === step(c) ? (sent.data as any).pick : null);
        if (answered) return void (el.innerHTML = sentScreen(pick === c.me.key ? 'You said yourself' : `You said ${name(P, pick)}`, 'Keep it to yourself for now.'));
        pickList(el, { title: 'Most likely to…', sub: p.prompt, items: people(p.seats), cols: p.seats.length > 6 ? 2 : 1, onPick: (id) => send({ t: 'vote', pick: id }) });
        el.firstElementChild!.classList.add('ml-ask');
        return;
      }
      if (p.phase === 'reveal') {
        if (mine) return void (el.innerHTML = `<div class="screen center"><div class="result-face">🫵</div><h1 class="big">They picked you!</h1><p>${p.last?.[c.me.key] ? `And you agreed: +${p.last[c.me.key]}. ` : ''}Get your defence ready.</p></div>`);
        const n = p.last?.[c.me.key] ?? 0;
        if (n) return void (el.innerHTML = `<div class="screen center good-bg"><div class="result-face">🎉</div><h1 class="big">+${n}</h1><p>You matched the table.</p></div>`);
        return void (el.innerHTML = lookAtTv());
      }
      if (p.phase === 'defend') {
        if (!mine) return void (el.innerHTML = lookAtTv(`${names(P, picked)} ${picked.length > 1 ? 'have' : 'has'} the floor`, audience ? '' : "Listen up. You'll decide if you buy it."));
        if (answered) return void (el.innerHTML = sentScreen('Case rested', 'Now see if they bought it.'));
        const others = picked.filter((k) => k !== c.me.key);
        el.innerHTML = `<div class="screen center"><p class="kicker">Most likely to…</p><div class="clue-mid">${esc(p.prompt)}</div>
          <h1 class="big">${others.length ? `Convince them it's ${esc(list(others.map((k) => name(P, k))).replace(/ and /g, ' or '))}` : 'Defend yourself!'}</h1>
          <p class="muted">Talk them round for +${DEFENCE_POINTS}.</p>
          <button class="btn primary huge" data-rest>I rest my case</button></div>`;
        el.querySelector('[data-rest]')!.addEventListener('click', () => send({ t: 'rest' }));
        return;
      }
      if (p.phase === 'verdict') {
        if (mine) return void (el.innerHTML = lookAtTv('The table is deciding…', 'Look innocent.'));
        if (audience) return void (el.innerHTML = lookAtTv());
        if (answered) return void (el.innerHTML = sentScreen('Verdict in'));
        if (picked.length > 1) {
          pickList(el, { title: 'Who is it really?', sub: p.prompt, items: people(picked), cols: 1, onPick: (id) => send({ t: 'jury', pick: id }) });
          el.firstElementChild!.classList.add('ml-ask');
          return;
        }
        yesNo(el, { title: `Did ${name(P, picked[0])} talk their way out of it?`, yes: 'I buy it', no: 'Nope', onPick: (yes) => send({ t: 'jury', pick: yes ? 'yes' : 'no' }) });
        el.firstElementChild!.classList.add('ml-jury');
        return;
      }
      if (p.phase === 'result' && mine) {
        const ok = p.cleared?.includes(c.me.key);
        return void (el.innerHTML = ok
          ? `<div class="screen center good-bg"><div class="result-face">😇</div><h1 class="big">+${DEFENCE_POINTS}</h1><p>You got away with it!</p></div>`
          : `<div class="screen center bad-bg"><div class="result-face">🫣</div><h1 class="big">They're not buying it</h1></div>`);
      }
      if (p.phase === 'final') {
        const n = p.titles?.[c.me.key]?.length;
        if (n != null) return void (el.innerHTML = lookAtTv(n ? `You were picked ${n === 1 ? 'once' : `${n} times`}` : 'Never picked!', n ? 'Look at the TV for the full record.' : 'Nobody is that innocent.'));
      }
      el.innerHTML = lookAtTv();
    },
    update(_el, c) {
      if (sent.step !== step(c) || got(c) || Date.now() - sent.at < 2000) return;
      sent.at = Date.now();
      c.send(sent.data);
    },
  };
  return view;
}
