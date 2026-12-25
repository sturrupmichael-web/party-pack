/** Phones shared by several players: seats and teams. Whole games are in hosted.test.ts. */
import { describe, expect, it } from 'vitest';
import type { Seat } from '../src/core/game';
import { pidKey } from '../src/core/protocol';
import { mulberry32 } from '../src/core/rng';
import { AWAY_MS, MAX_PLAYERS, addName, dropName, join, kick, leave, newRoom, onPhone, seated, sweep, touch } from '../src/core/room';
import { byPhone, dealPairs, dealTeams, phonesAreTeams } from '../src/core/share';
import { GAMES, canShare, seatsFor } from '../src/games';

/** seatsOn([3, 1]) is one phone with three names and one with its owner only. */
function seatsOn(phones: number[]): Seat[] {
  return phones.flatMap((n, p) => Array.from({ length: n }, (_, i) => (i ? { key: `p${p}-${i}`, name: `P${p}${i}`, phone: `p${p}` } : { key: `p${p}`, name: `P${p}` })));
}
const sizes = (t: string[][]) => t.map((x) => x.length).sort();

describe('names on a phone', () => {
  const room = () => {
    const r = newRoom('ABCD', 'most');
    join(r, 'pidA', 'Ann', 1, pidKey);
    join(r, 'pidB', 'Bob', 1, pidKey);
    return { r, ann: pidKey('pidA'), bob: pidKey('pidB') };
  };

  it('adds seats that belong to the phone, and never makes them VIP', () => {
    const { r, ann, bob } = room();
    const res = addName(r, ann, ' Cy ', 2);
    expect(res.ok).toBe(true);
    expect(onPhone(r.pub.players, ann).map((p) => p.name)).toEqual(['Ann', 'Cy']);
    expect(new Set(seated(r).map((p) => p.look)).size).toBe(3);
    kick(r, ann);
    expect(seated(r).map((p) => p.name)).toEqual(['Bob']);
    expect(r.pub.players[0].vip).toBe(true);
    expect(addName(r, bob, 'Cy', 3).ok).toBe(true);
  });

  it('refuses taken names, full rooms, and changes during a game', () => {
    const { r, ann, bob } = room();
    expect(addName(r, ann, 'bob', 2).ok).toBe(false);
    for (let i = 0; i < 20; i++) addName(r, ann, `N${i}`, 2);
    expect(seated(r)).toHaveLength(MAX_PLAYERS);
    const n0 = seated(r).find((p) => p.name === 'N0')!.key;
    expect(dropName(r, bob, n0)).toBe(false);
    r.pub.phase = 'game';
    expect(dropName(r, ann, n0)).toBe(false);
    r.pub.phase = 'lobby';
    expect(dropName(r, ann, n0)).toBe(true);
    // A new phone can't quietly take over a name that's on somebody else's.
    expect(join(r, 'pidC', 'N1', 1e9, pidKey).ok).toBe(false);
  });

  it('goes away, comes back and leaves with its phone', () => {
    const { r, ann } = room();
    addName(r, ann, 'Cy', 2);
    sweep(r, AWAY_MS * 2);
    expect(seated(r).every((p) => !p.connected)).toBe(true);
    touch(r, 'pidA', AWAY_MS * 2);
    expect(seated(r).filter((p) => p.connected).map((p) => p.name)).toEqual(['Ann', 'Cy']);
    leave(r, 'pidA');
    expect(seated(r).map((p) => p.name)).toEqual(['Bob']);
  });

  it('leaves added names out of games that need a phone each', () => {
    const { r, ann } = room();
    addName(r, ann, 'Cy', 2);
    for (const g of GAMES) expect(seatsFor(g, seated(r)), g.logic.id).toHaveLength((canShare(g) ? 3 : 2) - (g.logic.hosted ? 1 : 0));
    expect(GAMES.filter(canShare).map((g) => g.logic.id).sort()).toEqual(GAMES.filter((g) => g.isNew).map((g) => g.logic.id).sort());
  });
});

describe('dealing teams around phones', () => {
  it('makes the phones the teams when there is one per team', () => {
    for (let i = 0; i < 20; i++) {
      const s = seatsOn([4, 2]);
      expect(dealTeams(s, 2, mulberry32(i)).map((t) => t.sort()).sort()).toEqual(byPhone(s).map((t) => t.sort()).sort());
    }
    expect(phonesAreTeams(seatsOn([3, 3]), 3)).toBe(true);
    expect(phonesAreTeams(seatsOn([6]), 3)).toBe(false);
    expect(phonesAreTeams(seatsOn([5, 1]), 3)).toBe(false);
    expect(phonesAreTeams(seatsOn([2, 2, 2]), 2)).toBe(false);
  });

  it('keeps teams even otherwise', () => {
    for (let i = 0; i < 20; i++) {
      const r = mulberry32(i);
      expect(sizes(dealTeams(seatsOn([6]), 2, r))).toEqual([3, 3]);
      expect(sizes(dealTeams(seatsOn([5, 1]), 2, r))).toEqual([3, 3]);
      expect(sizes(dealTeams(seatsOn([2, 2, 2]), 2, r))).toEqual([3, 3]);
      expect(sizes(dealTeams(seatsOn([1, 1, 1, 1, 1, 1, 1]), 3, r))).toEqual([2, 2, 3]);
      const mixed = dealTeams(seatsOn([2, 1, 1, 2]), 2, r);
      expect(sizes(mixed)).toEqual([3, 3]);
      expect(mixed.filter((t) => t.includes('p0') && t.includes('p0-1'))).toHaveLength(1);
    }
  });

  it('pairs people off within their phones', () => {
    for (let i = 0; i < 20; i++) {
      const r = mulberry32(i);
      expect(sizes(dealPairs(seatsOn([6]), r))).toEqual([2, 2, 2]);
      expect(sizes(dealPairs(seatsOn([3, 3]), r))).toEqual([3, 3]);
      expect(sizes(dealPairs(seatsOn([3, 1]), r))).toEqual([2, 2]);
      expect(sizes(dealPairs(seatsOn([1, 1, 1, 1, 1]), r))).toEqual([2, 3]);
      for (const t of dealPairs(seatsOn([2, 2, 2]), r)) expect(new Set(t.map((k) => k.split('-')[0])).size).toBe(1);
    }
  });
});

