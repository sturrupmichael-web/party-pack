import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { DUO, DUO_POINTS, OPEN, OPEN_POINTS, WIN_BONUS, brainLogic as B, freshFirst, pairOf, sameAnswer } from '../src/games/brain/logic';

function harness(n = 6, timer: GameCtx['timer'] = 'normal') {
  const seats = 'abcdefgh'.slice(0, n).split('').map((key) => ({ key, name: key }));
  let now = 1_000_000;
  let active = seats.map((p) => p.key);
  const rand = mulberry32(5);
  const ctx = (): GameCtx => ({ now, rand, timer, filter: true, active });
  const s = B.setup(seats, ctx());
  const input = (key: string, data: object) => B.onInput(s, { key, role: 'player' }, { round: s.round, ...data }, ctx());
  const h = {
    s,
    input,
    now: () => now,
    pub: () => B.publicState(s, ctx()) as any,
    priv: (key: string) => B.privateState(s, { key, role: 'player' }, ctx()) as any,
    skip: () => B.skip(s, ctx()),
    wait: (ms: number) => ((now += ms), B.tick(s, ctx())),
    drop: (k: string) => (active = active.filter((x) => x !== k)),
    /** Each team's two answers. On a duo round 'same' picks one person and anything else splits. */
    answer: (...pairs: Array<[string, string]>) =>
      pairs.forEach((p, t) => pairOf(s, t).forEach((k, i) => input(k, s.prompts[s.round].duo ? { t: 'answer', pick: pairOf(s, t)[p[0] === p[1] ? 0 : i] } : { t: 'answer', text: p[i] }))),
    others: (t: number) => s.teams.filter((_, i) => i !== t).flat(),
  };
  return h;
}
const MISS: [string, string] = ['soda', 'pop'];

describe('Same Brain', () => {
  it('has 100+ unique prompts that fit the TV', () => {
    expect(OPEN.length).toBeGreaterThanOrEqual(100);
    expect(new Set([...OPEN, ...DUO]).size).toBe(OPEN.length + DUO.length);
    for (const p of [...OPEN, ...DUO]) expect(p.length).toBeLessThanOrEqual(75);
    const texts = harness().s.prompts.map((p) => p.text);
    expect(texts.every(Boolean)).toBe(true);
    expect(new Set(texts).size).toBe(texts.length);
  });

  it('asks everything once before repeating, then the longest-unseen first', () => {
    const seen = [OPEN[5], OPEN[2], OPEN[9]];
    const order = freshFirst(OPEN, seen, mulberry32(1));
    expect(order.slice(-3)).toEqual(seen);
    expect(new Set(order).size).toBe(OPEN.length);
  });

  it('matches the same answer written differently, and leaves judgement calls to the table', () => {
    for (const [a, b] of [['Pineapple', 'pineapple!'], ['the dog', 'Dogs'], ['Mac & cheese', 'cheese and mac'], ['ice cream', 'icecream'], ['pinapple', 'pineapple'], ['Your phone', 'phone'], ['🍕', '🍕'], ['the', 'The']])
      expect(sameAnswer(a, b), `${a} / ${b}`).toBe(true);
    for (const [a, b] of [['soda', 'pop'], ['cat', 'bat'], ['house', 'horse'], ['custard', 'mustard'], ['tree', 'christmas tree'], ['1000000', '1000001'], ['🍕', '🍔'], ['', ''], ['!!', '??']])
      expect(sameAnswer(a, b), `${a} / ${b}`).toBe(false);
  });

  it('deals pairs, and the VIP can swap partners', () => {
    const h = harness();
    expect(h.s.teams.map((t) => t.length)).toEqual([2, 2, 2]);
    const [[a, b], [c, d]] = h.s.teams;
    expect(h.input(a, { t: 'swap', a, b })).toBe(false);
    h.input(a, { t: 'swap', a: b, b: c });
    expect(h.s.teams.slice(0, 2)).toEqual([[a, c], [b, d]]);
    h.input(a, { t: 'shuffle' });
    expect(h.s.teams.flat().sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });

  it('keeps answers secret until each team is turned over', () => {
    const h = harness();
    h.skip();
    const [a, b] = h.s.teams[0];
    h.input(a, { t: 'answer', text: 'Pizza' });
    expect(h.input(a, { t: 'answer', text: 'Tacos' })).toBe(false);
    expect(JSON.stringify(h.pub())).not.toContain('Pizza');
    expect(JSON.stringify(h.priv(b))).not.toContain('Pizza');
    h.answer(['Pizza', 'pizza'], MISS, ['tea', 'tea']);
    expect(h.s.phase).toBe('reveal');
    h.wait(2000);
    expect(h.pub().teams.map((t: any) => t.match)).toEqual([true, null, null]);
    expect(h.pub().teams.map((t: any) => t.score)).toEqual([OPEN_POINTS, 0, 0]);
    for (let i = 0; i < 3; i++) h.wait(5000);
    expect(h.s.phase).toBe('argue');
    expect(h.s.score).toEqual([OPEN_POINTS, 0, OPEN_POINTS]);
  });

  it('puts a near miss to the other teams, and a tie loses', () => {
    for (const [yes, ok] of [[3, true], [2, false]] as const) {
      const h = harness();
      h.skip();
      h.answer(['x', 'x'], MISS, ['one', 'two']);
      h.skip();
      const [a, b] = h.s.teams[1];
      expect(h.input(h.s.teams[0][0], { t: 'plead' })).toBe(false); // already matched
      expect(h.input(a, { t: 'plead' })).toBe(true);
      expect(h.input(b, { t: 'plead' })).toBe(false);
      expect(h.input(b, { t: 'vote', team: 1, yes: true })).toBe(false);
      h.others(1).forEach((k, i) => {
        expect(h.pub().teams[1].case.votes).toBeNull();
        h.input(k, { t: 'vote', team: 1, yes: i < yes });
      });
      expect(h.s.cases[1]!.ok).toBe(ok);
      expect(h.s.score[1]).toBe(ok ? OPEN_POINTS : 0);
      expect(h.input(h.s.teams[0][0], { t: 'vote', team: 1, yes: true })).toBe(false);
    }
  });

  it('moves on when everyone is done, but not during a vote', () => {
    const h = harness();
    h.skip();
    h.answer(MISS, MISS, MISS);
    h.skip();
    h.input(h.s.teams[0][0], { t: 'plead' });
    for (const k of h.s.teams.flat()) h.input(k, { t: 'ready' });
    expect(h.s.round).toBe(0);
    for (const k of h.others(0)) h.input(k, { t: 'vote', team: 0, yes: true });
    expect(h.s).toMatchObject({ round: 1, phase: 'answer', score: [OPEN_POINTS, 0, 0] });
  });

  it('"which of you two" rounds match on the person, with nothing to plead', () => {
    const h = harness();
    while (!h.s.prompts[h.s.round].duo || h.s.phase !== 'answer') h.skip();
    const [a] = h.s.teams[0];
    expect(h.input(a, { t: 'answer', pick: h.s.teams[1][0] })).toBe(false);
    h.answer(['same', 'same'], ['not', 'same'], ['same', 'same']);
    h.skip();
    expect(h.s.score).toEqual([DUO_POINTS, 0, DUO_POINTS]);
    expect(h.pub().teams[1].canPlead).toBe(false);
  });

  it('with an odd number, a team of three shares out sitting out, on both kinds of round', () => {
    const h = harness(7);
    expect(h.s.teams.map((t) => t.length)).toEqual([2, 2, 3]);
    for (const duo of [true, false]) {
      const out: Record<string, number> = {};
      h.s.prompts.slice(0, 9).forEach((p, round) => {
        if (p.duo !== duo) return;
        const pair = pairOf({ ...h.s, round }, 2);
        expect(pair).toHaveLength(2);
        const k = h.s.teams[2].find((x) => !pair.includes(x))!;
        out[k] = (out[k] ?? 0) + 1;
      });
      expect(Object.values(out)).toEqual(duo ? [1, 1, 1] : [2, 2, 2]);
    }
    h.skip();
    const sitting = h.s.teams[2].find((k) => !pairOf(h.s, 2).includes(k))!;
    expect(h.priv(sitting).out).toBe(true);
    expect(h.input(sitting, { t: 'answer', text: 'hi' })).toBe(false);
  });

  it('does not wait for someone who dropped out', () => {
    const h = harness(6, 'off');
    h.skip();
    const gone = h.s.teams[0][1];
    for (const k of h.s.teams.flat()) if (k !== gone) h.input(k, { t: 'answer', text: 'yes' });
    expect(h.wait(1e6)).toBe(false);
    h.drop(gone);
    expect(h.wait(250)).toBe(true);
    h.skip();
    expect(h.s.match).toEqual([false, true, true]);
    expect(h.pub().teams[0].canPlead).toBe(false);
    for (const k of h.s.teams.flat()) if (k !== gone) h.input(k, { t: 'ready' });
    expect(h.s.round).toBe(1);
  });

  /** A whole game where answering and arguing take this many seconds. */
  function play(timer: GameCtx['timer'], answer: number, argue: number) {
    const h = harness(6, timer);
    const t0 = h.now();
    let phase = '';
    let at = t0;
    while (!B.isOver(h.s)) {
      if (h.s.phase + h.s.round !== phase) [phase, at] = [h.s.phase + h.s.round, h.now()];
      const waited = (h.now() - at) / 1000;
      if (h.s.phase === 'answer' && waited >= answer) h.answer(['same', 'same'], MISS, MISS);
      if (h.s.phase === 'argue' && waited >= argue) {
        h.input(h.s.teams[1][0], { t: 'plead' });
        for (const k of h.others(1)) h.input(k, { t: 'vote', team: 1, yes: false });
        for (const k of h.s.teams.flat()) h.input(k, { t: 'ready' });
      }
      h.wait(250);
    }
    return { h, mins: (h.now() - t0) / 60_000, rounds: h.s.round + 1 };
  }

  it('takes 20 to 30 minutes whether the table is quick or slow, ending on double points', () => {
    for (const timer of ['normal', 'relaxed'] as const) {
      for (const [answer, argue] of [[8, 10], [25, 45], [999, 999]]) {
        const { h, mins, rounds } = play(timer, answer, argue);
        expect(mins).toBeGreaterThanOrEqual(20);
        expect(mins).toBeLessThanOrEqual(30);
        expect(rounds).toBeLessThan(h.s.prompts.length);
        expect(h.s.last).toBe(true);
        if (answer > 900) continue;
        const duos = h.s.prompts.slice(0, rounds).filter((p) => p.duo).length;
        const final = h.s.prompts[rounds - 1].duo ? DUO_POINTS : OPEN_POINTS;
        expect(h.s.score).toEqual([duos * DUO_POINTS + (rounds - duos) * OPEN_POINTS + final, 0, 0]);
        const [a, b] = h.s.teams[0];
        expect(B.results(h.s)).toMatchObject({ [a]: h.s.score[0] + WIN_BONUS, [b]: h.s.score[0] + WIN_BONUS, [h.s.teams[1][0]]: 0 });
      }
    }
  });
});
