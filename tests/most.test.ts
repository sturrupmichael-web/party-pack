import { describe, expect, it } from 'vitest';
import { BET_LOSS, BET_TIE, BET_WIN, LAST_ROUND_AFTER_MS, MATCH_POINTS, PROMPTS, TIE_POINTS, mostLogic as M, topPicks } from '../src/games/most/logic';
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

  it('a tie pays half, and the game goes straight on to the next prompt', () => {
    const h = start();
    h.vote('aabbcd');
    expect(h.s.picked).toEqual(['a', 'b']);
    expect(h.s.last).toEqual({ a: TIE_POINTS, b: TIE_POINTS, c: TIE_POINTS, d: TIE_POINTS });
    h.next('reveal');
    expect(h.s).toMatchObject({ phase: 'vote', round: 1, picked: [], last: {} });
  });

  it('no two votes alike: nobody scores', () => {
    const h = start();
    h.vote('abcdef');
    expect(h.s).toMatchObject({ phase: 'reveal', picked: [], last: {} });
    h.next('reveal');
    expect(h.s).toMatchObject({ phase: 'vote', round: 1 });
  });

  it('a bet on yourself stays secret until its own screen, then pays or costs', () => {
    const h = start();
    h.s.points.c = 1000;
    h.s.points.d = 50;
    const vote = (k: string, pick: string, bet: boolean) => h.send(k, { t: 'vote', pick, bet });
    vote('b', 'b', true);
    vote('c', 'b', true);
    vote('d', 'a', true);
    vote('e', 'a', true);
    expect(h.act('vote:f:b:bet')).toBe(true);
    expect(h.act('vote:a:b')).toBe(true);
    expect(JSON.stringify([h.pub(), h.hostPriv(), h.priv('a')])).not.toMatch(/"bet":true|"anyBets":true|"bets":\{/);
    expect(h.priv('b').bet).toBe(true);
    h.next('vote');
    expect(h.pub()).toMatchObject({ anyBets: true, bets: null });
    expect(h.s.points).toMatchObject({ b: MATCH_POINTS, c: 1000 + MATCH_POINTS, d: 50 });
    h.next('reveal');
    // d and e can't go below zero.
    expect(h.pub().bets).toEqual({ b: BET_WIN, c: -BET_LOSS, d: -50, e: 0, f: -BET_LOSS });
    expect(h.s.points).toEqual({ a: MATCH_POINTS, b: MATCH_POINTS + BET_WIN, c: 1000 + MATCH_POINTS - BET_LOSS, d: 0, e: 0, f: MATCH_POINTS - BET_LOSS });
    h.next('bets');
    expect(h.s).toMatchObject({ phase: 'vote', round: 1, bets: {} });
  });

  it('a bet pays half in a tie, and the audience cannot bet', () => {
    const h = start();
    h.send('a', { t: 'vote', pick: 'a', bet: true });
    [...'abbcd'].forEach((pick, i) => h.send('bcdef'[i], { t: 'vote', pick }));
    M.onInput(h.s, { key: 'zz', role: 'audience' }, { t: 'vote', pick: 'a', bet: true, round: 0 }, h.ctx());
    h.next('vote', 'reveal');
    expect(h.s.bets).toEqual({ a: BET_TIE });
  });

  it('the first round to start late enough is the last, and lists what everyone was picked for', () => {
    const h = start();
    h.wait(LAST_ROUND_AFTER_MS);
    h.vote('bbbbbb');
    h.next('reveal');
    expect(h.s.lastRound).toBe(true);
    h.vote('cccccc');
    h.next('reveal');
    expect(h.pub().titles.c).toHaveLength(1);
    h.next('over');
    expect(M.isOver(h.s)).toBe(true);
  });

  it('counting', () => {
    expect(topPicks({})).toEqual([]);
    expect(topPicks({ a: 'x', b: 'x', c: 'y', d: 'y', e: 'z' })).toEqual(['x', 'y']);
  });
});
