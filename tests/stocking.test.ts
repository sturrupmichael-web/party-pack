import { describe, expect, it } from 'vitest';
import { COAL_MAX, LAST_CALL_MS, QUESTIONS, SCORE_SCALE, WIN_BONUS, question, stockingLogic as S } from '../src/games/stocking/logic';
import { findAnswer } from './match';
import { hostTable } from './hosted';

/** Six at the table, with the first question up. */
function game() {
  const h = hostTable(S, 6);
  h.next('teams', 'rules');
  return { ...h, hit: (i: number) => (h.act(`hit:${i}`), h.next('turnEnd')), miss: () => (h.act('miss'), h.next('turnEnd')) };
}

describe('Christmas Family Feud questions', () => {
  it('are complete, and every accepted wording finds its own answer', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    expect(new Set(QUESTIONS.map((q) => q.q)).size).toBe(QUESTIONS.length);
    const wrong: string[] = [];
    for (const q of QUESTIONS) {
      expect(q.answers).toHaveLength(5);
      expect(q.points).toHaveLength(5);
      // The show's own points stop at its top five answers, so they fall short of 100.
      const total = q.points.reduce((a, b) => a + b);
      if (q.aired) expect(total, q.id).toBeLessThanOrEqual(100);
      else expect(total, q.id).toBe(100);
      expect([...q.points].sort((a, b) => b - a), q.id).toEqual(q.points);
      expect(q.talk).toBeTruthy();
      q.answers.forEach((a, i) => {
        // Michael's rule: every answer is one or two words.
        expect(a.text.split(/\s+/).length, `${q.id}: ${a.text}`).toBeLessThanOrEqual(2);
        for (const w of [a.text, ...a.also]) {
          const got = findAnswer(q.answers, w);
          if (got !== i) wrong.push(`${q.id}: "${w}" is under "${a.text}" but finds "${got === null ? 'nothing' : q.answers[got].text}"`);
        }
      });
    }
    expect(wrong).toEqual([]);
  });

  it('take turns between the real show and our own, and the TV says which', () => {
    const h = game();
    const aired = h.s.questions.slice(0, 20).map((id: string) => QUESTIONS.find((q) => q.id === id)!.aired !== null);
    expect(aired).toEqual(Array.from({ length: 20 }, (_, i) => i % 2 === 0));
    expect(h.pub().aired).toBe(question(h.s).aired);
  });
});

describe('Christmas Family Feud', () => {
  it('teams alternate, and a right answer scores straight away', () => {
    const h = game();
    expect(h.s.teams.map((t: string[]) => t.length)).toEqual([3, 3]);
    expect(h.s.turn).toBe(0);
    h.act('hit:2');
    expect(h.s).toMatchObject({ phase: 'turnEnd', scores: [question(h.s).points[2], 0] });
    expect(h.act('hit:1')).toBe(false); // one ruling a go
    h.next('turnEnd');
    expect(h.s).toMatchObject({ phase: 'turn', turn: 1 });
    expect(h.act('hit:2')).toBe(false); // already up
  });

  it('two lumps of coal put a team out while the other keeps guessing', () => {
    const h = game();
    for (let i = 0; i < COAL_MAX; i++) (h.miss(), h.hit(i));
    expect(h.s).toMatchObject({ turn: 1, coal: [COAL_MAX, 0] });
    h.miss();
    expect(h.s.turn).toBe(1);
    h.miss();
    expect(h.s.phase).toBe('reveal');
    expect(h.pub().board.every(Boolean)).toBe(true);
  });

  it('undoing a miss clears the coal and nobody loses their place', () => {
    const h = game();
    const [first, line] = [h.s.up, [...h.s.next]];
    h.miss();
    const rival = h.s.up;
    h.act('undo');
    expect(h.s).toMatchObject({ phase: 'turn', up: first, coal: [0, 0], lumps: {}, next: line });
    h.hit(0);
    expect(h.s.up).toBe(rival);
  });

  it('the last question is double and the team behind goes first', () => {
    const h = game();
    for (let i = 0; i < 5; i++) (h.hit(i));
    h.wait(LAST_CALL_MS);
    h.next('reveal');
    expect(h.s.last).toBe(true);
    const [a, b] = h.s.scores;
    expect(h.s.turn).toBe(a < b ? 0 : 1);
    const { turn, scores } = h.s;
    const before = scores[turn];
    h.hit(0);
    expect(h.s.scores[turn]).toBe(before + 2 * question(h.s).points[0]);
    for (let i = 1; i < 5; i++) h.hit(i);
    h.next('reveal');
    expect(h.s.phase).toBe('over');
    const w = h.s.winner;
    if (w !== null) expect(S.results(h.s)[h.s.teams[w][0]]).toBe(h.s.scores[w] * SCORE_SCALE + WIN_BONUS);
  });
});
