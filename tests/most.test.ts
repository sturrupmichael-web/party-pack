import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { DEFENCE_POINTS, LAST_ROUND_AFTER_MS, MATCH_POINTS, PROMPTS, TIE_POINTS, clearedBy, mostLogic as M, topPicks } from '../src/games/most/logic';

const keys = ['a', 'b', 'c', 'd', 'e', 'f'];
function harness(timer: GameCtx['timer'] = 'normal') {
  let now = 1_000_000;
  let active = [...keys];
  const ctx = (): GameCtx => ({ now, rand: mulberry32(3), timer, filter: true, active });
  const s = M.setup(keys.map((key) => ({ key, name: key })), ctx());
  const input = (key: string, data: object, role: 'player' | 'audience' = 'player') => M.onInput(s, { key, role }, { round: s.round, ...data }, ctx());
  return {
    s,
    input,
    pub: () => M.publicState(s, ctx()) as any,
    now: () => now,
    skip: () => M.skip(s, ctx()),
    wait: (ms: number) => ((now += ms), M.tick(s, ctx())),
    drop: (k: string) => (active = active.filter((x) => x !== k)),
    /** Everyone votes, in seat order: 'bbbcca' means a→b, b→b, … */
    vote: (picks: string) => [...picks].forEach((pick, i) => input(keys[i], { t: 'vote', pick })),
  };
}

describe('Most Likely To', () => {
  it('has unique prompts that fit the TV', () => {
    expect(PROMPTS.length).toBeGreaterThanOrEqual(150);
    expect(new Set(PROMPTS).size).toBe(PROMPTS.length);
    for (const p of PROMPTS) expect(p.length).toBeLessThanOrEqual(65);
  });

  it('keeps votes secret until everyone is in, then pays the majority', () => {
    const h = harness();
    h.wait(20_000);
    expect(h.s.phase).toBe('vote');
    h.input('a', { t: 'vote', pick: 'b' });
    expect(h.input('a', { t: 'vote', pick: 'c' })).toBe(false);
    expect(h.pub()).toMatchObject({ voted: ['a'], votes: null, last: null });
    h.vote('bbbbca');
    expect(h.s.phase).toBe('reveal');
    expect(h.s.picked).toEqual(['b']);
    expect(h.s.last).toEqual({ a: MATCH_POINTS, b: MATCH_POINTS, c: MATCH_POINTS, d: MATCH_POINTS });
  });

  it('pays a defender the table believes; only the others judge', () => {
    for (const believed of [true, false]) {
      const h = harness();
      h.skip();
      h.vote('babbbb');
      h.skip();
      expect(h.s.phase).toBe('defend');
      expect(h.input('a', { t: 'rest' })).toBe(false);
      h.input('b', { t: 'rest' });
      expect(h.s.phase).toBe('verdict');
      expect(h.input('b', { t: 'jury', pick: 'yes' })).toBe(false);
      for (const k of ['a', 'c', 'd', 'e', 'f']) h.input(k, { t: 'jury', pick: believed ? 'yes' : 'no' });
      expect(h.s.phase).toBe('result');
      expect(h.s.points.b).toBe(believed ? DEFENCE_POINTS : 0);
    }
  });

  it('a tie pays half, and the table picks between the tied players', () => {
    const h = harness();
    h.skip();
    h.vote('aaabbb');
    expect(h.s.picked.sort()).toEqual(['a', 'b']);
    expect(h.s.last.f).toBe(TIE_POINTS);
    h.skip();
    h.input('a', { t: 'rest' });
    expect(h.s.phase).toBe('defend');
    h.input('b', { t: 'rest' });
    expect(h.input('c', { t: 'jury', pick: 'yes' })).toBe(false);
    for (const k of ['c', 'd', 'e']) h.input(k, { t: 'jury', pick: 'a' });
    h.input('f', { t: 'jury', pick: 'b' });
    expect(h.s.cleared).toEqual(['b']);
    expect(h.s.points).toMatchObject({ a: TIE_POINTS, b: TIE_POINTS + DEFENCE_POINTS });
  });

  it('no two votes alike: nobody scores or defends', () => {
    const h = harness();
    h.skip();
    h.vote('abcdef');
    expect(h.s.picked).toEqual([]);
    h.wait(20_000);
    expect(h.s).toMatchObject({ phase: 'vote', round: 1 });
    expect(Object.values(h.s.points).every((n) => n === 0)).toBe(true);
  });

  it('does not wait for someone who dropped out, or count the audience', () => {
    const h = harness('off');
    h.skip();
    expect(h.input('zz', { t: 'vote', pick: 'c' }, 'audience')).toBe(true);
    for (const k of ['a', 'b', 'c', 'd', 'e']) h.input(k, { t: 'vote', pick: 'f' });
    expect(h.wait(1e9)).toBe(false); // no timer
    h.drop('f');
    expect(h.wait(250)).toBe(true);
    expect(h.s.picked).toEqual(['f']);
    expect(h.pub().crowd).toEqual(['c']);
    expect(h.s.points.zz).toBeUndefined();
  });

  it('finishes on timeouts alone, and lists what everyone was picked for', () => {
    const h = harness();
    h.skip();
    h.vote('cccccc');
    for (let i = 0; i < 100 && h.s.phase !== 'final'; i++) h.wait(100_000);
    expect(h.s.lastRound).toBe(true);
    expect(h.pub().titles.c).toEqual([h.s.prompts[0]]);
    h.wait(100_000);
    expect(M.isOver(h.s)).toBe(true);
    expect(M.results(h.s).a).toBe(MATCH_POINTS);
  });

  /** Plays a whole game where every vote, defence and verdict takes `secs` seconds. Returns minutes. */
  function play(timer: GameCtx['timer'], secs: [number, number, number]) {
    const h = harness(timer);
    const t0 = h.now();
    let at = t0;
    let phase = '';
    while (!M.isOver(h.s)) {
      if (h.s.phase !== phase) [phase, at] = [h.s.phase, h.now()];
      const [vote, talk, judge] = secs;
      const waited = h.now() - at;
      if (phase === 'vote' && waited >= vote * 1000) h.vote('bbbbca');
      else if (phase === 'defend' && waited >= talk * 1000) h.input('b', { t: 'rest' });
      else if (phase === 'verdict' && waited >= judge * 1000) for (const k of ['a', 'c', 'd', 'e', 'f']) h.input(k, { t: 'jury', pick: 'no' });
      h.wait(250);
    }
    return { mins: (h.now() - t0) / 60_000, rounds: h.s.round + 1 };
  }

  it('takes 20 to 30 minutes whether the table is quick or slow', () => {
    expect(LAST_ROUND_AFTER_MS).toBe(1_200_000);
    for (const timer of ['normal', 'relaxed'] as const) {
      for (const secs of [[5, 10, 4], [15, 40, 8], [34, 59, 19]] as Array<[number, number, number]>) {
        const g = play(timer, secs);
        expect(g.mins).toBeGreaterThanOrEqual(20);
        expect(g.mins).toBeLessThanOrEqual(30);
        expect(g.rounds).toBeLessThan(PROMPTS.length);
      }
    }
  });

  it('counting', () => {
    expect(topPicks({})).toEqual([]);
    expect(topPicks({ a: 'x', b: 'x', c: 'y', d: 'y', e: 'z' })).toEqual(['x', 'y']);
    expect(clearedBy(['x'], {})).toEqual([]);
    expect(clearedBy(['x'], { a: 'yes', b: 'no' })).toEqual(['x']);
    expect(clearedBy(['x', 'y'], { a: 'x', b: 'y' })).toEqual([]);
  });
});
