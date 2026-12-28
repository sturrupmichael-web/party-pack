import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import christmas from '../src/games/stocking/christmas.json';
import { THEMES, setTheme } from '../src/core/theme';
import { COAL_MAX, IN_PLAY as BY_THEME, LAST_CALL_MS, MAX_RACES, QUESTIONS as EVERY, SCORE_SCALE, WIN_BONUS, question, stockingLogic as S } from '../src/games/stocking/logic';
import { findAnswer } from './match';
import { hostTable } from './hosted';

/** Six at the table in three teams of two, with the first face-off up. */
function game(seats: Parameters<typeof hostTable>[1] = 6) {
  const h = hostTable(S, seats);
  h.next('teams', 'rules', 'read');
  const g = {
    ...h,
    /** This team buzzes and gets answer i (null for a miss). */
    face: (team: number, i: number | null) => (h.act(`buzz:${h.s.racers[team]}`), h.act(i === null ? 'miss' : `hit:${i}`)),
    hit: (i: number) => (h.act(`hit:${i}`), h.next('turnEnd')),
    miss: () => (h.act('miss'), h.next('turnEnd')),
    /** Team wins the face-off with answer 0 and then gets nothing but coal. */
    toSteal: (team: number) => (g.face(team, 0), h.next('raceEnd'), Array.from({ length: COAL_MAX }).forEach(g.miss)),
  };
  return g;
}
const points = (h: { s: any }, ...is: number[]) => is.reduce((a, i) => a + question(h.s).points[i], 0);

const QUESTIONS = EVERY.normal;

describe.each(THEMES)('Family Feud questions: %s', (t) => {
  const QUESTIONS = EVERY[t];
  const IN_PLAY = BY_THEME[t];
  beforeEach(() => setTheme(t));
  afterEach(() => setTheme('normal'));

  it('are complete, and every accepted wording finds its own answer', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(t === 'newyear' ? 50 : 100);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    expect(new Set(QUESTIONS.map((q) => q.q)).size).toBe(QUESTIONS.length);
    const wrong: string[] = [];
    for (const q of QUESTIONS) {
      expect(q.answers).toHaveLength(5);
      expect(q.points).toHaveLength(5);
      // The show's own points stop at its top five answers, so they fall short of 100.
      expect(q.points.reduce((a, b) => a + b), q.id).toBeLessThanOrEqual(100);
      // Only New Year's has any of our own, and those must not claim to be the show's.
      if (t !== 'newyear') expect(q.aired, q.id).toBeGreaterThan(0);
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

  it('only come up if approved, and seen ones still come round again', () => {
    const approved = t === 'christmas' ? (christmas.approved as number[]) : [];
    if (approved.length) expect(IN_PLAY.map((q) => q.id).sort()).toEqual(approved.map((n) => `aired-${n}`).sort());
    const all = IN_PLAY.map((q) => q.id).sort();
    expect([...game().s.questions].sort()).toEqual(all);
    // A TV that has already asked every question.
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify(QUESTIONS.map((q) => q.id)), setItem: () => {}, removeItem: () => {} });
    expect([...game().s.questions].sort()).toEqual(all);
    // Michael's rule: a random order every time, even once they've all been asked.
    expect(hostTable(S, 6, 1).s.questions).not.toEqual(hostTable(S, 6, 2).s.questions);
    vi.unstubAllGlobals();
  });

  it('say on the TV which season of the show asked them', () => {
    const h = game();
    expect(h.pub().aired).toBe(question(h.s).aired);
  });
});

describe('Family Feud', () => {
  it('one from each team faces off, and the first right answer wins the stockings', () => {
    const h = game();
    expect(h.s.teams.map((t: string[]) => t.length)).toEqual([2, 2, 2]);
    expect(h.s.racers.map((k: string) => h.s.teams.findIndex((t: string[]) => t.includes(k)))).toEqual([0, 1, 2]);
    expect(h.send(h.s.racers[1], { t: 'buzz' })).toBe(true);
    expect(h.send(h.s.racers[2], { t: 'buzz' })).toBe(false);
    h.act('miss');
    // A miss lets the other two buzz, but not the same team again.
    expect(h.s).toMatchObject({ phase: 'race', tried: [1], coal: 0 });
    expect(h.send(h.s.racers[1], { t: 'buzz' })).toBe(false);
    h.face(2, 3);
    expect(h.s).toMatchObject({ phase: 'raceEnd', control: 2, pot: points(h, 3), scores: [0, 0, 0] });
    h.next('raceEnd');
    expect(h.s).toMatchObject({ phase: 'turn', turn: 2 });
  });

  it('the buzzers stay shut until the host opens them', () => {
    const h = hostTable(S, 6);
    h.next('teams', 'rules');
    const racer = h.s.racers[0];
    expect(h.send(racer, { t: 'buzz' })).toBe(false);
    expect(h.s.phase).toBe('read');
    h.next('read');
    expect(h.send(racer, { t: 'buzz' })).toBe(true);
  });

  it("a teammate's phone buzzes for whoever is up, who may not have one", () => {
    const h = game();
    const mate = h.s.teams[1].find((k: string) => !h.s.racers.includes(k));
    expect(h.priv(mate).up).toBe(true);
    expect(h.send(mate, { t: 'buzz' })).toBe(true);
    expect(h.s).toMatchObject({ phase: 'face', turn: 1, up: h.s.racers[1] });
    h.act('miss');
    // That was the team's one go.
    expect(h.priv(mate).up).toBe(false);
    expect(h.send(mate, { t: 'buzz' })).toBe(false);
  });

  it('a buzz by mistake can be taken back', () => {
    const h = game();
    h.act(`buzz:${h.s.racers[0]}`);
    expect(h.act('reopen')).toBe(true);
    expect(h.s).toMatchObject({ phase: 'race', tried: [] });
    expect(h.send(h.s.racers[0], { t: 'buzz' })).toBe(true);
  });

  it('new players step up when nobody knows, and then the team behind gets the stockings', () => {
    const h = game();
    h.s.scores = [50, 10, 30];
    const first = [...h.s.racers];
    h.next('race');
    expect(h.s.control).toBeNull();
    h.next('raceEnd');
    expect(h.s.racers.some((k: string) => first.includes(k))).toBe(false);
    for (let i = 1; i < MAX_RACES; i++) h.next('read', 'race');
    expect(h.s).toMatchObject({ phase: 'raceEnd', control: 1, gifted: true });
  });

  it('filling every stocking banks the pot', () => {
    const h = game();
    h.face(0, 0);
    h.next('raceEnd');
    for (const i of [1, 2, 3, 4]) h.hit(i);
    expect(h.s).toMatchObject({ phase: 'reveal', scores: [points(h, 0, 1, 2, 3, 4), 0, 0], won: { team: 0, stolen: false } });
  });

  it('after three lumps both other teams get a guess, whoever is behind first', () => {
    const h = game();
    h.s.scores = [0, 40, 20];
    h.toSteal(0);
    expect(h.s).toMatchObject({ phase: 'steal', turn: 2, coal: COAL_MAX });
    h.act('miss');
    expect(h.pub().thieves).toEqual([1]);
    h.next('stealEnd');
    expect(h.s).toMatchObject({ phase: 'steal', turn: 1 });
    h.act('hit:2');
    h.next('stealEnd');
    expect(h.s).toMatchObject({ phase: 'reveal', scores: [0, 40 + points(h, 0, 2), 20], won: { team: 1, stolen: true } });
  });

  it('if both miss, the pot stays where it was', () => {
    const h = game();
    h.toSteal(1);
    for (let i = 0; i < 2; i++) (h.act('miss'), h.next('stealEnd'));
    expect(h.s).toMatchObject({ phase: 'reveal', scores: [0, points(h, 0), 0], won: { team: 1, stolen: false } });
  });

  it('a player keeps the credit for what they found, and the pot goes to the team that took it', () => {
    const h = game();
    const finder = h.s.racers[0];
    h.toSteal(0);
    const thief = h.s.up;
    h.act('hit:1');
    h.next('stealEnd', 'reveal');
    expect(h.s.ledger.own).toEqual({ [finder]: QUESTIONS.find((q) => q.id === h.s.questions[0])!.points[0], [thief]: QUESTIONS.find((q) => q.id === h.s.questions[0])!.points[1] });
    const t = h.s.teams.findIndex((x: string[]) => x.includes(thief));
    expect(Object.keys(h.s.ledger.team).sort()).toEqual([...h.s.teams[t]].sort());
  });

  it('undoing a miss clears the coal and nobody loses their place', () => {
    const h = game();
    h.face(0, 0);
    h.next('raceEnd');
    const [first, line] = [h.s.up, [...h.s.next]];
    h.miss();
    const second = h.s.up;
    h.act('undo');
    expect(h.s).toMatchObject({ phase: 'turn', up: first, coal: 0, lumps: {}, next: line });
    h.hit(1);
    expect(h.s.up).toBe(second);
  });

  it('undoing works in a face-off and a steal too', () => {
    const h = game();
    h.face(0, null);
    h.act('undo');
    expect(h.s).toMatchObject({ phase: 'face', turn: 0, tried: [] });
    h.act('hit:0');
    h.next('raceEnd');
    for (let i = 0; i < COAL_MAX; i++) h.miss();
    h.act('hit:1');
    h.act('undo');
    expect(h.s).toMatchObject({ phase: 'steal', tried: [], pot: points(h, 0) });
  });

  it('the last question is double, and the winners get a bonus', () => {
    const h = game();
    h.toSteal(0);
    h.act('hit:1');
    h.wait(LAST_CALL_MS);
    h.next('stealEnd', 'reveal');
    expect(h.s.last).toBe(true);
    h.next('read');
    const before = h.s.scores[2];
    h.face(2, 0);
    h.next('raceEnd');
    for (const i of [1, 2, 3, 4]) h.hit(i);
    expect(h.s.scores[2]).toBe(before + 2 * points(h, 0, 1, 2, 3, 4));
    h.next('reveal');
    expect(h.s).toMatchObject({ phase: 'over', winner: 2 });
    expect(S.results(h.s)[h.s.teams[2][0]]).toBe(h.s.scores[2] * SCORE_SCALE + WIN_BONUS);
  });
});

describe('Christmas Family Feud teams', () => {
  const people = 'abcdefghijklmnopq'.split('').map((key) => ({ key, name: key }));
  const setup = (n: number, lastTeams?: string[][], rehearse = false) => S.setup(people.slice(0, n), { ...hostTable(S, 2).ctx(), lastTeams, rehearse });

  it('are three from six players up, and in a play-test from three', () => {
    expect([2, 4, 5, 6, 15, 17].map((n) => setup(n).teams.length)).toEqual([2, 2, 2, 3, 3, 3]);
    expect([4, 5, 6].map((n) => setup(n, undefined, true).teams.length)).toEqual([3, 3, 3]);
  });

  it('stay the same as in Christmas Jeopardy, with newcomers on the smallest', () => {
    const jeopardy = [['a', 'e'], ['b', 'gone'], ['c', 'd', 'f']];
    const s = setup(7, jeopardy);
    expect(s.teams).toEqual([['a', 'e'], ['b', 'g'], ['c', 'd', 'f']]);
    expect(s.carried).toBe(true);
    const h = hostTable(S, 7);
    Object.assign(h.s, JSON.parse(JSON.stringify(s)));
    expect(h.act('shuffle')).toBe(true);
    expect(h.s.carried).toBe(false);
  });

  it('are dealt afresh when a Jeopardy team has nobody left', () => {
    const s = setup(6, [['a', 'b', 'c'], ['d', 'e', 'f'], ['gone']]);
    expect(s.carried).toBe(false);
    expect(s.teams.map((t) => t.length)).toEqual([2, 2, 2]);
  });

  it('the host can make it two and back to three', () => {
    const h = hostTable(S, 15);
    expect(h.act('teams:2')).toBe(true);
    expect(h.s.teams.map((t: string[]) => t.length).sort()).toEqual([7, 8]);
    h.next('teams', 'rules');
    expect(h.s.racers).toHaveLength(2);
    expect(h.act('teams:3')).toBe(false);
  });
});
