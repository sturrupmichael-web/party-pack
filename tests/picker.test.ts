import { describe, expect, it } from 'vitest';
import { GAMES, pickerGames, shownPick } from '../src/games';
import { canRehearse, packName } from '../src/ui/festive';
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

  it('lists only the three featured games until the rest are switched on', () => {
    expect(pickerGames().map((g) => g.logic.title)).toEqual(['Christmas Jeopardy', 'Christmas Family Feud', 'Pictionary']);
    expect(GAMES.slice(0, 3)).toEqual(pickerGames());
    expect(pickerGames(true)).toEqual(GAMES);
  });

  it('moves the highlight off a game that gets hidden', () => {
    expect(shownPick('mole', true)).toBe('mole');
    expect(shownPick('mole')).toBe('halls');
    expect(shownPick('most')).toBe('halls');
    expect(shownPick('poster')).toBe('poster');
  });

  it('goes by its Christmas name only while the other games are hidden', () => {
    expect(packName().first).toBe('Christmas Family');
    expect(packName(true).first).toBe('Game Night');
  });

  it('offers the play-test for every Christmas game, listed or not', () => {
    expect(canRehearse(false, 'halls')).toBe(true);
    expect(canRehearse(true, 'brain')).toBe(true);
    expect(canRehearse(true, 'mole')).toBe(false);
  });
});

describe('player icons', () => {
  it('gives 18 players different looks, in either set', () => {
    expect(new Set(COLORS).size).toBe(18);
    expect(new Set(FESTIVE_NAMES).size).toBe(18);
    for (const on of [true, false]) {
      useFestiveIcons(on);
      expect(new Set(Array.from({ length: 18 }, (_, i) => avatar(i))).size).toBe(18);
    }
  });
});
