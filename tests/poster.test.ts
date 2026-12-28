import { describe, expect, it } from 'vitest';
import { TOPICS, drawerOf, posterLogic as G } from '../src/games/poster/logic';
import { THEMES } from '../src/core/theme';
import { hostTable } from './hosted';

const start = (n = 6, rehearse = false) => {
  const h = hostTable(G, n, 5, rehearse);
  h.next('teams', 'rules');
  return h;
};
const artist = (h: ReturnType<typeof start>): string => h.s.seats[drawerOf(h.s)].key;
const draw = (h: ReturnType<typeof start>, i = 0) => (expect(h.send(artist(h), { t: 'choose', i })).toBe(true), h.next('ready'));

describe('Pictionary', () => {
  it.each(THEMES)('%s has 100+ unique topics that fit the phone', (t) => {
    expect(TOPICS[t].every((level) => level.length >= 40)).toBe(true);
    const all = TOPICS[t].flat().map((x) => x.text.toLowerCase());
    expect(new Set(all).size).toBe(all.length);
    for (const t of all) expect(t.length).toBeLessThanOrEqual(50);
  });

  it('shows the topics to the artist and the host only, until the round ends', () => {
    const h = start();
    const topics = h.s.choices.map((t: any) => t.text);
    expect(h.priv(artist(h)).choices).toHaveLength(3);
    const leaks = () => {
      const out = JSON.stringify([h.pub(), ...'abcdef'.split('').filter((k) => k !== artist(h)).map(h.priv)]);
      return topics.some((t: string) => out.includes(JSON.stringify(t)));
    };
    expect(h.send('abcdef'.split('').find((k) => k !== artist(h))!, { t: 'choose', i: 0 })).toBe(false);
    expect(leaks()).toBe(false);
    draw(h);
    expect(h.hostPriv().topic.text).toBe(topics[0]);
    expect(h.priv(artist(h)).topic.text).toBe(topics[0]);
    expect(leaks()).toBe(false);
    h.next('draw');
    expect(h.pub().last.topic.text).toBe(topics[0]);
  });

  it('pays the first right answer and the artist, and lets a wrong tap be taken back', () => {
    const h = start();
    draw(h, 2);
    expect(h.act(`won:${drawerOf(h.s)}`)).toBe(false);
    expect(h.act('won:1')).toBe(true);
    expect(h.pub().scores).toEqual([300, 300, 0, 0, 0, 0]);
    expect(h.act('undo')).toBe(true);
    expect(h.s.phase).toBe('draw');
    h.act('won:2');
    expect(h.pub().scores).toEqual([300, 0, 300, 0, 0, 0]);
    expect(G.results(h.s)).toMatchObject({ a: 300, c: 300 });
  });

  it('works from the host’s phone alone', () => {
    const h = start();
    expect(h.act('pick:1')).toBe(true);
    expect(h.act('back')).toBe(true);
    expect(h.act('pick:0')).toBe(true);
    expect(h.s.phase).toBe('ready');
    const h2 = start();
    expect(h2.act('skip')).toBe(true);
    expect(h2.s).toMatchObject({ phase: 'pick', turn: 1, rounds: [] });
  });

  it("in teams, only the artist's team can guess until the host opens it to steals", () => {
    const h = start(15);
    expect(h.s.teams).toHaveLength(3);
    draw(h);
    expect(h.act('won:1')).toBe(false);
    h.next('draw');
    expect(h.s).toMatchObject({ phase: 'draw', open: true });
    expect(h.act('won:1')).toBe(true);
    expect(h.pub().scores).toEqual([0, 100, 0]);
    const res = G.results(h.s);
    for (const [t, team] of h.s.teams.entries()) for (const i of team) expect(res[h.s.seats[i].key]).toBe(t === 1 ? 100 : 0);
  });

  it('is teams or everyone for themselves, by size or by choice', () => {
    const h = hostTable(G, 6);
    expect(h.s.teams).toBeNull();
    h.act('mode');
    expect(h.s.teams).toHaveLength(2);
    h.act('mode');
    expect(h.s.teams).toBeNull();
    expect(hostTable(G, 6, 5, true).s.teams).toHaveLength(2);
    const big = hostTable(G, 15);
    expect(big.act('mode')).toBe(false);
  });

  it('everyone draws equally often, with no repeated topic', () => {
    const h = start();
    for (let i = 0; h.s.phase !== 'over' && i < 400; i++) {
      if (h.s.phase === 'pick') draw(h);
      h.wait(35_000);
      h.tap({ t: 'next' });
    }
    const by = h.s.seats.map((_: unknown, i: number) => h.s.rounds.filter((r: any) => r.drawer === i).length);
    expect(new Set(by).size).toBe(1);
    expect(new Set(h.s.rounds.map((r: any) => r.topic.text)).size).toBe(h.s.rounds.length);
  });
});
