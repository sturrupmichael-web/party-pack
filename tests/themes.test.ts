/** The host's themes: separate points for each, and a phone to pick on for whoever hasn't got one. */
import { afterEach, describe, expect, it } from 'vitest';
import type { GameCtx, Seat } from '../src/core/game';
import { addPeople, changeTheme, introDue, newNight, places } from '../src/core/night';
import { standIn } from '../src/core/share';
import { asTheme, setTheme } from '../src/core/theme';
import { hallsLogic } from '../src/games/halls/logic';
import { hallsViews } from '../src/games/halls/views';
import { drawerOf, posterLogic } from '../src/games/poster/logic';
import { posterViews } from '../src/games/poster/views';
import { crownScreen } from '../src/ui/crown';
import { mulberry32 } from '../src/core/rng';

afterEach(() => setTheme('normal'));

describe('a night in each theme', () => {
  const night = () => {
    const n = newNight();
    addPeople(n, ['Ann', 'Bob'], () => 0.5);
    n.games.push({ id: 'halls', title: 'J', points: { fam1: 900, fam2: 100 }, typical: 500 });
    n.fixes = { fam1: 50 };
    n.introduced = 1e12;
    return n;
  };

  it('keeps Christmas points out of New Year’s, and gives them back', () => {
    const n = night(); // saved before there were themes, so it was Christmas
    changeTheme(n, 'newyear');
    expect(n).toMatchObject({ games: [], fixes: {} });
    expect(introDue(n, 1e12 + 1)).toBe(true);
    expect(n.people).toHaveLength(2);
    n.games.push({ id: 'poster', title: 'P', points: { fam2: 1000 }, typical: 500 });
    changeTheme(n, 'newyear');
    expect(n.games).toHaveLength(1);
    const saved = JSON.parse(JSON.stringify(n));
    changeTheme(saved, 'christmas');
    expect(saved).toMatchObject({ games: [{ id: 'halls' }], fixes: { fam1: 50 }, introduced: 1e12 });
    changeTheme(saved, 'newyear');
    expect(saved.games.map((g: any) => g.id)).toEqual(['poster']);
  });

  it('is Normal when it’s anything else', () => {
    expect([undefined, 'easter', 'newyear'].map(asTheme)).toEqual(['normal', 'normal', 'newyear']);
  });

  it('crowns whoever has the most, and shares the crown on a tie', () => {
    const rows = [900, 700, 700, 100].map((total, i) => ({ key: String(i), name: 'ABCD'[i], look: i, total }));
    expect(places(rows.map((r) => r.total))).toEqual([1, 2, 2, 4]);
    expect(crownScreen(rows, '')).toContain('A wins game night!');
    setTheme('newyear');
    expect(crownScreen(rows, '')).toContain('A is the New Year’s champion!');
    expect(crownScreen(rows.map((r) => ({ ...r, total: r.key < '2' ? 900 : 1 })), '')).toContain('A and B share the crown!');
  });
});

describe('no phone when it’s your turn', () => {
  const seats: Seat[] = 'abcdef'.split('').map((key) => ({ key, name: key.toUpperCase() }));
  const crews = [
    { name: 'The Ants', captain: 'a', keys: ['a', 'b', 'c'] },
    { name: 'The Bees', captain: 'd', keys: ['d', 'e', 'f'] },
  ];
  const ctx = (phones: Record<string, string>, drafted = true): GameCtx => ({ now: 1, rand: mulberry32(3), timer: 'normal', filter: true, active: seats.map((p) => p.key), phones, ...(drafted ? { crews } : {}) });

  it('is always the captain’s phone, or else a teammate’s', () => {
    const team = ['a', 'b', 'c'];
    expect(standIn(team, 'b', ctx({ a: 'a' }))).toBe('a');
    expect(standIn(team, 'b', ctx({ a: 'a', b: 'b' }))).toBe('a'); // even if they have their own
    expect(standIn(team, 'a', ctx({ a: 'a' }))).toBeNull();
    expect(standIn(team, 'b', ctx({ a: 'a', b: 'a' }))).toBeNull(); // already on that phone
    expect(standIn(team, 'b', ctx({ c: 'c', d: 'd' }))).toBe('c'); // the captain has none
    expect(standIn(team, 'b', ctx({ d: 'd' }))).toBeNull(); // never another team's
    expect(standIn(team, 'b', ctx({ a: 'a', b: 'b' }, false))).toBeNull();
    expect(standIn(team, 'b', ctx({ c: 'c' }, false))).toBe('c');
  });

  it('Jeopardy: the captain’s phone picks the clue and bets the Daily Double', () => {
    const c = ctx({ a: 'a', d: 'd' });
    const s = hallsLogic.setup(seats, c);
    hallsLogic.skip(s, c);
    hallsLogic.skip(s, c);
    s.control = 0;
    s.picker = 'b';
    s.daily = [[1, 2]];
    const pub = () => hallsLogic.publicState(s, c) as any;
    expect(hallsViews.lend!({ pub: pub(), mine: ['a'] })).toEqual({ to: 'b', from: 'a', secret: false });
    expect(hallsViews.lend!({ pub: pub(), mine: ['d'] })).toBeNull();
    const send = (key: string, data: object) => hallsLogic.onInput(s, { key, role: 'player' }, { step: s.step, ...data }, c);
    expect(send('d', { t: 'pick', c: 1, r: 2 })).toBe(false);
    expect(send('c', { t: 'pick', c: 1, r: 2 })).toBe(false);
    expect(send('a', { t: 'pick', c: 1, r: 2 })).toBe(true);
    expect(s.phase).toBe('daily');
    expect(hallsViews.lend!({ pub: pub(), mine: ['a'] })).toEqual({ to: 'b', from: 'a', secret: false });
    expect(send('a', { t: 'daily', n: 0.5 })).toBe(true);
  });

  it('Pictionary: the captain’s phone is passed over, behind a cover, to see the topics', () => {
    const c = ctx({ a: 'a', d: 'd' });
    const s = posterLogic.setup(seats, c);
    s.next = [1, 1];
    posterLogic.skip(s, c);
    posterLogic.skip(s, c);
    expect(s.seats[drawerOf(s)].key).toBe('b');
    const pub = posterLogic.publicState(s, c) as any;
    expect(posterViews.lend!({ pub, mine: ['a'] })).toEqual({ to: 'b', from: 'a', secret: true });
    expect(posterLogic.privateState(s, { key: 'a', role: 'player' }, c)).toBeNull();
    const choose = (key: string) => posterLogic.onInput(s, { key, role: 'player' }, { t: 'choose', turn: 0, i: 1 }, c);
    expect(choose('d')).toBe(false);
    expect(choose('a')).toBe(true);
    expect(s.phase).toBe('ready');
    // The captain guesses, so the phone goes back to showing nothing.
    expect(posterViews.lend!({ pub: posterLogic.publicState(s, c) as any, mine: ['a'] })).toBeNull();
  });
});
