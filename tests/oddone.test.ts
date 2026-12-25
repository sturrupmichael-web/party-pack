import { describe, expect, it } from 'vitest';
import type { Seat } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { CROWD_POINTS, MAX_ROUNDS, PAIRS, POINTS, mixFor, oddoneLogic as O, panel, pickPairs } from '../src/games/oddone/logic';
import { hostTable } from './hosted';

const mix = mixFor(MAX_ROUNDS);
const start = (seats: Seat[] | number = 6) => {
  const h = hostTable(O, seats);
  h.next('teams', 'rules');
  if (h.s.teams) h.next('ready');
  return h;
};
const odd = (h: ReturnType<typeof start>): string => h.s.odds[h.s.round];

describe('Odd One In content', () => {
  it('has 100+ pairs, no question used twice, and every pair valid', () => {
    expect(PAIRS.length).toBeGreaterThanOrEqual(100);
    const all = PAIRS.flatMap((p) => [p.a, p.b]);
    expect(new Set(all).size).toBe(all.length);
    for (const p of PAIRS) {
      expect(Object.keys(mix)).toContain(p.kind);
      expect(Math.max(p.a.length, p.b.length)).toBeLessThanOrEqual(100);
    }
  });

  it('does not repeat a pair until its kind has run out', () => {
    const rand = mulberry32(1);
    const seen: string[] = [];
    const games = Math.floor(Math.min(...Object.entries(mix).map(([k, n]) => PAIRS.filter((p) => p.kind === k).length / n)));
    for (let i = 0; i < games; i++) seen.push(...pickPairs(seen, rand).map((p) => p.a));
    expect(seen).toHaveLength(games * MAX_ROUNDS);
    expect(new Set(seen).size).toBe(seen.length);
  });
});

describe('Odd One In', () => {
  it('gives exactly one player the other question, and only the host knows who', () => {
    const h = start();
    const q = h.s.plan[0];
    const asked = 'abcdef'.split('').map((k) => h.priv(k).question);
    expect(asked.filter((x) => x === q.odd)).toHaveLength(1);
    expect(asked.filter((x) => x === q.main)).toHaveLength(5);
    expect(h.hostPriv()).toMatchObject({ odd: odd(h), oddQuestion: q.odd, main: q.main });
    for (const phase of ['answer', 'say', 'talk', 'vote', 'verdict']) {
      const out = JSON.stringify(h.pub());
      expect(out.includes(q.main), phase).toBe(!['answer', 'say'].includes(phase));
      expect(out).not.toContain(q.odd);
      expect(h.pub().odd).toBeNull();
      h.next(phase);
    }
    expect(h.pub()).toMatchObject({ phase: 'reveal', odd: odd(h), oddQuestion: q.odd });
  });

  it('scores a caught odd one, an escape, and a tie as an escape', () => {
    const run = (hits: number, misses: number) => {
      const h = start();
      h.next('answer', 'say', 'talk');
      const o = odd(h);
      const others = 'abcdef'.split('').filter((k) => k !== o);
      const scape = others[4];
      others.slice(0, hits).forEach((k) => expect(h.send(k, { t: 'vote', target: o })).toBe(true));
      others.slice(hits, hits + misses).forEach((k) => expect(h.send(k, { t: 'vote', target: scape })).toBe(true));
      expect(h.pub().votes).toBeNull();
      h.next('vote');
      return { caught: h.s.caught, odd: h.s.points[o], spotter: h.s.points[others[0]] };
    };
    expect(run(3, 1)).toEqual({ caught: true, odd: POINTS.fool, spotter: POINTS.spot });
    expect(run(1, 3)).toEqual({ caught: false, odd: 3 * POINTS.fool + POINTS.escape, spotter: POINTS.spot });
    expect(run(2, 2)).toEqual({ caught: false, odd: 2 * POINTS.fool + POINTS.escape, spotter: POINTS.spot });
    expect(run(0, 0)).toMatchObject({ caught: false, odd: 0 });
  });

  it('takes one vote each, never for yourself, and shows when someone has their answer', () => {
    const h = start();
    expect(h.send('a', { t: 'ready' })).toBe(true);
    expect(h.send('a', { t: 'ready' })).toBe(false);
    expect(h.pub().ready).toEqual(['a']);
    h.next('answer', 'say', 'talk');
    expect(h.send('a', { t: 'vote', target: 'a' })).toBe(false);
    expect(h.send('a', { t: 'vote', target: 'b' })).toBe(true);
    expect(h.send('a', { t: 'vote', target: 'c' })).toBe(false);
  });

  it('never picks someone whose phone is away', () => {
    for (let i = 0; i < 6; i++) {
      const h = hostTable(O, 6, i);
      h.drop(odd(h));
      const gone = odd(h);
      h.next('teams', 'rules');
      expect(odd(h)).not.toBe(gone);
    }
  });

  it('with fifteen, one team is on the spot and the others vote', () => {
    const h = start(15);
    const on = panel(h.s);
    const off = 'abcdefghijklmno'.split('').filter((k) => !on.includes(k));
    expect(on).toContain(odd(h));
    expect(h.priv(off[0]).question).toBeNull();
    h.next('answer', 'say', 'talk');
    expect(h.send(on[0], { t: 'vote', target: on[1] })).toBe(false);
    for (const k of off) h.send(k, { t: 'vote', target: odd(h) });
    h.next('vote');
    expect(h.s.points[off[0]]).toBe(CROWD_POINTS.spot);
    expect(h.s.points[on.find((k) => k !== odd(h))!]).toBe(CROWD_POINTS.mates);
  });

  it('every team is on the spot equally often', () => {
    for (const secs of [10, 60, 200, 500]) {
      const h = start(15);
      for (let i = 0; h.s.phase !== 'over' && i < 500; i++) {
        if (h.s.phase === 'talk') h.wait(secs * 1000);
        h.tap({ t: 'next' });
      }
      expect((h.s.round + 1) % h.s.teams.length).toBe(0);
    }
  });
});
