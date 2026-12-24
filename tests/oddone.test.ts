import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { MIX, PAIRS, POINTS, ROUNDS, oddoneLogic as O, pickPairs } from '../src/games/oddone/logic';

const keys = ['a', 'b', 'c', 'd', 'e', 'f'];
const seats = keys.map((k) => ({ key: k, name: k.toUpperCase() }));

function harness(timer: GameCtx['timer'] = 'normal', seed = 3) {
  let now = 1_000_000;
  let active = keys;
  const rand = mulberry32(seed);
  const ctx = (): GameCtx => ({ now, rand, timer, filter: true, active });
  const s = O.setup(seats, ctx());
  const h = {
    s,
    ctx,
    now: () => now,
    setActive: (a: string[]) => (active = a),
    input: (key: string, data: object) => O.onInput(s, { key, role: 'player' }, { round: s.round, ...data }, ctx()),
    wait: (ms: number) => ((now += ms), O.tick(s, ctx())),
    pub: () => O.publicState(s, ctx()) as any,
    priv: (key: string) => O.privateState(s, { key, role: 'player' }, ctx()) as any,
    answerAll: () => keys.forEach((k) => h.input(k, { t: 'answer', text: s.plan[s.round].kind === 'who' ? 'a' : '7' })),
    /** From the start of a round to the vote. */
    toVote: () => {
      h.wait(20_000);
      h.answerAll();
      h.wait(20_000);
      keys.forEach((k) => h.input(k, { t: 'ready' }));
    },
  };
  return h;
}

describe('Odd One In content', () => {
  it('has 100+ pairs, no question used twice, and every pair valid', () => {
    expect(PAIRS.length).toBeGreaterThanOrEqual(100);
    const all = PAIRS.flatMap((p) => [p.a, p.b]);
    expect(new Set(all).size).toBe(all.length);
    for (const p of PAIRS) {
      expect(Object.keys(MIX)).toContain(p.kind);
      expect(Math.max(p.a.length, p.b.length)).toBeLessThanOrEqual(100);
    }
  });

  it('does not repeat a pair until its kind has run out', () => {
    const rand = mulberry32(1);
    const seen: string[] = [];
    const games = Math.floor(Math.min(...Object.entries(MIX).map(([k, n]) => PAIRS.filter((p) => p.kind === k).length / n)));
    for (let i = 0; i < games; i++) seen.push(...pickPairs(seen, rand).map((p) => p.a));
    expect(seen).toHaveLength(games * ROUNDS);
    expect(new Set(seen).size).toBe(seen.length);
  });
});

describe('Odd One In', () => {
  it('gives exactly one player the other question, and leaks nothing before the reveal', () => {
    const h = harness();
    expect(h.priv('a').question).toBeNull();
    h.wait(20_000);
    const { main, odd } = h.s.plan[0];
    expect(keys.filter((k) => h.priv(k).question === odd)).toEqual([h.s.odds[0]]);
    expect(keys.filter((k) => h.priv(k).question === main)).toHaveLength(5);
    const hidden = () => {
      const p = h.pub();
      expect(p.odd ?? p.oddQuestion ?? p.caught ?? p.last).toBeNull();
      expect(JSON.stringify(p)).not.toContain(odd);
    };
    hidden();
    expect(h.pub().answers).toBeNull();
    h.answerAll();
    expect(h.s.phase).toBe('show');
    expect(h.pub().question).toBeNull();
    hidden();
    h.wait(20_000);
    expect(h.pub().question).toBe(main);
    hidden();
    keys.forEach((k) => h.input(k, { t: 'ready' }));
    expect(h.s.phase).toBe('vote');
    hidden();
  });

  it('scores a caught odd one, an escape, and a tie as an escape', () => {
    // right = how many of the 5 others vote for the odd one; the rest pile onto one innocent.
    for (const [right, caught] of [[5, true], [4, true], [3, false], [0, false]] as Array<[number, boolean]>) {
      const h = harness();
      h.toVote();
      const o = h.s.odds[0];
      const others = keys.filter((k) => k !== o);
      const scapegoat = others[0];
      expect(h.input(o, { t: 'vote', target: o })).toBe(false);
      h.input(o, { t: 'vote', target: scapegoat });
      // The scapegoat can't vote for themselves, so they're always among the right ones (or blame another).
      others.forEach((k, i) => h.input(k, { t: 'vote', target: i < right ? o : k === scapegoat ? others[1] : scapegoat }));
      expect(h.s.phase).toBe('verdict');
      expect(h.s.caught).toBe(caught);
      expect(h.s.points[o]).toBe((5 - right) * POINTS.fool + (caught ? 0 : POINTS.escape));
      for (const [i, k] of others.entries()) expect(h.s.points[k]).toBe(i < right ? POINTS.spot : 0);
    }
  });

  it('checks answers by kind', () => {
    const h = harness();
    h.wait(20_000);
    const q = h.s.plan[0];
    q.kind = 'number';
    q.pre = '$';
    expect(h.input('a', { t: 'answer', text: 'lots' })).toBe(false);
    expect(h.input('a', { t: 'answer', text: '1500' })).toBe(true);
    expect(h.s.answers.a).toBe('$1,500');
    expect(h.input('a', { t: 'answer', text: '2' })).toBe(false);
    q.kind = 'who';
    expect(h.input('b', { t: 'answer', text: 'nobody' })).toBe(false);
    expect(h.input('b', { t: 'answer', text: 'b' })).toBe(true);
    q.kind = 'text';
    expect(h.input('c', { t: 'answer', text: '  shit   happens ' })).toBe(true);
    expect(h.s.answers.c).toBe('**** happens');
  });

  it('never picks someone whose phone is away, and voids a round the odd one sat out', () => {
    const h = harness();
    const on = keys.filter((k) => k !== h.s.odds[0]);
    h.setActive(on);
    h.wait(20_000);
    const o = h.s.odds[0];
    expect(on).toContain(o);
    on.filter((k) => k !== o).forEach((k) => h.input(k, { t: 'answer', text: h.s.plan[0].kind === 'who' ? 'a' : '7' }));
    h.wait(80_000);
    expect(h.s.phase).toBe('reveal');
    expect(h.pub().void).toBe(true);
    expect(Object.values(h.s.points).every((n) => n === 0)).toBe(true);
  });

  it('with no timer, waits for everyone, and Skip always moves on to the end', () => {
    const h = harness('off');
    h.wait(20_000);
    expect(h.wait(10 * 60_000)).toBe(false);
    for (let i = 0; i < 100 && !O.isOver(h.s); i++) O.skip(h.s, h.ctx());
    expect(O.isOver(h.s)).toBe(true);
  });

  it('runs 20 to 30 minutes with six players', () => {
    // Seconds to answer, talk and vote: a brisk table, then one that uses the whole talk timer.
    for (const [answer, talk, vote] of [[25, 60, 12], [40, 999, 20]]) {
      const h = harness();
      const start = h.now();
      let since = start;
      let phase = '';
      while (!O.isOver(h.s)) {
        if (h.s.phase !== phase) [phase, since] = [h.s.phase, h.now()];
        const t = (h.now() - since) / 1000;
        if (phase === 'answer' && t >= answer) h.answerAll();
        else if (phase === 'talk' && t >= talk) keys.forEach((k) => h.input(k, { t: 'ready' }));
        else if (phase === 'vote' && t >= vote) keys.forEach((k, i) => h.input(k, { t: 'vote', target: keys[(i + 1) % 6] }));
        h.wait(250);
      }
      const mins = (h.now() - start) / 60_000;
      expect(mins).toBeGreaterThanOrEqual(20);
      expect(mins).toBeLessThanOrEqual(30);
      console.log(`game length ${mins.toFixed(1)} min`);
    }
  });
});
