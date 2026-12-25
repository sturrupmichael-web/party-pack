import { describe, expect, it } from 'vitest';
import { DOUBLE_ROUNDS, QUESTIONS, ROUNDS, VALUES, WIN_BONUS, majorityLogic as M, question } from '../src/games/majority/logic';
import { findAnswer } from './match';
import { hostTable } from './hosted';

/** Six at the table, with the first race on. */
function game() {
  const h = hostTable(M, 6);
  h.next('teams', 'rules');
  const g = {
    ...h,
    label: (i: number) => question(h.s).answers[i].text,
    hit: (i: number) => h.act(`hit:${i}`),
    miss: () => h.act('miss'),
    /** Team 0's racer buzzes and wins the board with answer `i`; team 1's racer misses. */
    winRace(i: number) {
      h.send(h.s.racers[0], { t: 'buzz' });
      g.hit(i);
      if (i) g.miss();
      h.next('raceEnd');
    },
  };
  return g;
}

describe('Family Feud questions', () => {
  it('are complete, and every accepted wording finds its own answer', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    expect(new Set(QUESTIONS.map((q) => q.q)).size).toBe(QUESTIONS.length);
    const wrong: string[] = [];
    for (const q of QUESTIONS) {
      expect(q.answers).toHaveLength(VALUES.length);
      expect(q.talk).toBeTruthy();
      q.answers.forEach((a, i) => {
        for (const w of [a.text, ...a.also]) {
          const got = findAnswer(q.answers, w);
          if (got !== i) wrong.push(`${q.id}: "${w}" is under "${a.text}" but finds "${got === null ? 'nothing' : q.answers[got].text}"`);
        }
      });
    }
    expect(wrong).toEqual([]);
  });
});

describe('Family Feud', () => {
  it('splits six players 3v3, announces them, then goes over the rules', () => {
    const h = hostTable(M, 6);
    expect(h.s.teams.map((t: string[]) => t.length)).toEqual([3, 3]);
    expect(h.s.phase).toBe('teams');
    h.next('teams');
    expect(h.s.phase).toBe('rules');
    h.next('rules');
    expect(h.s.phase).toBe('race');
  });

  it('the first racer to buzz answers, and the other gets a go at a better one', () => {
    const h = game();
    const [a, b] = h.s.racers;
    expect(h.act('hit:0')).toBe(false); // nobody has buzzed
    expect(h.send(b, { t: 'buzz' })).toBe(true);
    expect(h.send(a, { t: 'buzz' })).toBe(false);
    h.hit(3);
    expect(h.s).toMatchObject({ phase: 'face', up: [a] });
    expect(h.hit(3)).toBe(false); // already up
    h.hit(2);
    expect(h.s).toMatchObject({ phase: 'raceEnd', control: 0, bank: VALUES[2] + VALUES[3] });
  });

  it('the top answer ends the race on the spot', () => {
    const h = game();
    h.act(`buzz:${h.s.racers[1]}`);
    h.hit(0);
    expect(h.s).toMatchObject({ phase: 'raceEnd', control: 1 });
  });

  it('two dud races come down to a coin flip', () => {
    const h = game();
    const first = [...h.s.racers];
    h.next('race');
    expect(h.s).toMatchObject({ phase: 'raceEnd', control: null });
    h.next('raceEnd');
    expect(h.s.racers).not.toEqual(first);
    h.send(h.s.racers[0], { t: 'buzz' });
    h.miss();
    h.miss();
    expect(h.s.control).not.toBeNull();
    expect(h.s.coinFlip).toBe(true);
  });

  it('team mates take turns; clearing the board banks the pot', () => {
    const h = game();
    h.winRace(0);
    const went = [];
    for (let i = 1; i < 6; i++) {
      went.push(h.s.up[0]);
      h.hit(i);
      h.next('turnEnd');
    }
    expect(new Set(went.slice(0, 3)).size).toBe(3);
    expect(h.s).toMatchObject({ phase: 'reveal', scores: [VALUES.reduce((x, y) => x + y), 0] });
  });

  it('three misses let the other team steal the pot, or leave it', () => {
    for (const steals of [true, false]) {
      const h = game();
      h.winRace(0);
      for (let i = 0; i < 3; i++) (h.miss(), h.next('turnEnd'));
      expect(h.s.phase).toBe('steal');
      expect(h.s.teams[1]).toContain(h.s.up[0]);
      if (steals) h.hit(1);
      else h.miss();
      h.next('stealEnd');
      expect(h.s.scores).toEqual(steals ? [0, VALUES[0] + VALUES[1]] : [VALUES[0], 0]);
    }
  });

  it('a slip of the thumb can be undone, even from the next screen', () => {
    const h = game();
    h.winRace(0);
    const [first, line] = [h.s.up[0], [...h.s.next]];
    h.miss();
    h.next('turnEnd');
    expect(h.s.up[0]).not.toBe(first);
    expect(h.act('undo')).toBe(true);
    expect(h.s).toMatchObject({ phase: 'turn', strikes: 0, up: [first], next: line, bank: VALUES[0] });
    expect(h.act('undo')).toBe(false);
  });

  it('passes over dropped phones', () => {
    const h = game();
    h.winRace(0);
    const gone = h.s.teams[0][h.s.next[0]];
    h.drop(gone);
    h.hit(1);
    h.next('turnEnd');
    expect(h.s.up[0]).not.toBe(gone);
  });

  it('the last rounds are double, and the winners get a bonus', () => {
    const h = game();
    for (let r = 0; r < ROUNDS; r++) {
      expect(h.pub().double).toBe(r >= ROUNDS - DOUBLE_ROUNDS);
      h.winRace(0);
      for (let i = 1; i < 6; i++) (h.hit(i), h.next('turnEnd'));
      h.next('reveal');
    }
    const all = VALUES.reduce((x, y) => x + y) * (ROUNDS + DOUBLE_ROUNDS);
    expect(h.s).toMatchObject({ phase: 'over', winner: 0, scores: [all, 0] });
    expect(M.results(h.s)[h.s.teams[0][0]]).toBe(all + WIN_BONUS);
  });
});
