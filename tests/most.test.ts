import { describe, expect, it } from 'vitest';
import { DEFENCE_POINTS, LAST_ROUND_AFTER_MS, MATCH_POINTS, PROMPTS, TIE_POINTS, mostLogic as M, topPicks } from '../src/games/most/logic';
import { hostTable } from './hosted';

function start() {
  const h = hostTable(M, 6);
  h.next('teams', 'rules');
  /** Everyone votes, in seat order: 'bbbcca' means a→b, b→b, … Then the host shows them. */
  const vote = (picks: string) => {
    [...picks].forEach((pick, i) => h.send('abcdef'[i], { t: 'vote', pick }));
    h.next('vote');
  };
  return { ...h, vote };
}

describe('Most Likely To', () => {
  it('has unique prompts that fit the TV', () => {
    expect(PROMPTS.length).toBeGreaterThanOrEqual(150);
    expect(new Set(PROMPTS).size).toBe(PROMPTS.length);
    for (const p of PROMPTS) expect(p.length).toBeLessThanOrEqual(65);
  });

  it('keeps votes secret until the host shows them, then pays the majority', () => {
    const h = start();
    h.send('a', { t: 'vote', pick: 'b' });
    expect(h.send('a', { t: 'vote', pick: 'c' })).toBe(false);
    expect(h.pub()).toMatchObject({ voted: ['a'], votes: null, last: null });
    expect(JSON.stringify(h.hostPriv())).not.toContain('"b"');
    h.vote('bbbbca');
    expect(h.s).toMatchObject({ phase: 'reveal', picked: ['b'] });
    expect(h.s.last).toEqual({ a: MATCH_POINTS, b: MATCH_POINTS, c: MATCH_POINTS, d: MATCH_POINTS });
  });

  it('pays a defender the table believes, and the host can take a verdict back', () => {
    const h = start();
    h.vote('babbbb');
    h.next('reveal');
    expect(h.act('blame:b')).toBe(false);
    expect(h.act('right')).toBe(true);
    expect(h.s.points.b).toBe(DEFENCE_POINTS);
    expect(h.act('undo')).toBe(true);
    expect(h.s).toMatchObject({ phase: 'defend', verdict: null });
    h.act('wrong');
    expect(h.s.points.b).toBe(0);
    h.next('result');
    expect(h.s).toMatchObject({ phase: 'vote', round: 1 });
  });

  it('a tie pays half, and the table picks between the tied players', () => {
    const h = start();
    h.vote('aabbcd');
    expect(h.s.picked).toEqual(['a', 'b']);
    expect(h.s.last.a).toBe(TIE_POINTS);
    h.next('reveal');
    expect(h.act('right')).toBe(false);
    expect(h.act('blame:c')).toBe(false);
    expect(h.act('blame:a')).toBe(true);
    expect(h.s.cleared).toEqual(['b']);
    expect(h.act('undo')).toBe(true);
    expect(h.act('blame:')).toBe(true);
    expect(h.s.cleared).toEqual([]);
  });

  it('no two votes alike: nobody scores or defends', () => {
    const h = start();
    h.vote('abcdef');
    expect(h.s).toMatchObject({ phase: 'reveal', picked: [], last: {} });
    h.next('reveal');
    expect(h.s).toMatchObject({ phase: 'vote', round: 1 });
  });

  it('the first round to start late enough is the last, and lists what everyone was picked for', () => {
    const h = start();
    h.wait(LAST_ROUND_AFTER_MS);
    h.vote('bbbbbb');
    h.next('reveal', 'defend', 'result');
    expect(h.s.lastRound).toBe(true);
    h.vote('cccccc');
    h.next('reveal', 'defend', 'result');
    expect(h.pub().titles.c).toHaveLength(1);
    h.next('over');
    expect(M.isOver(h.s)).toBe(true);
  });

  it('counting', () => {
    expect(topPicks({})).toEqual([]);
    expect(topPicks({ a: 'x', b: 'x', c: 'y', d: 'y', e: 'z' })).toEqual(['x', 'y']);
  });
});
