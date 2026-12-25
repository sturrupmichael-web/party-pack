import { describe, expect, it } from 'vitest';
import { BETS, CATEGORIES, CLUES, FINALS, MIN_BET_LIMIT, clueOf, hallsLogic as S } from '../src/games/halls/logic';
import { hostTable } from './hosted';
import { findAnswer, tokens } from './match';

const ALL = CLUES.flat(2);

/** At the first pick. `open` gets a clue to the buzzers; `say` has team t buzz and be judged. */
function game(n = 6) {
  const h = hostTable(S, n);
  h.next('teams', 'rules');
  return {
    ...h,
    open: (c: number, r: number) => (h.act(`pick:${c}:${r}`), h.next('read')),
    say: (t: number, right: boolean) => (h.send(h.s.teams[t][0], { t: 'buzz' }), h.act(right ? 'right' : 'wrong')),
  };
}

describe('Christmas Jeopardy', () => {
  it('has 148 unique clues, at least four for every square, that fit the TV', () => {
    expect(CATEGORIES).toHaveLength(6);
    for (const col of CLUES) for (const pool of col) expect(pool.length).toBeGreaterThanOrEqual(4);
    expect(new Set([...ALL, ...FINALS].map((c) => c.q)).size).toBe(160);
    expect(new Set([...ALL, ...FINALS].map((c) => tokens(c.a).join(' '))).size).toBe(160);
    for (const c of [...ALL, ...FINALS]) expect(c.q.length, c.q).toBeLessThanOrEqual(105);
  });

  it('never gives the answer away in the clue', () => {
    for (const c of [...ALL, ...FINALS]) expect(findAnswer([{ text: c.a, also: [] }], c.q), c.q).toBeNull();
  });

  it("never names one clue's answer in another that could share its board", () => {
    const flat = (x: string) => ` ${x.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
    const at = CLUES.flatMap((col, c) => col.flatMap((pool, r) => pool.map((clue) => ({ clue, square: `${c}:${r}` }))));
    const leaks = at.flatMap(({ clue, square }) => {
      const answer = flat(clue.a).replace(/^ a /, ' ');
      return at.filter((x) => x.square !== square && flat(`${x.clue.q} ${x.clue.note ?? ''}`).includes(answer)).map((x) => `${clue.a} / ${x.clue.q}`);
    });
    expect(leaks).toEqual([]);
  });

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

  it('ends on a bet and an answer on paper', () => {
    const h = game();
    h.wait(23 * 60_000);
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
    expect(h.s.bets).toEqual([MIN_BET_LIMIT, 500, 0]);
    for (const m of ['mark:0:0', 'mark:0:1', 'mark:1:0', 'mark:2:0']) h.act(m);
    h.next('final');
    expect(h.s).toMatchObject({ phase: 'finalReveal', scores: [1000, 500, 0] });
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
