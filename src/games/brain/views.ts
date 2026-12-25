import type { GameViews, HostViewCtx, PhoneViewCtx } from '../../core/game';
import type { Player } from '../../core/room';
import { avatar, color } from '../../ui/avatars';
import { CREW_NAMES } from '../../core/share';
import { lookAtTv } from '../../ui/common';
import { pickList, sentScreen, textForm } from '../../ui/components';
import { esc } from '../../ui/dom';
import { ANSWER_MAX, DUO_POINTS, OPEN_POINTS, WIN_BONUS, tierFor } from './logic';

const TEAM_COLORS = ['#ff6b6b', '#5fd98f', '#ffd166', '#8fd3ff'];
const tc = (t: number) => TEAM_COLORS[t % TEAM_COLORS.length];

const who = (P: Player[], k: string) => P.find((p) => p.key === k);
const nameOf = (P: Player[], k: string) => who(P, k)?.name ?? 'Someone';
const face = (P: Player[], k: string, size: number) => {
  const p = who(P, k);
  return p ? avatar(p.look, size, p.name) : '';
};
/** "Ana & Ben" (escaped). */
const names = (P: Player[], keys: string[]) => keys.map((k) => esc(nameOf(P, k))).join(' &amp; ');
/** A team's name: the pair themselves, or a big team's own. */
const teamName = (P: Player[], p: any, i: number, keys: string[]) => (p.crews ? CREW_NAMES[i] : names(P, keys));
const listed = (P: Player[], keys: string[]) => keys.map((k) => esc(nameOf(P, k))).join(', ');

// ---- TV ------------------------------------------------------------------------
const kicker = (p: any) => `<div class="kicker">${p.last ? '<b class="sb-last">Last round, double points</b>' : `Round ${p.round + 1}`} · ${p.worth} for a match</div>`;

const teamsRow = (c: HostViewCtx) =>
  `<div class="sb-teams ${c.pub.crews ? 'crews' : ''}">${(c.pub.teams as any[])
    .map((t, i) => `<div class="sb-team pop" style="--tc:${tc(i)}">${c.pub.crews ? `<h2>${CREW_NAMES[i]}</h2>` : ''}${(t.members as string[]).map((k) => `<div>${face(c.players, k, c.pub.crews ? 60 : 96)}<b>${esc(nameOf(c.players, k))}</b></div>`).join('')}</div>`)
    .join('')}</div>`;

const lockRow = (c: HostViewCtx) =>
  (c.pub.teams as any[])
    .map(
      (t, i) =>
        `<div class="sb-locks" style="--tc:${tc(i)}">${(t.pair as string[])
          .map((k, n) => {
            const p = who(c.players, k);
            const done = c.pub.sent.includes(k);
            return `<div class="lock-chip ${done ? 'in' : ''}" style="--pc:${p ? color(p.look) : '#888'}">${c.pub.crews && n ? '' : face(c.players, k, 56)}<span>${c.pub.crews ? (n ? 'Team guess' : `🧠 ${esc(nameOf(c.players, k))}`) : esc(nameOf(c.players, k))}</span><b>${done ? '✓' : '…'}</b></div>`;
          })
          .join('')}</div>`,
    )
    .join('');

/** The line under a pair's answers: matched, missed, or how their vote is going. */
function verdict(c: HostViewCtx, t: any): string {
  const v = t.case;
  if (v?.ok === null) return `<p class="sb-verdict open">⚖️ They say it counts! <small>${v.cast} of ${v.of} votes in</small></p>`;
  if (v) {
    const side = (yes: boolean) => Object.keys(v.votes).filter((k) => v.votes[k] === yes);
    const count = `${side(true).length}–${side(false).length}`;
    const no = side(false);
    return `<p class="sb-verdict ${v.ok ? 'yes' : 'no'}">${v.ok ? `✓ The table allows it, ${count}` : `✗ Overruled, ${count}`}<small>${no.length ? `Voted no: ${listed(c.players, no)}` : v.ok ? 'Nobody objected' : 'Nobody voted'}</small></p>`;
  }
  return t.match ? `<p class="sb-verdict yes">🧠 Same brain! +${c.pub.worth}</p>` : `<p class="sb-verdict no">${t.answers.some((a: string | null) => a === null) ? 'Missing an answer' : 'Two brains'}</p>`;
}

function card(c: HostViewCtx, t: any, i: number): string {
  const said = (a: string | null) => (a === null ? '<i>nothing</i>' : c.pub.duo ? `<small>says</small>${esc(nameOf(c.players, a))}` : esc(a));
  return `<div class="sb-card ${t.answers ? (t.match ? 'match' : 'miss') : 'shut'}" style="--tc:${tc(i)}">
    <h2>${teamName(c.players, c.pub, i, t.pair)}</h2>
    ${(t.pair as string[]).map((k, n) => `<div class="sb-ans a${n} ${(t.answers?.[n]?.length ?? 0) > 16 && !c.pub.duo ? 'long' : ''}">${c.pub.crews && n ? '<span class="sb-guess">Team</span>' : face(c.players, k, 64)}<b>${t.answers ? said(t.answers[n]) : '?'}</b></div>`).join('')}
    ${t.answers ? verdict(c, t) : '<p class="sb-verdict">…</p>'}
    <small class="sb-score">${t.score} points</small>
  </div>`;
}

function footer(c: HostViewCtx): string {
  const p = c.pub;
  if (p.phase !== 'argue') return '';
  if (p.teams.some((t: any) => t.case?.ok === null)) return 'Make your case out loud. Everyone on the other teams votes.';
  const waiting = (p.teams as any[]).flatMap((t) => t.members as string[]).filter((k) => !p.ready.includes(k) && who(c.players, k)?.connected);
  const plead = p.teams.some((t: any) => t.canPlead) ? 'Close enough to count? Press “That counts!” on your phone. ' : '';
  return `${plead}<span class="muted">${p.ready.length ? `Still talking: ${listed(c.players, waiting)}` : 'Talk it over, then press “Done talking”.'}</span>`;
}

const CREW_RULES = `<ol class="rules small-rules">
          <li>Each round, one of your team is the <b>🧠 brain</b> and answers the prompt in secret.</li>
          <li>Then the rest of you talk it over and send <b>one guess</b>: what did the brain say?</li>
          <li>Match for <b>${OPEN_POINTS}</b>, or <b>${DUO_POINTS}</b> for “which of you…”. The brain changes every round.</li>
          <li>Different words, same thing? Press <b>“That counts!”</b> and talk the other teams into it.</li>
        </ol>`;

let lastSent = 0;

const host: GameViews['host'] = {
  key: (c) => (c.pub.phase === 'reveal' || c.pub.phase === 'argue' ? `${c.pub.round}:show` : `${c.pub.round}:${c.pub.phase}`),
  mount(el, c) {
    const p = c.pub;
    if (p.phase === 'teams') {
      c.sfx.whoosh();
      el.innerHTML = `<div class="intro">
        <h1 class="title-l">🧠 Same Brain</h1>
        <div class="sb-slot"></div>
        ${p.crews ? CREW_RULES : `<ol class="rules small-rules">
          <li>You and your partner answer the same prompt on your own phones. <b>No talking!</b></li>
          <li>Match and you both score: <b>${OPEN_POINTS}</b>, or <b>${DUO_POINTS}</b> for “which of you two…”.</li>
          <li>Different words, same thing? Press <b>“That counts!”</b> and talk the other teams into it.</li>
        </ol>`}
        <p class="muted">The VIP can swap people on their phone. About 20 to 30 minutes.</p>
      </div>`;
    } else if (p.phase === 'answer') {
      c.sfx.whoosh();
      lastSent = p.sent.length;
      el.innerHTML = `<div class="intro">
        ${kicker(p)}
        <h1 class="sb-prompt">${esc(p.prompt)}</h1>
        <p class="rules">${p.crews ? 'Brains first, in secret. Then each team agrees on one guess.' : `${p.duo ? 'Pick you or your partner.' : 'Write what your partner will write.'} No talking!`}</p>
        <div class="sb-lockrow"></div>
      </div>`;
    } else if (p.phase === 'final' || p.phase === 'done') {
      c.sfx.fanfare();
      const won = (p.teams as any[]).filter((t) => t.won);
      const order = (p.teams as any[]).map((t, i) => ({ t, i })).sort((a, b) => b.t.score - a.t.score);
      el.innerHTML = `<div class="intro">
        <div class="kicker">After ${p.round + 1} rounds</div>
        <h1 class="title-l">${won.length === 1 ? `${teamName(c.players, p, p.teams.indexOf(won[0]), won[0].members)} win!` : won.length ? "It's a tie!" : 'No matches at all. Wow.'}</h1>
        <div class="sb-final">${order
          .map(({ t, i }, n) => {
            const pct = Math.round((100 * t.hits) / (p.round + 1));
            const tier = tierFor(pct);
            return `<div class="sb-sum ${t.won ? 'won' : ''}" style="--tc:${tc(i)};animation-delay:${n * 0.25}s">
              <div class="sb-faces">${(t.members as string[]).map((k) => face(c.players, k, p.crews ? 56 : 84)).join('')}</div>
              <h2>${teamName(c.players, p, i, t.members)}</h2>
              <div class="sb-pct">${pct}<small>% same brain</small></div>
              <b>${tier.emoji} ${esc(tier.title)}</b>
              <p>${t.hits} of ${p.round + 1} matched · ${t.score}${t.won ? ` + ${WIN_BONUS} for the win` : ' points'}</p>
            </div>`;
          })
          .join('')}</div>
      </div>`;
    } else {
      el.innerHTML = `<div class="sb-show">
        <div>${kicker(p)}<h1 class="sb-prompt mid">${esc(p.prompt)}</h1></div>
        <div class="sb-cards">${p.teams.map(() => '<div class="sb-hold"></div>').join('')}</div>
        <p class="sb-foot"></p>
      </div>`;
    }
    host.update!(el, c);
  },
  update(el, c) {
    const p = c.pub;
    /** Redraw a box only when its contents change, so animations don't restart. */
    const put = (box: Element | null, html: string): boolean => {
      const b = box as (HTMLElement & { sb?: string }) | null;
      if (!b || b.sb === html) return false;
      const first = b.sb === undefined;
      b.sb = html;
      b.innerHTML = html;
      return !first;
    };
    if (p.phase === 'teams') {
      if (put(el.querySelector('.sb-slot'), teamsRow(c))) c.sfx.lock();
    } else if (p.phase === 'answer') {
      put(el.querySelector('.sb-lockrow'), lockRow(c));
      if (p.sent.length > lastSent) c.sfx.lock();
      lastSent = p.sent.length;
    } else {
      el.querySelectorAll<HTMLElement>('.sb-hold').forEach((h, i) => {
        const t = p.teams[i];
        const was = h.dataset.was;
        const now = `${t.answers ? 1 : 0}${t.match ? 1 : 0}${t.case ? (t.case.ok === null ? 'open' : 'shut') : ''}`;
        // Only the turn-over itself animates; later changes just redraw.
        h.classList.toggle('turn', !!was && was[0] === '0' && now[0] === '1' ? true : h.classList.contains('turn') && was === now);
        h.dataset.was = now;
        put(h, card(c, t, i));
        if (was === undefined || was === now) return;
        if (now.endsWith('open')) c.sfx.reveal();
        else setTimeout(() => (t.match ? c.sfx.good() : c.sfx.bad()), was[0] === '0' ? 1500 : 0);
      });
      put(el.querySelector('.sb-foot'), footer(c));
    }
  },
};

// ---- Phone ---------------------------------------------------------------------
let sent = '';
let sentAt = 0;
/** The first player tapped while swapping partners. */
let swapping = '';

const phone: GameViews['phone'] = {
  key(c) {
    const p = c.pub;
    const mine = c.priv;
    if (p.phase === 'teams') return `teams:${c.me.vip}`;
    if (p.phase === 'answer') return `${p.round}:answer:${mine ? p.sent.includes(p.teams[mine.team].pair[0]) : ''}:${mine?.answer ?? ''}:${sent === `${c.me.key}:${p.round}`}`;
    return `${p.round}:${p.phase}`;
  },
  mount(el, c: PhoneViewCtx) {
    const p = c.pub;
    const mine = c.priv;
    if (!mine) return void (el.innerHTML = lookAtTv('Watch the pairs battle', "You're in the audience for this one."));
    const t = p.teams[mine.team];
    const partner = (t.members as string[]).filter((k) => k !== c.me.key);
    if (p.phase === 'teams' || p.phase === 'argue') return phone.update!(el, c);
    if (p.phase === 'answer') {
      const [brain, sender] = t.pair as string[];
      const brainIn = p.sent.includes(brain);
      if (p.crews && c.me.key !== brain) {
        const b = nameOf(c.players, brain);
        if (!brainIn) return void (el.innerHTML = lookAtTv(`${b} is the brain`, 'They answer first. No hints!'));
        if (mine.out) return void (el.innerHTML = `<div class="screen center"><p class="sb-ask">${esc(p.prompt)}</p><h1 class="big">What did ${esc(b)} say?</h1><p class="muted">Talk it over. ${esc(nameOf(c.players, sender))} sends your team's guess.</p></div>`);
      }
      if (mine.out) return void (el.innerHTML = lookAtTv('You sit this one out', `${partner.map((k) => nameOf(c.players, k)).join(' and ')} are answering. No hints!`));
      const here = `${c.me.key}:${p.round}`;
      if (mine.answer || sent === here) {
        const a = mine.answer ?? c.draft.get(`a${p.round}`);
        return void (el.innerHTML = sentScreen(p.duo ? `You picked ${a === c.me.key ? 'yourself' : nameOf(c.players, a)}` : `“${a}” sent`, "Don't say a word!"));
      }
      const submit = (a: string) => {
        c.draft.set(`a${p.round}`, a);
        c.send(answerMsg(p, a));
        sent = here;
        sentAt = Date.now();
        phone.mount(el, c);
      };
      const mate = (t.pair as string[]).find((k) => k !== c.me.key)!;
      const guessing = p.crews && c.me.key === sender;
      const ask = guessing ? `What did ${nameOf(c.players, brain)} say? Ask your team` : "You're the brain! Your team will guess this";
      if (p.duo) {
        pickList(el, {
          title: p.crews ? ask : p.last ? 'Last round, double points' : 'You two, honestly',
          sub: p.prompt,
          items: (p.crews ? (t.members as string[]) : [c.me.key, mate]).map((k) => ({ id: k, label: k === c.me.key ? 'Me' : nameOf(c.players, k), icon: face(c.players, k, 48) })),
          onPick: submit,
        });
        return el.firstElementChild!.classList.add('sb-duo');
      }
      return textForm(el, {
        title: p.crews ? ask : `Match ${nameOf(c.players, mate)}`,
        above: `<p class="sb-ask">${esc(p.prompt)}</p>`,
        placeholder: 'Your answer',
        max: ANSWER_MAX,
        button: 'Lock it in',
        draft: { get: () => c.draft.get(`a${p.round}`), set: (v) => c.draft.set(`a${p.round}`, v) },
        onSubmit: submit,
      });
    }
    if (p.phase === 'final' || p.phase === 'done') {
      const tier = tierFor(Math.round((100 * t.hits) / (p.round + 1)));
      return void (el.innerHTML = `<div class="screen center ${t.won ? 'good-bg' : ''}"><div class="result-face">${t.won ? '🏆' : tier.emoji}</div><h1 class="big">${t.won ? 'You win!' : esc(tier.title)}</h1><p>You matched ${t.hits} of ${p.round + 1}${p.crews ? '' : ` with ${listed(c.players, partner)}`}.</p></div>`);
    }
    el.innerHTML = lookAtTv();
  },
  update(el, c) {
    const p = c.pub;
    const mine = c.priv;
    if (!mine) return;
    if (p.phase === 'teams') return teamsPhone(el, c);
    if (p.phase === 'argue') return arguePhone(el, c);
    // An answer that never reached the TV: send it again.
    if (p.phase === 'answer' && !mine.answer && sent === `${c.me.key}:${p.round}` && Date.now() - sentAt > 2000) {
      sentAt = Date.now();
      c.send(answerMsg(p, c.draft.get(`a${p.round}`)));
    }
  },
};

const answerMsg = (p: any, a: string) => ({ t: 'answer', round: p.round, ...(p.duo ? { pick: a } : { text: a }) });

/** Redraw only when the screen would differ, so a broadcast can't eat a tap. */
function draw(el: HTMLElement, html: string, wire: () => void): void {
  const box = el as HTMLElement & { sb?: string };
  if (box.sb === html) return;
  box.sb = html;
  el.innerHTML = html;
  wire();
}

function teamsPhone(el: HTMLElement, c: PhoneViewCtx): void {
  const p = c.pub;
  const partner = (p.teams[c.priv.team].members as string[]).filter((k) => k !== c.me.key);
  if (!c.me.vip) {
    return draw(el, `<div class="screen center">${p.crews ? `<p class="kicker">You're with the</p><h1 class="big">${CREW_NAMES[c.priv.team]}</h1><p>${listed(c.players, partner)}</p>` : `<p class="kicker">Your other half</p>${partner.map((k) => face(c.players, k, 120)).join('')}<h1 class="big">${listed(c.players, partner)}</h1>`}<p class="muted">Waiting for the VIP to start. They can swap people.</p></div>`, () => {});
  }
  draw(
    el,
    `<div class="screen sb-swap"><p class="kicker">👑 Tap two people to swap them</p>
      ${(p.teams as any[]).map((t, i) => `<div class="sb-pair" style="--tc:${tc(i)}">${(t.members as string[]).map((k) => `<button data-k="${esc(k)}" class="${swapping === k ? 'on' : ''}">${face(c.players, k, 36)}<span>${esc(nameOf(c.players, k))}</span></button>`).join('')}</div>`).join('')}
      <button class="btn big" data-shuffle>🔀 Shuffle ${p.crews ? 'teams' : 'partners'}</button>
      <button class="btn primary huge" data-go>Start</button></div>`,
    () => {
      el.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) =>
        b.addEventListener('click', () => {
          const k = b.dataset.k!;
          if (swapping && swapping !== k) {
            c.send({ t: 'swap', a: swapping, b: k });
            swapping = '';
          } else swapping = swapping === k ? '' : k;
          teamsPhone(el, c);
        }),
      );
      el.querySelector('[data-shuffle]')!.addEventListener('click', () => {
        swapping = '';
        c.send({ t: 'shuffle' });
      });
      el.querySelector('[data-go]')!.addEventListener('click', () => {
        swapping = '';
        c.send({ t: 'go' });
      });
    },
  );
}

function arguePhone(el: HTMLElement, c: PhoneViewCtx): void {
  const p = c.pub;
  const mine = c.priv;
  const teams = p.teams as any[];
  const t = teams[mine.team];
  const ready = p.ready.includes(c.me.key);
  const open = teams.map((x, i) => ({ x, i })).filter(({ x, i }) => i !== mine.team && x.case?.ok === null);
  const status = t.case
    ? t.case.ok === null
      ? ['⚖️', 'Make your case!', `${t.case.cast} of ${t.case.of} votes in`]
      : t.case.ok
        ? ['🎉', `+${p.worth}`, 'The table allowed it.']
        : ['🙄', 'Overruled', 'The table was not convinced.']
    : t.match
      ? ['🧠', `+${p.worth}`, 'Same brain!']
      : ['🙃', 'No match', t.canPlead ? 'Different words, same thing?' : 'Talk it out.'];
  const cases = open
    .map(({ x, i }) => {
      const v = mine.votes[i];
      return `<div class="sb-case" style="--tc:${tc(i)}"><small>${teamName(c.players, p, i, x.pair)}</small><b>“${esc(x.answers[0])}” = “${esc(x.answers[1])}”?</b>
        <div><button data-v="${i}:1" class="${v === true ? 'on' : ''}">👍 Same thing</button><button data-v="${i}:0" class="${v === false ? 'on' : ''}">👎 No way</button></div></div>`;
    })
    .join('');
  draw(
    el,
    `<div class="screen sb-argue">
      ${open.length ? `<div class="sb-votes">${cases}</div>` : `<div class="sb-status"><div class="result-face">${status[0]}</div><h1 class="big">${status[1]}</h1><p class="muted">${status[2]}</p></div>`}
      ${t.canPlead ? '<button class="btn big" data-plead>⚖️ That counts!</button>' : ''}
      ${open.length ? '' : `<button class="btn huge ${ready ? '' : 'primary'}" data-ready ${ready ? 'disabled' : ''}>${ready ? 'Waiting for the others' : 'Done talking'}</button>`}
    </div>`,
    () => {
      el.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) =>
        b.addEventListener('click', () => {
          const [team, yes] = b.dataset.v!.split(':');
          c.send({ t: 'vote', round: p.round, team: Number(team), yes: yes === '1' });
        }),
      );
      el.querySelector('[data-plead]')?.addEventListener('click', () => c.send({ t: 'plead', round: p.round }));
      el.querySelector('[data-ready]')?.addEventListener('click', () => c.send({ t: 'ready', round: p.round }));
    },
  );
}

const share: GameViews['share'] = ({ pub: p, priv, mine, players, send }) => {
  const seated = mine.filter((k) => priv(k));
  const teams = p.teams as any[];
  const oneTeam = seated.every((k) => priv(k).team === priv(seated[0]).team);
  if (p.phase === 'teams') return players.find((x) => x.key === mine[0])?.vip || oneTeam ? { do: 'as', key: mine[0] } : { do: 'tv', title: p.crews ? 'Find your team' : 'Find your partner', sub: 'The teams are on the TV.' };
  if (p.phase === 'answer') {
    const keys = seated.filter((k) => !priv(k).out && priv(k).answer === null);
    if (p.crews) {
      const brains = keys.filter((k) => teams[priv(k).team].pair[0] === k);
      if (brains.length) return { do: 'pass', keys: brains };
      const senders = keys.filter((k) => p.sent.includes(teams[priv(k).team].pair[0]));
      if (senders.length) return { do: 'each', keys: senders };
      if (keys.length || oneTeam) return { do: 'as', key: keys[0] ?? seated[0] };
    }
    return keys.length ? { do: 'pass', keys } : { do: 'tv', title: 'All in!', sub: "Don't say a word!" };
  }
  if (p.phase === 'argue') {
    const open = teams.map((_, i) => i).filter((i) => teams[i].case?.ok === null);
    const voters = seated.filter((k) => open.some((i) => i !== priv(k).team && priv(k).votes[i] === null));
    if (voters.length) return { do: 'each', keys: voters };
    const plead = teams.map((_, i) => i).filter((i) => teams[i].canPlead && seated.some((k) => priv(k).team === i));
    const ready = seated.every((k) => p.ready.includes(k));
    const html = `<div class="screen sb-argue"><div class="sb-status"><h1 class="big">${open.length ? 'Votes are in' : 'Talk it out'}</h1><p class="muted">${plead.length ? `Different words, same thing? Tap your ${p.crews ? 'team' : 'pair'}, make your case, and the others vote.` : 'Tap below when you are finished.'}</p></div>
      ${plead.map((i) => `<button class="btn big share-plead" style="--tc:${tc(i)}" data-plead="${i}">⚖️ ${teamName(players, p, i, teams[i].pair)}</button>`).join('')}
      <button class="btn huge ${ready ? '' : 'primary'}" data-ready ${ready ? 'disabled' : ''}>${ready ? 'Waiting for the others' : 'Done talking'}</button></div>`;
    return {
      do: 'own',
      html,
      wire(el) {
        el.querySelectorAll<HTMLButtonElement>('[data-plead]').forEach((b) =>
          b.addEventListener('click', () => send({ t: 'plead', round: p.round }, [seated.find((k) => priv(k).team === Number(b.dataset.plead))!])),
        );
        el.querySelector('[data-ready]')!.addEventListener('click', () => send({ t: 'ready', round: p.round }, seated));
      },
    };
  }
  return p.phase === 'final' && oneTeam ? { do: 'as', key: mine[0] } : { do: 'tv' };
};

export const brainViews: GameViews = { host, phone, share };
