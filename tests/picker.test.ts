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
});
