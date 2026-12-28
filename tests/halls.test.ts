import { afterEach, describe, expect, it, vi } from 'vitest';
import { BETS, COLUMNS, CONTENT, DAILY_DOUBLES, LAST_CLUE_AFTER_MS, MIN_BET_LIMIT, ROUND_ONE_UNTIL_MS, clueOf, hallsLogic as S } from '../src/games/halls/logic';
import { THEMES, setTheme } from '../src/core/theme';
import { hostTable } from './hosted';
import { findAnswer, tokens } from './match';

/** At the first pick, with no Daily Doubles about. `open` gets a clue to the buzzers; `say` has team t buzz and be judged. */
function game(n = 6) {
  const h = hostTable(S, n);
  h.next('teams', 'rules');
  h.s.daily = [];
  return {
    ...h,
    open: (c: number, r: number) => (h.act(`pick:${c}:${r}`), h.next('read')),
    say: (t: number, right: boolean) => (h.send(h.s.teams[t][0], { t: 'buzz' }), h.act(right ? 'right' : 'wrong')),
  };
}

describe.each(THEMES)('Jeopardy clues: %s', (t) => {
  const { categories, finals } = CONTENT[t];
  const all = [...categories.flatMap((c) => c.clues.flat()), ...finals];

  it('fill two boards, with spares, and fit the TV', () => {
    // The spares are either a second clue for every square, or enough categories for another game.
    const spare = categories.length >= 4 * COLUMNS ? 1 : 2;
    expect(categories.length).toBeGreaterThanOrEqual(2 * COLUMNS);
    for (const c of categories) for (const pool of c.clues) expect(pool.length, c.name).toBeGreaterThanOrEqual(spare);
    expect(finals.length).toBeGreaterThanOrEqual(12);
    expect(new Set(all.map((c) => c.q)).size).toBe(all.length);
    expect(new Set(all.map((c) => tokens(c.a).join(' '))).size).toBe(all.length);
    for (const c of all) expect(c.q.length, c.q).toBeLessThanOrEqual(105);
  });

  it('never give the answer away', () => {
    // Except in Stupid Answers, where that's the joke.
    const stupid = categories.find((c) => c.id === 'stupid')?.clues.flat() ?? [];
    for (const c of all.filter((x) => !stupid.includes(x))) expect(findAnswer([{ text: c.a, also: [] }], c.q), c.q).toBeNull();
  });

  it("never name one clue's answer in another that could share its game", () => {
    const flat = (x: string) => ` ${x.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
    const at = categories.flatMap((col, c) => col.clues.flatMap((pool, r) => pool.map((clue) => ({ clue, square: `${c}:${r}` }))));
    const leaks = at.flatMap(({ clue, square }) => {
      const answer = flat(clue.a).replace(/^ a /, ' ');
      return at.filter((x) => x.square !== square && flat(`${x.clue.q} ${x.clue.note ?? ''}`).includes(answer)).map((x) => `${clue.a} / ${x.clue.q}`);
    });
    expect(leaks).toEqual([]);
  });
});

describe('a theme with categories to spare', () => {
  afterEach(() => (vi.unstubAllGlobals(), setTheme('normal')));

  it('deals ones this TV has not played', () => {
    setTheme('newyear');
    const first = hostTable(S, 6, 1).s.deck as number[];
    const seen = first.map((i) => CONTENT.newyear.categories[i].clues[0][0].q);
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(seen), setItem: () => {}, removeItem: () => {} });
    const second = hostTable(S, 6, 1).s.deck as number[];
    expect(new Set([...first, ...second]).size).toBe(4 * COLUMNS);
  });
});

describe('Jeopardy', () => {
  it('right scores the clue and takes control', () => {
    const h = game();
    const picker = h.s.picker;
    expect(h.send(h.s.teams.flat().find((k: string) => k !== picker)!, { t: 'pick', c: 0, r: 0 })).toBe(false);
    expect(h.send(picker, { t: 'pick', c: 1, r: 4 })).toBe(true);
    expect(h.send(h.s.teams[2][0], { t: 'buzz' })).toBe(false); // the host is still reading
    h.next('read');
    h.say(2, true);
    expect(h.s).toMatchObject({ phase: 'reveal', scores: [0, 0, 500], control: 2 });
    expect(h.pub().answer).toBe(clueOf(h.s).a);
    h.next('reveal');
    expect(h.s.teams[2]).toContain(h.s.picker);
  });

  it('wrong costs half, never below zero, and the other teams get a go', () => {
    const h = game();
    h.open(0, 1);
    h.say(0, true);
    h.next('reveal');
    h.open(0, 0);
    h.say(0, false);
    expect(h.s).toMatchObject({ phase: 'buzz', scores: [150, 0, 0] });
    expect(h.send(h.s.teams[0][1], { t: 'buzz' })).toBe(false);
    h.say(1, false);
    h.say(2, false);
    expect(h.s).toMatchObject({ phase: 'reveal', scores: [150, 0, 0], control: 0 });
  });

  it('the host can reopen a mistaken buzz, buzz for a team, and undo a ruling', () => {
    const h = game();
    h.open(2, 2);
    h.send(h.s.teams[0][0], { t: 'buzz' });
    h.act('reopen');
    expect(h.s).toMatchObject({ phase: 'buzz', tries: [], scores: [0, 0, 0] });
    h.act('buzz:1');
    expect(h.s.buzz).toEqual({ team: 1, key: null });
    h.act('wrong');
    h.act('undo');
    expect(h.s).toMatchObject({ phase: 'answer', tries: [] });
    h.act('right');
    expect(h.s.scores).toEqual([0, 300, 0]);
  });

  /** Play the clue that ends round one, and start Double Jeopardy. */
  const toDouble = (h: ReturnType<typeof game>) => {
    h.wait(ROUND_ONE_UNTIL_MS);
    for (let r = 0; r < 2; r++) (h.open(0, r), h.say(0, true), h.next('reveal'));
    h.s.daily = [];
  };

  it('goes on to Double Jeopardy: new categories, twice the points, and the team behind picks first', () => {
    const h = game();
    const first = h.pub().columns.map((c: any) => c.name);
    h.wait(ROUND_ONE_UNTIL_MS);
    h.open(0, 0);
    h.say(0, true);
    h.next('reveal');
    expect(h.s).toMatchObject({ lastClue: true, boardNo: 0 });
    h.s.daily = [];
    h.open(0, 4);
    h.say(1, true);
    expect(h.hostPriv().then).toBe('double');
    h.next('reveal');
    expect(h.s).toMatchObject({ phase: 'pick', boardNo: 1, lastClue: false, control: 2 });
    expect(h.pub().columns.filter((c: any) => first.includes(c.name))).toEqual([]);
    expect(h.pub().values).toEqual([200, 400, 600, 800, 1000]);
    expect(h.s.daily).toHaveLength(DAILY_DOUBLES[1]);
    h.s.daily = [];
    h.open(3, 4);
    h.say(2, true);
    expect(h.s.scores).toEqual([100, 500, 1000]);
  });

  it('ends on a bet and an answer on paper', () => {
    const h = game();
    toDouble(h);
    h.s.scores = [0, 0, 0];
    h.wait(LAST_CLUE_AFTER_MS);
    h.open(0, 4);
    h.say(1, true);
    expect(h.s.lastClue).toBe(false); // it was picked in time
    h.next('reveal');
    expect(h.s.lastClue).toBe(true);
    h.open(1, 4);
    h.say(1, true);
    h.next('reveal');
    expect(h.s.phase).toBe('bet');
    expect(h.send(h.s.teams[0][1], { t: 'bet', n: BETS[1] })).toBe(true);
    expect(h.send(h.s.teams[0][0], { t: 'bet', n: BETS[3] })).toBe(true); // changed their minds
    h.act('bet:1:0.5');
    expect(JSON.stringify(h.pub())).not.toContain('"bets":[');
    h.next('bet');
    expect(h.s.bets).toEqual([MIN_BET_LIMIT, 1000, 0]);
    for (const m of ['mark:0:0', 'mark:0:1', 'mark:1:0', 'mark:2:0']) h.act(m);
    h.next('final');
    expect(h.s).toMatchObject({ phase: 'finalReveal', scores: [1000, 1000, 0] });
    h.next('finalReveal', 'over');
    expect(S.results(h.s)[h.s.teams[0][0]]).toBe(1000);
  });

  it('the host can switch between two and three teams; four or five players make two', () => {
    const h = hostTable(S, 6);
    expect(h.s.teams).toHaveLength(3);
    h.act('teams:2');
    expect(h.s.teams.map((t: string[]) => t.length)).toEqual([3, 3]);
    expect(h.act('teams:4')).toBe(false);
    expect(hostTable(S, 5).s.teams).toHaveLength(2);
  });
});

describe('Daily Doubles', () => {
  it('hide one on the first board and two on the second, and never tell the TV where', () => {
    for (let seed = 1; seed < 30; seed++) {
      const h = hostTable(S, 6, seed);
      h.next('teams', 'rules');
      expect(h.s.daily).toHaveLength(1);
      expect(h.s.daily[0][1]).toBeGreaterThan(0);
      expect(Object.keys(h.pub())).not.toContain('daily');
      expect(h.hostPriv().daily).toBeNull();
    }
  });

  /** The picker finds one worth 400 on the first board. */
  const found = () => {
    const h = game();
    h.s.daily = [[2, 3]];
    const { picker, control } = h.s;
    h.send(picker, { t: 'pick', c: 2, r: 3 });
    return { h, picker, control };
  };

  it('are bet on before anyone sees the clue, and only that team answers', () => {
    const { h, picker, control } = found();
    expect(h.s.phase).toBe('daily');
    expect(h.pub().clue).toBeNull();
    expect(h.hostPriv().answer).toBeNull();
    expect(h.priv(picker).daily.map((o: any) => o.points)).toEqual([150, 250, 400, 500]);
    const other = h.s.teams[(control + 1) % 3][0];
    expect(h.send(other, { t: 'daily', n: 1 })).toBe(false);
    expect(h.send(picker, { t: 'daily', n: 0.3 })).toBe(false);
    expect(h.send(picker, { t: 'daily', n: 1 })).toBe(true);
    expect(h.pub().clue).toBeTruthy();
    expect(h.send(other, { t: 'buzz' })).toBe(false);
    h.next('read');
    expect(h.s).toMatchObject({ phase: 'answer', buzz: { team: control, key: picker } });
    h.act('right');
    expect(h.s.scores[control]).toBe(500);
    expect(h.s.phase).toBe('reveal');
  });

  it('cost the whole bet when they miss, and nobody else gets a go', () => {
    const { h, control } = found();
    h.s.scores[control] = 1200;
    h.act('daily:0.5');
    h.next('read');
    h.act('wrong');
    expect(h.s.scores[control]).toBe(600);
    expect(h.s.phase).toBe('reveal');
    h.act('undo');
    expect(h.s).toMatchObject({ phase: 'answer', wager: { bet: 600 } });
  });

  it('always turn up, even when the clock ends a round first', () => {
    for (let seed = 1; seed < 40; seed++) {
      const h = hostTable(S, 6, seed);
      h.next('teams', 'rules');
      const seen = [0, 0];
      while (h.s.phase !== 'bet') {
        if (h.s.phase === 'daily') seen[h.s.boardNo]++;
        h.wait(35_000); // a very slow table
        h.tap({ t: 'next' });
      }
      expect(seen, `seed ${seed}`).toEqual(DAILY_DOUBLES);
    }
  });
});
