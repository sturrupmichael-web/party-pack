/** Wheel of Fortune: turns, jumping in, the wheel, Flurries and the phrases themselves. */
import { describe, expect, it } from 'vitest';
import { THEMES } from '../src/core/theme';
import { CONTENT, FLURRY, JUMP_MISS, LAST_AFTER_MS, PETALS, type Petal, ROW, SOLVE, SPECIAL, VOWEL_COST, looseLogic, puzzle, teamLimit } from '../src/games/loose/logic';
import { looseViews, rows } from '../src/games/loose/views';
import { hostTable } from './hosted';

const TEXT = 'Tangled phone chargers';

/** Past the first Flurry, onto a phrase we know, with team 0 up. */
function table(people = 8) {
  const t = hostTable(looseLogic, people);
  t.next('teams', 'rules');
  t.act('giveup');
  t.s.control = t.s.teams.length - 1;
  t.s.deck[1] = CONTENT.normal.findIndex((p) => p.text === TEXT);
  t.next('reveal');
  /** Turn the wheel to this. */
  const spin = (petal: Petal) => {
    const at = PETALS.indexOf(petal);
    const real = t.ctx;
    looseLogic.host!.act!(t.s, 'spin', { ...real(), rand: () => (at + 0.5) / PETALS.length });
  };
  return { ...t, spin, up: () => t.s.picker as string };
}

describe('teams', () => {
  it('eight people are four pairs, and seven or six are three teams', () => {
    expect([4, 5, 6, 7, 8, 15].map(teamLimit)).toEqual([2, 2, 3, 3, 4, 4]);
    const sizes = (n: number) => hostTable(looseLogic, n).s.teams.map((x: string[]) => x.length).sort();
    expect(sizes(8)).toEqual([2, 2, 2, 2]);
    expect(sizes(7)).toEqual([2, 2, 3]);
    expect(sizes(6)).toEqual([2, 2, 2]);
  });
  it('partners take turns at the wheel', () => {
    const t = table();
    const ups = Array.from({ length: 8 }, () => (t.act('pass'), t.up()));
    expect(new Set(ups).size).toBe(8);
  });
});

describe('a turn', () => {
  it('fills the pot, goes on until a miss, and only the solver banks', () => {
    const t = table();
    t.spin(200);
    expect(t.send(t.up(), { t: 'letter', l: 'N' })).toBe(true);
    expect([t.s.pot, t.s.scores]).toEqual([[400, 0, 0, 0], [0, 0, 0, 0]]);
    expect(t.act('letter:N')).toBe(false);
    expect(t.send(t.up(), { t: 'vowel', l: 'E' })).toBe(true);
    expect(t.s.pot[0]).toBe(400 - VOWEL_COST);
    t.spin(2000);
    t.act('letter:G');
    expect(t.s.control).toBe(0);
    t.spin(150);
    t.act('letter:Z');
    expect([t.s.control, t.s.pot[0]]).toEqual([1, 4200]);
    const [a, b] = t.s.teams[0];
    t.act('buzz:0');
    t.act(`who:${b}`);
    t.act('right');
    expect(t.s.scores).toEqual([4200, 0, 0, 0]);
    expect((t.s.ledger.own[a] ?? 0) + (t.s.ledger.own[b] ?? 0)).toBe(4200);
  });
  it('a letter that isn’t there passes it on, and undo takes it back', () => {
    const t = table();
    t.spin(100);
    t.act('letter:Z');
    expect(t.s.control).toBe(1);
    t.act('undo');
    expect([t.s.control, t.s.phase, t.s.called]).toEqual([0, 'letter', []]);
  });
  it('running out of time passes it on', () => {
    const t = table();
    t.next('turn');
    expect([t.s.control, t.s.phase]).toEqual([1, 'turn']);
    t.spin(100);
    t.next('letter');
    expect(t.s.control).toBe(2);
  });
  it('only the team that’s up can play, on any of its phones', () => {
    const t = table();
    expect(t.send(t.s.teams[1][0], { t: 'spin' })).toBe(false);
    expect(t.send(t.s.teams[0].find((k: string) => k !== t.up()), { t: 'spin' })).toBe(true);
    expect(t.s.vane.spins).toBe(1);
  });
  it('a gust empties the pot but not the bank; a tangle leaves both', () => {
    const t = table();
    t.s.scores[0] = 1000;
    t.spin(200);
    t.act('letter:N');
    t.spin('gust');
    expect([t.s.phase, t.s.scores[0], t.s.pot[0]]).toEqual(['oops', 1000, 0]);
    t.next('oops');
    t.s.pot[1] = 300;
    t.spin('tangle');
    t.next('oops');
    expect([t.s.pot[1], t.s.control]).toEqual([300, 2]);
  });
  it('the magpie raids the biggest other pot, a double doubles yours, and a tailwind forgives a miss', () => {
    const t = table();
    t.s.pot = [0, 500, 900, 100];
    t.spin('magpie');
    t.act('letter:N');
    expect(t.s.pot).toEqual([2 * SPECIAL, 500, 900 - 2 * SPECIAL, 100]);
    t.spin('double');
    t.act('letter:T');
    expect(t.s.pot[0]).toBe(4 * SPECIAL + SPECIAL);
    t.spin('tailwind');
    t.act('letter:Z');
    expect([t.s.control, t.s.phase]).toEqual([0, 'turn']);
  });
  it('the last letter solves it', () => {
    const t = table();
    for (const l of 'TNGLDPHCRSAE') {
      t.s.control = 0;
      if ('AE'.includes(l)) t.act(`vowel:${l}`);
      else (t.spin(100), t.act(`letter:${l}`));
      if (l === 'E') expect(t.s.phase).toBe('turn');
    }
    t.act('vowel:O');
    expect(t.s.phase).toBe('reveal');
    expect(t.s.won).toMatchObject({ team: 0 });
  });
});

describe('jumping in', () => {
  it('is once a phrase, costs a miss, and puts the turn back as it was', () => {
    const t = table();
    t.s.scores[2] = 800;
    t.spin(300);
    const [k] = t.s.teams[2];
    expect(t.send(t.s.teams[0][0], { t: 'buzz' })).toBe(false);
    expect(t.send(k, { t: 'buzz' })).toBe(true);
    t.act('wrong');
    expect([t.s.phase, t.s.control, t.s.scores[2]]).toEqual(['letter', 0, 800 - JUMP_MISS]);
    expect(t.send(k, { t: 'buzz' })).toBe(false);
    t.send(t.s.teams[3][0], { t: 'buzz' });
    t.act('right');
    expect(t.s.scores[3]).toBe(SOLVE);
    t.next('reveal');
    expect(t.s.control).toBe(3);
  });
  it('a buzz by mistake costs nothing', () => {
    const t = table();
    t.act('buzz:1');
    t.act('reopen');
    expect([t.s.phase, t.s.jumped[1]]).toEqual(['turn', false]);
  });
});

describe('a Flurry', () => {
  it('drops in value with every letter, and one miss puts a team out', () => {
    const t = hostTable(looseLogic, 8);
    t.next('teams', 'rules', 'flurry', 'flurry');
    expect(t.pub().worth).toBe(FLURRY.from - 2 * FLURRY.less);
    t.act('buzz:0');
    t.act('wrong');
    expect(t.pub().canBuzz).toEqual([1, 2, 3]);
    t.act('buzz:1');
    t.act('right');
    expect(t.s.scores).toEqual([0, FLURRY.from - 2 * FLURRY.less, 0, 0]);
  });
});

describe('the last phrase', () => {
  it('is double, and never a Flurry', () => {
    const t = table();
    t.act('giveup');
    t.s.round = 2;
    t.wait(LAST_AFTER_MS);
    t.next('reveal');
    expect(t.pub()).toMatchObject({ last: true, flurry: false, worth: 2 * SOLVE });
    t.spin(200);
    const c = [...puzzle(t.s).text.toUpperCase()].find((x) => /[BCDFGHJ-NP-TV-Z]/.test(x))!;
    t.act(`letter:${c}`);
    expect(t.s.news.points).toBe(400 * t.s.news.count);
    t.act('giveup');
    t.next('reveal', 'over');
    expect(looseLogic.isOver(t.s)).toBe(true);
  });
});

describe('phones', () => {
  it('hidden letters are never sent', () => {
    const t = table();
    t.spin(100);
    t.act('letter:N');
    expect(t.pub().words.flat().filter(Boolean)).toEqual(['N', 'N']);
    expect(JSON.stringify([t.pub(), t.priv(t.up())]).toLowerCase()).not.toContain('tangled');
  });
  it('the pad offers a jump to the teams that have one', () => {
    const t = table();
    const ids = looseViews.pad!({ pub: t.pub(), priv: t.hostPriv(), players: [] }).groups!.flatMap((g) => g.buttons.map((b) => b.id));
    expect(ids.filter((x) => x.startsWith('buzz'))).toEqual(['buzz:1', 'buzz:2', 'buzz:3']);
  });
});

describe.each(THEMES)('%s phrases', (theme) => {
  const list = CONTENT[theme];
  it('has a hundred or more, all different', () => {
    expect(list.length).toBeGreaterThanOrEqual(100);
    expect(new Set(list.map((p) => p.text.toLowerCase())).size).toBe(list.length);
  });
  it.each(list.map((p) => p.text))('%s: fits the TV', (text) => {
    expect(text).toMatch(/^[A-Za-z][A-Za-z ,?'-]+$/);
    const words = text.split(' ').map((w) => [...w]);
    for (const w of words) expect(w.length).toBeLessThanOrEqual(ROW);
    expect(rows(words).length).toBeLessThanOrEqual(4);
  });
});
