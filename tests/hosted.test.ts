/** Games run from the host's phone: whole games by tapping only what each phone shows, and no secrets on the TV. */
import { describe, expect, it } from 'vitest';
import type { GameModule, Pad, PadButton, Seat } from '../src/core/game';
import { pidKey } from '../src/core/protocol';
import { join, makeVip, newRoom, seated } from '../src/core/room';
import { byPhone } from '../src/core/share';
import { GAMES, gameById, seatsFor } from '../src/games';
import { hostTable } from './hosted';

const HOSTED = GAMES.filter((g) => g.logic.hosted);

/** seatsOn([5, 5]) is two phones with five names each. */
const seatsOn = (phones: number[]): Seat[] =>
  phones.flatMap((n, p) => Array.from({ length: n }, (_, i) => ({ key: i ? `p${p}-${i}` : `p${p}`, name: `P${p}${i}`, ...(i ? { phone: `p${p}` } : {}) })));

/** Names added on the host's own phone. */
const onHost = (n: number): Seat[] => Array.from({ length: n }, (_, i) => ({ key: `h-${i}`, name: `H${i}`, phone: 'h' }));

const reading = (text = '') => 2 + text.length * 0.065;

/** What a player taps when a phone shows them something private. */
function secretMove(id: string, pub: any, key: string, any: <T>(xs: T[]) => T): object {
  if (id === 'most') return { t: 'vote', pick: any(pub.seats), bet: any([true, false, false, false, false]) };
  if (id === 'poster') return { t: 'choose', i: any([0, 1, 2]) };
  return pub.phase === 'vote' ? { t: 'vote', target: any(pub.panel.filter((k: string) => k !== key)) } : { t: 'ready' };
}

/** One move in Loose Letters, and how long it took: people solve once most of the phrase is showing. */
function looseMove(h: ReturnType<typeof hostTable>, pub: any, live: PadButton[], phoneless: boolean): number {
  const any = <T,>(xs: T[]): T => xs[Math.floor(h.rand() * xs.length)];
  const hidden = pub.words.flat().filter((c: string | null) => c === null).length / pub.words.flat().length;
  const act = (id: string) => {
    const [t, l] = id.split(':');
    const by = t === 'buzz' ? pub.teams[Number(l)][0] : pub.picker;
    expect(phoneless ? h.act(id) : h.send(by, { t, l }), `loose ${pub.phase} ${id}`).toBe(true);
  };
  const one = (re: RegExp) => live.filter((b) => re.test(b.id)).map((b) => b.id);
  const jump = one(/^buzz/);
  if (pub.phase === 'oops') return h.tap({ t: 'next' }), 9000;
  if (pub.phase === 'flurry') {
    if (jump.length && h.rand() < (1 - hidden) * 0.25) act(any(jump));
    else h.tap({ t: 'next' });
    return 4500;
  }
  if (jump.length && hidden < 0.45 && h.rand() < 0.05) return act(any(jump)), 5000;
  if (pub.phase === 'letter') {
    // Good guesses more often than not.
    const text = h.hostPriv().answer.toUpperCase();
    const letters = one(/^letter/);
    const good = letters.filter((id) => text.includes(id.slice(7)));
    return act(any(good.length && h.rand() < 0.7 ? good : letters)), 12_000 + h.rand() * 6000;
  }
  if (h.rand() < (hidden < 0.2 ? 0.9 : hidden < 0.45 ? 0.35 : 0)) return act('solve'), 6000;
  if (!pub.goes) return phoneless ? h.act('pass') : h.send(pub.picker, { t: 'pass' }), 5000;
  if (one(/^spin/).length && h.rand() < 0.75) return act('spin'), 6000;
  return act(any(one(/^vowel/).length ? one(/^vowel/) : ['solve'])), 8000;
}

/**
 * One whole game at a plausible pace. The host taps through their pad; players
 * buzz, pick and bet on phones where the game lets them. `phoneless` has every
 * name on the host's own phone, so the host taps everything.
 */
function play(mod: GameModule, seats: Seat[], seed: number, phoneless = false, rehearse = false) {
  const h = hostTable(mod.logic, seats, seed, rehearse);
  const any = <T,>(xs: T[]): T => xs[Math.floor(h.rand() * xs.length)];
  const players = seats.map((p) => ({ ...p, look: 0, role: 'player' as const, vip: false, connected: true, score: 0, joinedAt: 0 }));
  const phases = new Set<string>();
  const t0 = h.now();
  for (let i = 0; i < 5000 && !mod.logic.isOver(h.s); i++) {
    const pub = h.pub();
    phases.add(pub.phase);
    const pad: Pad = mod.views.pad!({ pub, priv: h.hostPriv(), players });
    // Every phone in the room can draw this screen.
    const shares = phoneless ? [] : byPhone(seats).map((mine) => mod.views.share!({ pub, priv: h.priv, mine, players, send: () => {} }));
    const live = (pad.groups ?? []).flatMap((g) => g.buttons).filter((b) => !b.disabled && b.id);
    const rulings = live.filter((b) => /^(hit|miss|right|wrong)/.test(b.id));
    const once = (re: RegExp) => live.filter((b) => re.test(b.id));
    const tap = (b: PadButton) => expect(h.act(b.id), `${mod.logic.id} ${pub.phase} ${b.id}`).toBe(true);
    let secs = 4 + h.rand() * 3;
    if (pub.phase === 'teams') secs = 25;
    else if (pub.phase === 'rules') secs = 35;
    else if (['reveal', 'over'].includes(pub.phase)) secs = (['halls', 'loose'].includes(mod.logic.id) ? 9 : 25) + h.rand() * 8;
    else if (pub.phase === 'bets') secs = 10 + h.rand() * 10;
    // Secret things go round the phones: one hand-over a name, all phones at once.
    const passes = shares.map((x) => (x.do === 'pass' ? x.keys : [])).filter((x) => x.length);
    const peeks = phoneless ? (pad.peeks ?? []).filter((x) => x.choices.some((b) => b.id)) : [];
    const each = pub.phase === 'answer' ? 13 : 9;
    if (peeks.length || (passes.length && mod.logic.id !== 'halls')) {
      for (const k of peeks) tap(any(k.choices));
      for (const k of passes.flat()) expect(h.send(k, secretMove(mod.logic.id, pub, k, any)), `${mod.logic.id} ${pub.phase}`).toBe(true);
      h.wait(Math.max(peeks.length, ...passes.map((x) => x.length)) * (each + h.rand() * 4) * 1000);
      continue;
    }
    if (rulings.length) {
      // Somebody thinks, says it, and the host taps.
      h.wait((6 + h.rand() * 9 + (pub.phase === 'steal' ? 15 : 0)) * 1000);
      const good = rulings.filter((b) => /^(hit|right)/.test(b.id));
      tap(good.length && h.rand() < 0.6 ? good[0] : rulings.find((b) => /^(miss|wrong)/.test(b.id)) ?? any(rulings));
    } else if (mod.logic.id === 'loose' && ['flurry', 'turn', 'letter', 'oops'].includes(pub.phase)) {
      h.wait(looseMove(h, pub, live, phoneless));
    } else if (once(/^pick/).length) {
      h.wait((5 + h.rand() * 6) * 1000);
      if (phoneless) tap(any(once(/^pick/)));
      else {
        const [, c, r] = any(once(/^pick/)).id.split(':').map(Number);
        expect(h.send(pub.picker, { t: 'pick', c, r })).toBe(true);
      }
    } else if (once(/^daily/).length) {
      h.wait((8 + h.rand() * 8) * 1000);
      const b = any(once(/^daily/));
      if (phoneless) tap(b);
      else expect(h.send(pub.picker, { t: 'daily', n: Number(b.id.slice(6)) })).toBe(true);
    } else if (once(/^won/).length && h.rand() < 0.5) {
      h.wait((12 + h.rand() * 30) * 1000);
      tap(any(once(/^won/)));
    } else if (once(/^buzz/).length && h.rand() < 0.85) {
      h.wait((2 + h.rand() * 7 + (pub.phase === 'race' ? reading(pad.say) : 0)) * 1000);
      const b = any(once(/^buzz/));
      const id = b.id.slice(5);
      if (phoneless) tap(b);
      else expect(h.send(seats.some((p) => p.key === id) ? id : pub.teams[Number(id)][0], { t: 'buzz' })).toBe(true);
    } else {
      for (const re of [/^bet:0/, /^bet:1/, /^bet:2/, /^mark:0/, /^mark:1/, /^mark:2/]) if (once(re).length) (tap(any(once(re))), h.wait(8000));
      if (mod.logic.id === 'oddone') secs = ({ say: pub.kind === 'who' ? 12 : 4 * pub.panel.length, talk: ((pub.timer?.total ?? 0) / 1000) * (0.8 + h.rand() * 0.4), verdict: 9 } as Record<string, number>)[pub.phase] ?? secs;
      if (mod.logic.id === 'brain') secs = pub.phase === 'think' ? 14 + h.rand() * 8 : pub.phase === 'result' ? 8 + h.rand() * 8 : secs;
      if (mod.logic.id === 'poster') secs = pub.phase === 'draw' ? pub.timer.total / 1000 : pub.phase === 'result' ? 12 + h.rand() * 6 : pub.phase === 'ready' ? 10 : secs;
      if (pub.phase === 'read') secs = reading(pad.say);
      if (pub.phase === 'final') secs = 45;
      h.wait(secs * 1000);
      expect(pad.next, `${mod.logic.id} ${pub.phase}`).toBeTruthy();
      expect(h.tap({ t: 'next' })).toBe(true);
    }
  }
  expect(mod.logic.isOver(h.s)).toBe(true);
  return { minutes: (h.now() - t0) / 60_000, phases };
}

const TABLES: Array<[string, Seat[], boolean]> = [
  ['four on two phones', seatsOn([2, 2]), false],
  ['five phones', seatsOn([1, 1, 1, 1, 1]), false],
  ['six on three phones', seatsOn([2, 2, 2]), false],
  ['fifteen on three phones', seatsOn([5, 5, 5]), false],
  ['fourteen phones', seatsOn(Array(14).fill(1)), false],
  ['six names on the host’s phone', onHost(6), true],
  ['fifteen names on the host’s phone', onHost(15), true],
];

describe.each(HOSTED.map((g) => [g.logic.title, g.logic.id]))('%s with a host', (_t, id) => {
  const mod = gameById(id)!;

  it.each(TABLES)('%s: plays to the end in 20 to 30 minutes or so', (name, seats, phoneless) => {
    const runs = [1, 2, 3].map((seed) => play(mod, seats, seed, phoneless));
    if (process.env.SHOW_TIMES) console.log(id.padEnd(9), name.padEnd(32), runs.map((r) => r.minutes.toFixed(1)).join(' '));
    for (const r of runs) {
      // Fifteen people passing one phone round play one long lap of Odd One In.
      expect(r.minutes).toBeGreaterThan(name.startsWith('fifteen names') ? 17 : 18);
      expect(r.minutes).toBeLessThan(31);
    }
  });

  it.each([[[2, 2, 1]], [[3, 2]], [[2, 2, 2]], [[1, 1, 1, 1, 1]]])('play-testing on phones of %j', (phones) => {
    const runs = [1, 2, 3].map((seed) => play(mod, seatsOn(phones), seed, false, true).minutes);
    if (process.env.SHOW_TIMES) console.log('playtest', id.padEnd(9), JSON.stringify(phones), runs.map((m) => m.toFixed(1)).join(' '));
    for (const m of runs) expect(m).toBeGreaterThan(18);
    for (const m of runs) expect(m).toBeLessThan(31);
  });

  it('starts by announcing the teams, and waits for the host on every screen', () => {
    const h = hostTable(mod.logic, seatsOn([5, 5, 5]));
    expect(h.s.phase).toBe('teams');
    const seen: string[] = [];
    for (let i = 0; i < 60; i++) {
      const before = JSON.stringify(h.s);
      expect(h.wait(10 * 60_000)).toBe(false);
      expect(JSON.stringify(h.s)).toBe(before);
      seen.push(h.s.phase);
      h.tap({ t: 'next' });
    }
    expect(seen[1]).toBe('rules');
  });

  it.runIf(['halls', 'stocking', 'majority', 'loose'].includes(id))('only the host is told the answers before they go up', () => {
    const h = hostTable(mod.logic, seatsOn([2, 2, 2]));
    let checked = 0;
    for (let i = 0; i < 200 && !mod.logic.isOver(h.s); i++) {
      const pub = h.pub();
      const mine = h.hostPriv();
      const told = pub.phase === 'reveal' || pub.phase === 'finalReveal';
      const secrets: string[] = told ? [] : mine.answers ? mine.answers.filter((a: any) => !a.shown).map((a: any) => a.text) : mine.answer ? [mine.answer] : [];
      const out = JSON.stringify([pub, h.s.teams.flat().map(h.priv), mod.logic.host!.actions!(h.s, h.ctx())]);
      for (const a of secrets) expect(out, `${id} ${pub.phase}`).not.toContain(JSON.stringify(a));
      checked += secrets.length;
      h.wait(20_000);
      h.tap({ t: 'next' });
    }
    expect(checked).toBeGreaterThan(20);
  });

  it('a second tap on the same button does nothing', () => {
    const h = hostTable(mod.logic, 6);
    const step = String(h.s.step);
    expect(h.tap({ t: 'next', step })).toBe(true);
    expect(h.tap({ t: 'next', step })).toBe(false);
    expect(h.s.phase).toBe('rules');
  });
});

describe('who hosts', () => {
  it('the first phone to join, who then has no seat in the game', () => {
    const r = newRoom('ABCD', 'halls');
    ['Mom', 'Ann', 'Bob'].forEach((n, i) => join(r, `pid${i}`, n, i, pidKey));
    const names = (id: string) => seatsFor(gameById(id)!, seated(r)).map((p) => p.name);
    expect(names('halls')).toEqual(['Ann', 'Bob']);
    expect(names('mole')).toEqual(['Mom', 'Ann', 'Bob']);
    expect(makeVip(r, pidKey('pid1'))).toBe(true);
    expect(names('halls')).toEqual(['Mom', 'Bob']);
    expect(r.pub.players.filter((p) => p.vip)).toHaveLength(1);
  });
});
