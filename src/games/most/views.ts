import type { GameViews, Pad, PadPeek, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar, color } from '../../ui/avatars';
import { listNames as list, lookAtTv, plural } from '../../ui/common';
import { pickList, sentScreen } from '../../ui/components';
import { themed } from '../../core/theme';
import { esc } from '../../ui/dom';
import { meet } from '../../ui/meet';
import { BET_LOSS, BET_TIE, BET_WIN, MATCH_POINTS, TIE_POINTS } from './logic';

const who = (P: Player[], k: string | null | undefined) => P.find((p) => p.key === k);
const name = (P: Player[], k: string | null | undefined) => who(P, k)?.name ?? 'Someone';
const chip = (P: Player[], k: string, size = 64) => {
  const p = who(P, k);
  return p ? `<span class="pchip" style="--pc:${color(p.look)}">${avatar(p.look, size)}<b>${esc(p.name)}</b></span>` : '';
};
const names = (P: Player[], keys: string[]) => list(keys.map((k) => name(P, k)));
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

const signed = (n: number) => (n < 0 ? `−${-n}` : `+${n}`);
const BET_OFF = `🎲 Bet it's me: win ${BET_WIN} or lose ${BET_LOSS}`;
const BET_ON = "🎲 Betting it's me!";

/** Everyone who bet on themselves, wrong ones first and the most votes last. */
function betCards(P: Player[], p: any): string {
  const votes = (k: string) => Object.values(p.votes).filter((x) => x === k).length;
  const right = (k: string) => p.picked.includes(k);
  const keys = Object.keys(p.bets).sort((a, b) => Number(right(a)) - Number(right(b)) || votes(a) - votes(b));
  const many = keys.length > 6;
  return `<div class="ml-cards ml-bets ${many ? 'many' : ''}">${keys
    .map((k, i) => `<div class="ml-card ${right(k) ? 'top' : 'miss'}" style="--pc:${color(who(P, k)?.look ?? 0)};animation-delay:${0.4 + i * (many ? 0.25 : 0.7)}s">
        ${avatar(who(P, k)?.look ?? 0, many ? 72 : 110)}<b>${esc(name(P, k))}</b><em>${votes(k) ? plural(votes(k), 'vote') : 'Not one vote!'}</em>
        <strong>${p.bets[k] ? signed(p.bets[k]) : 'Nothing left to lose'}</strong>
      </div>`)
    .join('')}</div>`;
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

// ---- The host's phone --------------------------------------------------------------
const pad: GameViews['pad'] = ({ pub: p, priv: h, players: P }): Pad => {
  const picked = p.picked as string[];
  const after = p.lastRound ? 'Show the final list' : 'Next prompt';
  switch (p.phase) {
    case 'teams':
      return { title: 'Introduce the players', tip: 'Everyone plays for themselves in this one.', next: 'Show the rules' };
    case 'rules':
      return { title: 'Go through the rules', tip: 'They vote on phones. You read out the prompts and show the votes.', next: 'Start the game' };
    case 'vote': {
      const left = (p.seats as string[]).filter((k) => !p.voted.includes(k)).length;
      return {
        title: 'Read it out',
        say: `Most likely to ${p.prompt}`,
        tip: left ? `Waiting for ${left} of ${p.seats.length} votes. You can move on without them.` : 'Everyone has voted.',
        peeks: ((h.handed ?? []) as string[])
          .filter((k) => !p.voted.includes(k))
          .map((k): PadPeek => ({ key: k, name: name(P, k), kicker: 'Most likely to…', text: p.prompt, choices: (p.seats as string[]).map((x) => ({ id: `vote:${k}:${x}`, label: x === k ? 'Me' : name(P, x) })), extra: { id: ':bet', label: BET_OFF, on: BET_ON } })),
        next: 'Show the votes',
      };
    }
    case 'reveal':
      return { title: picked.length ? `${names(P, picked)}${picked.length > 1 ? ': a tie!' : '!'}` : 'No two people agree', tip: 'Take your time. Move on when the room is ready.', next: p.anyBets ? 'Show who bet on themselves' : after };
    case 'bets': {
      const right = Object.keys(p.bets).filter((k) => picked.includes(k));
      const wrong = Object.keys(p.bets).filter((k) => !picked.includes(k));
      return { title: 'They bet on themselves!', tip: [right.length && `Right: ${names(P, right)}.`, wrong.length && `Wrong: ${names(P, wrong)}.`].filter(Boolean).join(' '), next: after };
    }
    default:
      return { title: 'That’s the game!', tip: 'Read out the best ones.', next: 'Finish' };
  }
};

export const mostViews: GameViews = {
  pad,
  host: {
    key: (c) => String(c.pub.step),
    mount(el, c) {
      const p = c.pub;
      const P = c.players;
      lastIn = 0;
      if (p.phase === 'teams') {
        c.sfx.whoosh();
        el.innerHTML = meet('👉 Most Likely To', P, [{ color: '#ffb703', keys: p.seats }]);
        return;
      }
      if (p.phase === 'rules') {
        c.sfx.whoosh();
        el.innerHTML = `<div class="intro">
          <div class="intro-badge">${themed({ normal: '👉', christmas: '🎅', newyear: '🥳' })}</div>
          <h1 class="title-l">Most Likely To</h1>
          <ol class="rules"><li>Secretly pick who fits the prompt best. Yes, you can pick yourself.</li><li>Match the most popular pick for <b>${MATCH_POINTS}</b>, or <b>${TIE_POINTS}</b> if it's a tie.</li><li>Think it's you? Secretly <b>bet on yourself</b> as you vote.</li><li>Top pick wins <b>${BET_WIN}</b> (<b>${BET_TIE}</b> in a tie). Anyone else who bet loses <b>${BET_LOSS}</b>.</li><li>We play for about 20 minutes. Most points wins.</li></ol>
        </div>`;
        return;
      }
      if (p.phase === 'vote') {
        lastIn = p.voted.length;
        c.sfx.reveal();
        el.innerHTML = `<div class="intro">
          ${kicker(p)}
          <h1 class="ml-prompt pop">${esc(p.prompt)}</h1>
          <p class="rules">Vote on your phone. Think it's you? Bet on it.</p>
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
      if (p.phase === 'bets') {
        const n = Object.keys(p.bets).length;
        const any = Object.keys(p.bets).some((k) => p.picked.includes(k));
        c.sfx.whoosh();
        setTimeout(() => (any ? c.sfx.good() : c.sfx.bad()), 400 + (n - 1) * (n > 6 ? 250 : 700));
        el.innerHTML = `<div class="intro">
          ${kicker(p)}
          <h1 class="ml-prompt mid">${esc(p.prompt)}</h1>
          <h2 class="title-m ml-bet-title">🎲 ${n === 1 ? 'Somebody' : `${n} people`} bet on themselves…</h2>
          ${betCards(P, p)}
        </div>`;
        return;
      }
      c.sfx.fanfare();
      el.innerHTML = `<div class="intro ml-end"><div class="kicker">It's official. Most likely to…</div>${finalCards(P, p)}</div>`;
    },
    update(el, c) {
      const p = c.pub;
      if (p.phase !== 'vote') return;
      const n = p.voted.length;
      const row = el.querySelector('.lock-row');
      if (row && n !== lastIn) row.innerHTML = lockRow(c.players, p.seats, p.voted);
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
    const picked = seated.filter((k) => p.picked.includes(k));
    if (p.phase === 'reveal' && picked.length) return { do: 'tv', title: `They picked ${names(players, picked)}!` };
    return { do: 'tv' };
  },
};

function phoneView(): GameViews['phone'] {
  // The input we last sent and when, so one that got lost can be sent again.
  let sent = { step: '', data: null as unknown, at: 0 };
  const step = (c: PhoneViewCtx) => `${c.me.key}:${c.pub.step}`;
  /** The host has our answer for this step. */
  const got = (c: PhoneViewCtx) => c.pub.phase === 'vote' && c.priv?.vote != null;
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

      if (p.phase === 'vote') {
        const pick = c.priv?.vote ?? (sent.step === step(c) ? (sent.data as any).pick : null);
        if (answered) return void (el.innerHTML = sentScreen(pick === c.me.key ? 'You said yourself' : `You said ${name(P, pick)}`, (c.priv?.bet || (sent.step === step(c) && (sent.data as any).bet)) ? 'And you bet on yourself. Say nothing!' : 'Keep it to yourself for now.'));
        let bet = false;
        pickList(el, { title: 'Most likely to…', sub: p.prompt, items: people(p.seats), cols: p.seats.length > 6 ? 2 : 1, onPick: (id) => send({ t: 'vote', pick: id, bet }) });
        const ask = el.firstElementChild!;
        ask.classList.add('ml-ask');
        if (c.priv?.audience) return;
        ask.querySelector('.pgrid')!.insertAdjacentHTML('beforebegin', `<button class="bet-toggle" data-bet aria-pressed="false">${BET_OFF}</button>`);
        const toggle = ask.querySelector<HTMLButtonElement>('[data-bet]')!;
        toggle.addEventListener('click', () => {
          bet = !bet;
          toggle.classList.toggle('on', bet);
          toggle.setAttribute('aria-pressed', String(bet));
          toggle.textContent = bet ? BET_ON : BET_OFF;
        });
        return;
      }
      if (p.phase === 'reveal') {
        if (mine) return void (el.innerHTML = `<div class="screen center"><div class="result-face">🫵</div><h1 class="big">They picked you!</h1><p>${p.last?.[c.me.key] ? `And you agreed: +${p.last[c.me.key]}.` : 'Look at the TV to see who.'}</p></div>`);
        const n = p.last?.[c.me.key] ?? 0;
        if (n) return void (el.innerHTML = `<div class="screen center good-bg"><div class="result-face">🎉</div><h1 class="big">+${n}</h1><p>You matched the table.</p></div>`);
        return void (el.innerHTML = lookAtTv());
      }
      const won = p.phase === 'bets' ? p.bets[c.me.key] : undefined;
      if (won !== undefined) {
        const right = picked.includes(c.me.key);
        return void (el.innerHTML = `<div class="screen center ${right ? 'good-bg' : 'bad-bg'}"><div class="result-face">${right ? '🎲' : '🫣'}</div><h1 class="big">${won ? signed(won) : 'Nothing left to lose'}</h1><p>${right ? 'You called it!' : 'You bet on yourself. The table disagreed.'}</p></div>`);
      }
      if (p.phase === 'over') {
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
