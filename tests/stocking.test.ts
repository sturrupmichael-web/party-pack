import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { findAnswer } from '../src/games/majority/match';
import { COAL_MAX, LAST_CALL_MS, QUESTIONS, SCORE_SCALE, WIN_BONUS, question, stockingLogic as S } from '../src/games/stocking/logic';

function game(n = 6, timer: GameCtx['timer'] = 'normal', seed = 7) {
  const seats = 'abcdefgh'.slice(0, n).split('').map((k) => ({ key: k, name: k }));
  let now = 1_000_000;
  let active = seats.map((p) => p.key);
  const rand = mulberry32(seed);
  const ctx = (): GameCtx => ({ now, rand, timer, filter: true, active });
  const s = S.setup(seats, ctx());
  const h = {
    s,
    ctx,
    drop: (k: string) => (active = active.filter((x) => x !== k)),
    say: (key: string, text: string, t = 'answer') => S.onInput(s, { key, role: 'player' }, { t, text, step: s.step }, ctx()),
    wait: (ms: number) => ((now += ms), S.tick(s, ctx())),
    label: (i: number) => question(s).answers[i].text,
    pub: () => S.publicState(s, ctx()) as any,
    priv: (key: string) => S.privateState(s, { key, role: 'player' }, ctx()) as any,
    hit: (i: number) => (h.say(s.up!, h.label(i)), h.wait(5000)),
    miss: (w: string) => (h.say(s.up!, w), h.wait(5000)),
  };
  h.wait(27_000);
  return h;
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
      expect(q.points.reduce((a, b) => a + b), q.id).toBe(100);
      expect([...q.points].sort((a, b) => b - a), q.id).toEqual(q.points);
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

describe('Christmas Family Feud', () => {
  it('splits six players 3v3, keeps the answers secret, and only the player up can guess', () => {
    const h = game();
    expect(h.s.teams.map((t) => t.length)).toEqual([3, 3]);
    expect(h.s.phase).toBe('turn');
    expect(h.pub().board).toEqual(Array(5).fill(null));
    const [mate] = h.s.teams[h.s.turn].filter((k) => k !== h.s.up);
    const [rival] = h.s.teams[1 - h.s.turn];
    expect(h.say(mate, h.label(0))).toBe(false);
    expect(h.say(rival, h.label(0))).toBe(false);
    expect(S.onInput(h.s, { key: h.s.up!, role: 'player' }, { t: 'answer', text: h.label(0), step: h.s.step - 1 }, h.ctx())).toBe(false);
  });

  it('teams alternate, and a right answer scores straight away', () => {
    const h = game();
    const pts = question(h.s).points;
    expect(h.s.turn).toBe(0);
    h.hit(1);
    expect(h.s.scores).toEqual([pts[1], 0]);
    expect(h.s.turn).toBe(1);
    h.hit(0);
    expect(h.s.scores).toEqual([pts[1], pts[0]]);
    expect(h.s.turn).toBe(0);
  });

  it('two lumps of coal put a team out while the other keeps guessing', () => {
    const h = game();
    h.miss('zzqx');
    h.hit(0);
    h.miss('qqzv');
    expect(h.s.coal).toEqual([COAL_MAX, 0]);
    for (const i of [1, 2, 3]) {
      expect(h.s.turn).toBe(1);
      h.hit(i);
    }
    expect(h.s.turn).toBe(1);
    h.hit(4);
    expect(h.s.phase).toBe('reveal');
    expect(h.s.scores).toEqual([0, 100]);
  });

  it('ends the question when both teams are out, then shows what was missed', () => {
    const h = game();
    for (const w of ['wibble', 'wobble', 'flarp', 'grommet']) h.miss(w);
    expect(h.s.phase).toBe('reveal');
    expect(h.pub().board.every((b: any) => b.text && b.by === null)).toBe(true);
    h.wait(30_000);
    expect(h.s.round).toBe(1);
    expect(h.s.turn).toBe(1);
  });

  it('repeats cost nothing', () => {
    const h = game();
    h.miss('zzqx');
    const p = h.s.up!;
    h.say(p, 'ZZQX');
    expect(h.priv(p).nope.text).toContain('already missed');
    expect(h.s.up).toBe(p);
    expect(h.s.coal).toEqual([1, 0]);
  });

  it('ideas reach only the player up', () => {
    const h = game();
    const up = h.s.up!;
    const mate = h.s.teams[0].find((k) => k !== up)!;
    const rival = h.s.teams[1][0];
    expect(h.say(rival, 'sabotage', 'tip')).toBe(false);
    h.say(mate, 'try this', 'tip');
    expect(h.priv(up).tips).toEqual([{ key: mate, text: 'try this' }]);
    expect(h.priv(rival).tips).toBeNull();
    expect(JSON.stringify(h.pub())).not.toContain('try this');
  });

  it('passes over a dropped phone, and stars out swearing', () => {
    const h = game();
    const up = h.s.up!;
    h.drop(up);
    h.wait(300);
    expect(h.s.up).not.toBe(up);
    expect(h.s.teams[0]).toContain(h.s.up);
    h.say(h.s.up!, 'utter shit');
    expect(h.pub().guess.text).toBe('utter ****');
  });

  it('the last question is double and the team behind goes first', () => {
    const h = game();
    h.hit(0); // team 0 leads
    for (const w of ['wibble', 'wobble', 'flarp', 'grommet']) h.miss(w);
    expect(h.s.phase).toBe('reveal');
    h.wait(LAST_CALL_MS);
    expect(h.s.last).toBe(true);
    expect(h.s.turn).toBe(1);
    const before = h.s.scores[0];
    const pts = question(h.s).points;
    h.hit(0);
    expect(h.s.scores[1]).toBe(pts[0] * 2);
    for (const w of ['wibble', 'wobble', 'flarp', 'grommet']) h.miss(w);
    h.wait(30_000);
    expect(h.s.phase).toBe('over');
    h.wait(30_000);
    expect(S.isOver(h.s)).toBe(true);
    const r = S.results(h.s);
    expect(r[h.s.teams[1][0]]).toBe(pts[0] * 2 * SCORE_SCALE + WIN_BONUS);
    expect(r[h.s.teams[0][0]]).toBe(before * SCORE_SCALE);
  });

  // [seconds per guess, chance of being right]
  it.each([[5, 0.8], [15, 0.55], [25, 0.5], [39, 0.4], [60, 0.5]])('lasts 20 to 30 minutes at %i seconds a guess', (secs, skill) => {
    for (let seed = 1; seed <= 20; seed++) {
      const h = game(6, 'normal', seed);
      const rand = mulberry32(seed);
      let step = -1;
      let due = 0;
      while (!S.isOver(h.s)) {
        if (h.s.step !== step) [step, due] = [h.s.step, h.ctx().now + secs * 1000 * (0.7 + 0.6 * rand())];
        if (h.s.phase === 'turn' && h.ctx().now >= due) h.say(h.s.up!, rand() < skill ? h.label(h.s.shown.indexOf(false)) : `zzq${Math.floor(rand() * 1e6)}`);
        h.wait(250);
      }
      const minutes = (h.ctx().now - h.s.startedAt) / 60_000;
      expect(minutes).toBeGreaterThan(20);
      expect(minutes).toBeLessThan(30);
    }
  });

  it.each([2, 5, 8])('skip always moves on with %i players and timers off', (n) => {
    const h = game(n, 'off');
    for (let i = 0; i < 2000 && !S.isOver(h.s); i++) S.skip(h.s, h.ctx());
    expect(S.isOver(h.s)).toBe(true);
  });
});
