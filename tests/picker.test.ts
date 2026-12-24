import { describe, expect, it } from 'vitest';
import { GAMES, pickerGames, shownPick } from '../src/games';
import { packName } from '../src/ui/festive';
import { COLORS, FESTIVE_NAMES, avatar, useFestiveIcons } from '../src/ui/avatars';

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

  it('hides the older games until they are switched on', () => {
    expect(pickerGames().every((g) => g.isNew)).toBe(true);
    expect(pickerGames(true)).toEqual(GAMES);
  });

  it('moves the highlight off a game that gets hidden', () => {
    expect(shownPick('mole', true)).toBe('mole');
    expect(shownPick('mole')).toBe(pickerGames()[0].logic.id);
    expect(shownPick('poster')).toBe('poster');
  });

  it('goes by its Christmas name only while the older games are hidden', () => {
    expect(packName().first).toBe('Christmas Family');
    expect(packName(true).first).toBe('Game Night');
  });
});

describe('player icons', () => {
  it('gives 16 players different looks, in either set', () => {
    expect(new Set(COLORS).size).toBe(16);
    expect(new Set(FESTIVE_NAMES).size).toBe(16);
    for (const on of [true, false]) {
      useFestiveIcons(on);
      expect(new Set(Array.from({ length: 16 }, (_, i) => avatar(i))).size).toBe(16);
    }
  });
});
