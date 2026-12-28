/** Team games with one phone on each team, more on some, and none on others. */
import { describe, expect, it } from 'vitest';
import type { Seat } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { buzzer, dealTeams } from '../src/core/share';
import { hallsLogic } from '../src/games/halls/logic';
import { hallsViews } from '../src/games/halls/views';
import { looseLogic } from '../src/games/loose/logic';
import { looseViews } from '../src/games/loose/views';
import { majorityLogic } from '../src/games/majority/logic';
import { stockingLogic } from '../src/games/stocking/logic';
import { hostTable } from './hosted';

const seats: Seat[] = [...'abcdefgh'].map((key) => ({ key, name: key.toUpperCase() }));
const own = (keys: string) => Object.fromEntries([...keys].map((k) => [k, k]));

describe('dealing teams', () => {
  it('gives every team a phone when there are enough, and stays even', () => {
    for (let i = 0; i < 40; i++) {
      for (const [count, on] of [[4, own('abcd')], [3, own('fgh')], [2, own('ab')], [3, own('abcde')], [3, { a: 'a', b: 'a', c: 'c', d: 'd' }]] as const) {
        const list = seats.map((s) => (on[s.key as 'a'] && on[s.key as 'a'] !== s.key ? { ...s, phone: on[s.key as 'a'] } : s));
        const teams = dealTeams(list, count, mulberry32(i), on);
        expect(teams.every((t) => t.some((k) => on[k as 'a']))).toBe(true);
        const n = teams.map((t) => t.length);
        expect(Math.max(...n) - Math.min(...n)).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('one phone per team', () => {
  /** The phones: one on every team but the first, which has two. */
  function table(L: Parameters<typeof hostTable>[0]) {
    const phones: Record<string, string> = {};
    const t = hostTable(L, seats, 5, false, phones);
    t.s.teams.forEach((team: string[], i: number) => team.slice(0, i ? 1 : 2).forEach((k) => (phones[k] = k)));
    return { ...t, phones, on: (team: number) => t.s.teams[team].filter((k: string) => phones[k]) as string[] };
  }

  it('Jeopardy: each team’s phone picks whoever’s turn it is, buzzes and bets', () => {
    const t = table(hallsLogic);
    t.next('teams', 'rules');
    t.s.daily = [];
    for (let i = 0; i < 9; i++) {
      const team = i % 3;
      t.s.control = team;
      t.s.picker = t.s.teams[team][i % t.s.teams[team].length];
      const [phone] = t.on(team);
      expect(t.send(t.on((team + 1) % 3)[0], { t: 'pick', c: i % 5, r: Math.floor(i / 5) })).toBe(false);
      expect(t.send(phone, { t: 'pick', c: i % 5, r: Math.floor(i / 5) })).toBe(true);
      t.next('read');
      expect(t.send(phone, { t: 'buzz' })).toBe(true);
      expect(t.s.buzz.team).toBe(team);
      t.act('right');
      t.next('reveal');
    }
    t.s.phase = 'bet';
    for (const team of [0, 1, 2]) expect(t.send(t.on(team)[0], { t: 'bet', n: 0.5 })).toBe(true);
    expect(t.pub().ready).toEqual([true, true, true]);
  });

  it('Wheel of Fortune: each team’s phone spins, calls, buys, solves and jumps in', () => {
    const t = table(looseLogic);
    t.next('teams', 'rules');
    expect(t.send(t.on(2)[0], { t: 'buzz' })).toBe(true);
    t.act('wrong');
    t.act('giveup');
    t.next('reveal');
    for (let i = 0; i < 8; i++) {
      const [phone] = t.on(t.s.control);
      const calls = [...'TNRSLDHC'];
      expect(t.send(phone, { t: 'spin' })).toBe(true);
      if (t.s.phase === 'oops') t.next('oops');
      else expect(t.send(phone, { t: 'letter', l: calls[i] })).toBe(true);
      if (t.s.phase !== 'turn') break;
    }
    if (t.s.phase === 'turn') {
      const up = t.s.picker;
      expect(t.send(t.on(t.s.control)[0], { t: 'vowel', l: 'U' })).toBe(true);
      const now = t.s.control;
      expect(t.send(t.on((now + 1) % 4)[0], { t: 'buzz' })).toBe(true);
      t.act('wrong');
      expect(t.send(t.on(now)[0], { t: 'solve' })).toBe(true);
      expect([t.s.solver.team, t.s.solver.key]).toEqual([now, t.s.picker]);
      expect(up).toBeTruthy();
    } else expect.unreachable('the phrase ran out before anyone solved it');
  });

  it('both Feuds: each team’s phone buzzes for whoever is up', () => {
    for (const L of [stockingLogic, majorityLogic] as Array<Parameters<typeof hostTable>[0]>) {
      const t = table(L);
      t.next('teams', 'rules');
      if (t.s.phase === 'read') t.next('read');
      const racer = t.s.racers[1];
      t.phones[racer] && delete t.phones[racer];
      const mate = t.s.teams[1].find((k: string) => k !== racer);
      expect(t.priv(mate).up).toBe(true);
      expect(t.send(mate, { t: 'buzz' })).toBe(true);
      expect([t.s.up].flat()).toEqual([racer]);
    }
  });

  it('a shared phone plays for a teammate who isn’t on it', () => {
    const priv = (k: string) => ({ team: 'abc'.includes(k) ? 0 : 1 });
    const c = { priv, mine: ['a', 'b', 'd'], players: [], send: () => {} };
    expect(hallsViews.share!({ ...c, pub: { phase: 'pick', control: 0, picker: 'c' } })).toEqual({ do: 'as', key: 'a' });
    expect(looseViews.share!({ ...c, pub: { phase: 'turn', control: 1, picker: 'e', canBuzz: [0] } })).toEqual({ do: 'as', key: 'd' });
    expect(looseViews.share!({ ...c, pub: { phase: 'turn', control: 1, picker: 'd', canBuzz: [0] } })).toEqual({ do: 'each', keys: ['d'] });
  });

  it('doesn’t say who buzzed when the phone may be speaking for a teammate', () => {
    const t = hostTable(hallsLogic, seats);
    const who = (phones: Record<string, string> | undefined, key: string) => buzzer(['a', 'b'], key, { ...t.ctx(), phones });
    expect(who(own('a'), 'a')).toBeNull();
    expect(who(own('ab'), 'a')).toBe('a');
    expect(who({ a: 'a', b: 'a' }, 'b')).toBe('b');
    expect(who(undefined, 'a')).toBe('a');
  });

  it('tells the host which teams have no phone', () => {
    const t = hostTable(looseLogic, seats, 5, false, own('a'));
    const has = t.s.teams.findIndex((x: string[]) => x.includes('a'));
    expect(t.hostPriv().noPhone).toEqual([0, 1, 2, 3].filter((x) => x !== has));
  });
});
