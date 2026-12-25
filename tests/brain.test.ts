import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../src/core/rng';
import { DUO, DUO_POINTS, LAST_ROUND_AFTER_MS, OPEN, OPEN_POINTS, WIN_BONUS, brainLogic as B, freshFirst, pairAt } from '../src/games/brain/logic';
import { hostTable } from './hosted';

const start = (n = 6) => {
  const h = hostTable(B, n);
  h.next('teams', 'rules');
  return h;
};
/** One team's whole turn. */
const turn = (h: ReturnType<typeof start>, match = true) => {
  h.next('think');
  h.act(match ? 'right' : 'wrong');
  h.next('result');
};

describe('Same Brain', () => {
  it('has 100+ unique prompts that fit the TV, and asks everything before repeating', () => {
    expect(OPEN.length).toBeGreaterThanOrEqual(100);
    expect(new Set([...OPEN, ...DUO]).size).toBe(OPEN.length + DUO.length);
    for (const p of [...OPEN, ...DUO]) expect(p.length).toBeLessThanOrEqual(75);
    const seen = [OPEN[5], OPEN[2], OPEN[9]];
    const order = freshFirst(OPEN, seen, mulberry32(1));
    expect(order.slice(-3)).toEqual(seen);
  });

  it('the host decides what matches, and can take it back', () => {
    const h = start();
    h.next('think');
    h.act('right');
    expect(h.s.score[0]).toBe(OPEN_POINTS);
    expect(h.act('undo')).toBe(true);
    expect(h.s).toMatchObject({ phase: 'say', score: [0, 0, 0], hits: [0, 0, 0] });
    h.act('wrong');
    expect(h.s.score[0]).toBe(0);
    h.next('result');
    expect(h.s).toMatchObject({ phase: 'think', turn: 1, undo: null });
  });

  it('every team gets a turn each round, and every third round is "which of you"', () => {
    const h = start();
    for (let r = 0; r < 3; r++) {
      expect(h.pub().duo).toBe(r === 2);
      for (let t = 0; t < 3; t++) {
        expect(h.s).toMatchObject({ round: r, turn: t });
        turn(h);
      }
    }
    expect(h.s.score).toEqual(Array(3).fill(2 * OPEN_POINTS + DUO_POINTS));
  });

  it('sends up everyone in a team equally often, with changing partners', () => {
    for (const n of [3, 4, 5, 8]) {
      const team = 'abcdefgh'.slice(0, n).split('');
      const pairs = Array.from({ length: n * 2 }, (_, r) => pairAt(team, r));
      const count = team.map((k) => pairs.flat().filter((x) => x === k).length);
      expect(Math.max(...count) - Math.min(...count)).toBeLessThanOrEqual(1);
      expect(new Set(pairs.map((p) => p.join(''))).size).toBeGreaterThan(2);
    }
  });

  it('passes over someone who dropped out', () => {
    const h = hostTable(B, 15);
    h.next('teams', 'rules');
    const gone = h.s.teams[1][0];
    h.drop(gone);
    turn(h);
    expect(h.s.up).toHaveLength(2);
    expect(h.s.up).not.toContain(gone);
  });

  it('the last round is worth double, and the winners get a bonus', () => {
    const h = start(4);
    turn(h, false);
    h.wait(LAST_ROUND_AFTER_MS);
    turn(h, false);
    expect(h.pub()).toMatchObject({ last: true, worth: OPEN_POINTS * 2 });
    turn(h);
    turn(h, false);
    h.next('over');
    expect(B.isOver(h.s)).toBe(true);
    const res = B.results(h.s);
    for (const k of h.s.teams[0]) expect(res[k]).toBe(OPEN_POINTS * 2 + WIN_BONUS);
    for (const k of h.s.teams[1]) expect(res[k]).toBe(0);
  });
});
