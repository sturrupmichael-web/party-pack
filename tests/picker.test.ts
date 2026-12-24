import { describe, expect, it } from 'vitest';
import { GAMES } from '../src/games';

describe('game picker order', () => {
  it('puts every new game before the older ones', () => {
    const firstOld = GAMES.findIndex((g) => !g.isNew);
    expect(firstOld).toBeGreaterThan(0);
    expect(GAMES.slice(firstOld).some((g) => g.isNew)).toBe(false);
  });

  it('lists each game once', () => {
    const ids = GAMES.map((g) => g.logic.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('dresses only the Christmas 2026 games for Christmas', () => {
    const festive = GAMES.filter((g) => g.festive).map((g) => g.logic.id);
    expect(festive.sort()).toEqual(['brain', 'halls', 'majority', 'most', 'oddone', 'poster', 'stocking']);
  });
});
