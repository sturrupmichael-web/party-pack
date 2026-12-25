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

const reading = (text = '') => 2 + text.length * 0.065;

/**
 * One whole game at a plausible pace. The host taps through their pad; players
 * buzz, pick and bet on phones where the game lets them. `phoneless` has every
 * name on the host's own phone, so the host taps everything.
 */
function play(mod: GameModule, seats: Seat[], seed: number, phoneless = false) {
  const h = hostTable(mod.logic, seats, seed);
  const any = <T,>(xs: T[]): T => xs[Math.floor(h.rand() * xs.length)];
  const players = seats.map((p) => ({ ...p, look: 0, role: 'player' as const, vip: false, connected: true, score: 0, joinedAt: 0 }));
  const phases = new Set<string>();
  const t0 = h.now();
  for (let i = 0; i < 5000 && !mod.logic.isOver(h.s); i++) {
    const pub = h.pub();
    phases.add(pub.phase);
    const pad: Pad = mod.views.pad!({ pub, priv: h.hostPriv(), players });
    // Every phone in the room can draw this screen.
    for (const mine of byPhone(seats)) if (!phoneless) mod.views.share!({ pub, priv: h.priv, mine, players, send: () => {} });
    const live = (pad.groups ?? []).flatMap((g) => g.buttons).filter((b) => !b.disabled && b.id);
    const rulings = live.filter((b) => /^(hit|miss|right|wrong)/.test(b.id));
    const once = (re: RegExp) => live.filter((b) => re.test(b.id));
    const tap = (b: PadButton) => expect(h.act(b.id), `${mod.logic.id} ${pub.phase} ${b.id}`).toBe(true);
    let secs = 4 + h.rand() * 3;
    if (pub.phase === 'teams') secs = 25;
    else if (pub.phase === 'rules') secs = 35;
    else if (['reveal', 'over'].includes(pub.phase)) secs = (mod.logic.id === 'halls' ? 9 : 25) + h.rand() * 8;
    if (rulings.length) {
      // Somebody thinks, says it, and the host taps.
      h.wait((6 + h.rand() * 9 + (pub.phase === 'steal' ? 15 : 0)) * 1000);
      const good = rulings.filter((b) => /^(hit|right)/.test(b.id));
      tap(good.length && h.rand() < 0.6 ? good[0] : rulings.find((b) => /^(miss|wrong)/.test(b.id))!);
    } else if (once(/^pick/).length) {
      h.wait((5 + h.rand() * 6) * 1000);
      if (phoneless) tap(any(once(/^pick/)));
      else {
        const [, c, r] = any(once(/^pick/)).id.split(':').map(Number);
        expect(h.send(pub.picker, { t: 'pick', c, r })).toBe(true);
      }
    } else if (once(/^buzz/).length && h.rand() < 0.85) {
      h.wait((2 + h.rand() * 7 + (pub.phase === 'race' ? reading(pad.say) : 0)) * 1000);
      const b = any(once(/^buzz/));
      const id = b.id.slice(5);
      if (phoneless) tap(b);
      else expect(h.send(seats.some((p) => p.key === id) ? id : pub.teams[Number(id)][0], { t: 'buzz' })).toBe(true);
    } else {
      for (const re of [/^bet:0/, /^bet:1/, /^bet:2/, /^mark:0/, /^mark:1/, /^mark:2/]) if (once(re).length) (tap(any(once(re))), h.wait(8000));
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
  ['six names on the host’s phone', seatsOn([6]), true],
];

describe.each(HOSTED.map((g) => [g.logic.title, g.logic.id]))('%s with a host', (_t, id) => {
  const mod = gameById(id)!;

  it.each(TABLES)('%s: plays to the end in 18 to 31 minutes', (name, seats, phoneless) => {
    const runs = [1, 2, 3].map((seed) => play(mod, seats, seed, phoneless));
    if (process.env.SHOW_TIMES) console.log(id.padEnd(9), name.padEnd(32), runs.map((r) => r.minutes.toFixed(1)).join(' '));
    for (const r of runs) {
      expect(r.minutes).toBeGreaterThan(18);
      expect(r.minutes).toBeLessThan(31);
    }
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

  it('only the host is told the answers before they go up', () => {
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
