import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { DRAW_MS, MAX_NAMES, TOPICS, posterLogic as G } from '../src/games/poster/logic';

const SIX = ['Ann', 'Bob', 'Cat', 'Dan', 'Eve', 'Fay'];
function harness(timer: GameCtx['timer'] = 'normal') {
  let now = 1_000_000;
  const ctx = (): GameCtx => ({ now, rand: mulberry32(5), timer, filter: true, active: ['p1'] });
  const s = G.setup([{ key: 'p1', name: 'Ann' }, { key: 'p2', name: 'bob' }], ctx());
  const input = (data: object, key = 'p1') => G.onInput(s, { key, role: 'player' }, { turn: s.turn, ...data }, ctx());
  const begin = (names = SIX) => {
    for (const n of names) input({ t: 'add', name: n });
    input({ t: 'begin' });
  };
  return {
    s,
    input,
    begin,
    pub: () => G.publicState(s, ctx()) as any,
    priv: (key: string) => G.privateState(s, { key, role: 'player' }, ctx()) as any,
    wait: (ms: number) => ((now += ms), G.tick(s, ctx())),
    skip: () => G.skip(s, ctx()),
    draw: (i = 0) => (input({ t: 'choose', i }), input({ t: 'go' })),
  };
}

describe('Pictionary', () => {
  it('has 100+ unique topics that fit the phone', () => {
    const all = TOPICS.flat().map((t) => t.text.toLowerCase());
    expect(all.length).toBeGreaterThanOrEqual(250);
    expect(new Set(all).size).toBe(all.length);
    for (const t of all) expect(t.length).toBeLessThanOrEqual(50);
  });

  it('takes names on one phone, without repeats, up to the limit', () => {
    const h = harness();
    expect(h.s.names).toEqual(['Ann', 'bob']);
    expect(h.input({ t: 'begin' })).toBe(false);
    expect(h.input({ t: 'add', name: 'Zed' }, 'p2')).toBe(false);
    expect(h.input({ t: 'add', name: ' ANN ' })).toBe(false);
    expect(h.input({ t: 'remove', name: 'bob' })).toBe(true);
    for (let i = 0; i < 20; i++) h.input({ t: 'add', name: `P${i}` });
    expect(h.s.names.length).toBe(MAX_NAMES);
    expect(h.input({ t: 'begin' })).toBe(true);
    expect(h.s.phase).toBe('teams');
    h.input({ t: 'start' });
    expect(h.s.phase).toBe('pick');
  });

  it('never sends the topic to the TV or another phone before the round ends', () => {
    const h = harness();
    h.begin();
    const secrets = h.s.choices.map((t) => t.text);
    const leaks = () => secrets.some((t) => JSON.stringify([h.pub(), h.priv('p2')]).includes(JSON.stringify(t)));
    expect(leaks()).toBe(false);
    h.input({ t: 'choose', i: 1 });
    expect(leaks()).toBe(false);
    h.input({ t: 'go' });
    expect(leaks()).toBe(false);
    expect(h.priv('p1').topic.text).toBe(secrets[1]);
    h.wait(DRAW_MS + 1);
    expect(h.s.phase).toBe('call');
    expect(leaks()).toBe(false);
    h.input({ t: 'won', i: null });
    expect(h.pub().last.topic.text).toBe(secrets[1]);
  });

  it('pays the first right answer and the artist, and lets a wrong tap be changed', () => {
    const h = harness();
    h.begin();
    h.draw(2);
    expect(h.input({ t: 'won', i: 0 })).toBe(false); // the artist can't win their own round
    expect(h.input({ t: 'won', i: null })).toBe(false); // not until time is up
    h.input({ t: 'won', i: 3 });
    expect(h.pub().scores).toEqual([300, 0, 0, 300, 0, 0]);
    h.input({ t: 'fix' });
    expect(h.pub().scores).toEqual([0, 0, 0, 0, 0, 0]);
    h.input({ t: 'won', i: 1 });
    expect(h.pub().scores).toEqual([300, 300, 0, 0, 0, 0]);
    const turn = h.s.turn;
    h.input({ t: 'next' });
    expect(h.input({ t: 'next', turn })).toBe(false);
    expect(h.pub().drawer).toBe(1);
    expect(G.results(h.s)).toEqual({ p1: 300, p2: 300 });
  });

  it('with no timer, waits for a tap and allows "nobody"', () => {
    const h = harness('off');
    h.begin();
    h.draw();
    h.wait(3_600_000);
    expect(h.s.phase).toBe('draw');
    expect(h.input({ t: 'won', i: null })).toBe(true);
  });

  it('skipping passes a turn without points', () => {
    const h = harness();
    h.begin();
    h.skip();
    expect(h.pub()).toMatchObject({ phase: 'pick', drawer: 1 });
    expect(h.s.rounds).toEqual([]);
  });

  it('runs 20 to 30 minutes for six, everyone drawing equally, with no repeated topic', () => {
    for (const roundSecs of [85, 95, 105, 120, 135]) {
      const h = harness();
      h.begin();
      const shown: string[] = [];
      let secs = 0;
      while (h.s.phase !== 'final') {
        shown.push(...h.s.choices.map((t) => t.text));
        h.draw();
        h.input({ t: 'won', i: (h.pub().drawer + 1) % 6 });
        h.wait(roundSecs * 1000);
        secs += roundSecs;
        h.input({ t: 'next' });
      }
      expect(secs / 60, `${roundSecs}s rounds`).toBeGreaterThanOrEqual(19);
      expect(secs / 60, `${roundSecs}s rounds`).toBeLessThanOrEqual(30);
      expect(h.s.rounds.length % 6).toBe(0);
      expect(new Set(shown).size).toBe(shown.length);
      h.input({ t: 'finish' });
      expect(G.isOver(h.s)).toBe(true);
    }
  });
});
