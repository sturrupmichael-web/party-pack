import { afterEach, describe, expect, it } from 'vitest';
import { GAMES, pickerGames, shownPick } from '../src/games';
import { packName } from '../src/ui/festive';
import { setTheme } from '../src/core/theme';
import { COLORS, avatar, useIcons } from '../src/ui/avatars';

afterEach(() => setTheme('normal'));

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

  it('dresses only the newer games in the theme', () => {
    const festive = GAMES.filter((g) => g.festive).map((g) => g.logic.id);
    expect(festive.sort()).toEqual(['brain', 'halls', 'loose', 'majority', 'most', 'oddone', 'poster', 'stocking']);
  });

  it('lists only the three featured games until the rest are switched on', () => {
    expect(pickerGames().map((g) => g.logic.id)).toEqual(['halls', 'stocking', 'loose']);
    expect(GAMES.slice(0, 3)).toEqual(pickerGames());
    expect(pickerGames(true)).toEqual(GAMES);
  });

  it('moves the highlight off a game that gets hidden', () => {
    expect(shownPick('mole', true)).toBe('mole');
    expect(shownPick('mole')).toBe('halls');
    expect(shownPick('most')).toBe('halls');
    expect(shownPick('poster')).toBe('halls');
    expect(shownPick('loose')).toBe('loose');
  });

  it.each([
    ['normal', 'Family', ['Jeopardy', 'Family Feud', 'Wheel of Fortune']],
    ['christmas', 'Christmas Family', ['Christmas Jeopardy', 'Christmas Family Feud', 'Wheel of Fortune']],
    ['newyear', 'New Year’s Family', ['New Year’s Jeopardy', 'New Year’s Family Feud', 'Wheel of Fortune']],
  ] as const)('%s renames the pack and its games', (t, first, titles) => {
    setTheme(t);
    expect(packName().first).toBe(first);
    expect(pickerGames().map((g) => g.logic.title)).toEqual(titles);
  });
});

describe('player icons', () => {
  it('gives 18 players different looks, in every set', () => {
    expect(new Set(COLORS).size).toBe(18);
    for (const set of ['office', 'festive', 'party', 'midnight'] as const) {
      useIcons(set);
      expect(new Set(Array.from({ length: 18 }, (_, i) => avatar(i))).size).toBe(18);
    }
  });
});
