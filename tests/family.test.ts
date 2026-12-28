/** The family list: names with seats, people coming and going mid-game, and one evening's points across games. */
import { describe, expect, it } from 'vitest';
import type { Seat } from '../src/core/game';
import { grade, movePlayer, newLedger } from '../src/core/ledger';
import { introDue, rulesDue, addPeople, clearPoints, lapsed, newNight, parseNames, pickingOrder, startOver, tally } from '../src/core/night';
import { pidKey } from '../src/core/protocol';
import { AWAY_MS, addName, dropName, join, joinHost, kick, leave, newRoom, playerByKey, seatFamily, seated, standings, sweep, unlistHost } from '../src/core/room';
import { GAMES, gameById, seatsFor } from '../src/games';
import { hostTable } from './hosted';

const NAMES = Array.from({ length: 15 }, (_, i) => `Guest ${i + 1}`);
const COUNTED = GAMES.filter((g) => g.featured);
const familyRoom = () => {
  const n = newNight();
  addPeople(n, NAMES, () => 0.5);
  const r = newRoom('ABCD', 'halls');
  seatFamily(r, n.people, 0);
  return { n, r };
};
const seats = (n: number): Seat[] => NAMES.slice(0, n).map((name, i) => ({ key: `fam${i + 1}`, name }));

describe("the host's introduction", () => {
  it('comes once an evening, and again after a rehearsal is cleared', () => {
    const n = newNight();
    const hour = 3600 * 1000;
    const now = 1e12;
    expect(introDue(n, now)).toBe(true);
    n.introduced = now;
    expect(introDue(n, now + 5 * hour)).toBe(false);
    expect(introDue(n, now + 24 * hour)).toBe(true);
    // The draft can come between the two, so each keeps its own time.
    expect(rulesDue(n, now)).toBe(true);
    n.explained = now;
    expect(rulesDue(n, now + 5 * hour)).toBe(false);
    clearPoints(n, () => 0.5);
    expect(introDue(n, now)).toBe(true);
    expect(rulesDue(n, now)).toBe(true);
  });
});

describe('a new night', () => {
  const now = 1e12;
  const hour = 3600 * 1000;

  it('starts without the old list, points and teams, but remembers the names', () => {
    const { n } = familyRoom();
    Object.assign(n, { theme: 'newyear', at: now, fixes: { fam1: 50 }, introduced: now, winnerLast: true, draft: { crews: [], log: [], done: false }, kept: { normal: { games: [], fixes: { fam2: 9 } } } });
    expect(lapsed(n, now + 5 * hour)).toBe(false);
    expect(lapsed(n, now + 20 * hour)).toBe(true);
    startOver(n);
    expect(n).toMatchObject({ theme: 'newyear', people: [], games: [], fixes: {}, last: NAMES });
    for (const k of ['draft', 'kept', 'introduced', 'winnerLast']) expect(n).not.toHaveProperty(k);
    expect(lapsed(n, now + 20 * hour)).toBe(false);
  });

  it('drops a list saved before nights had a time, unless its evening is still going', () => {
    const { n } = familyRoom();
    expect(lapsed(n, now)).toBe(true);
    n.introduced = now;
    expect(lapsed(n, now + hour)).toBe(false);
  });

  it('makes phones that had a name pick again, and leaves the host hosting', () => {
    const { r } = familyRoom();
    join(r, 'a', NAMES[0], 5, pidKey);
    join(r, 'b', NAMES[1], 5, pidKey);
    joinHost(r, 'mom', 'Boss', 5, pidKey);
    seatFamily(r, [], 6);
    expect(r.dropped).toEqual(['a', 'b']);
    expect(r.pub.players.map((p) => p.name)).toEqual(['Boss']);
    expect(r.pub).toMatchObject({ family: false });

    // The same when the host was playing before they were handed the job.
    const two = familyRoom().r;
    join(two, 'a', NAMES[0], 5, pidKey);
    playerByKey(two, 'fam1')!.vip = true;
    unlistHost(two, pidKey);
    seatFamily(two, [], 6);
    expect(two.pub.players).toMatchObject([{ key: pidKey('a'), name: NAMES[0], vip: true }]);
    expect(two.pids).toEqual({ a: pidKey('a') });
    expect(two.dropped).toEqual([]);
  });
});

describe('the list', () => {
  it('takes names however they are pasted, once each', () => {
    expect(parseNames('Ann, bob\n Cy ;ann\n\n')).toEqual(['Ann', 'bob', 'Cy']);
  });

  it('seats everyone before any phone joins, and nobody hosts by accident', () => {
    const { r } = familyRoom();
    expect(seated(r)).toHaveLength(15);
    sweep(r, 1e9);
    expect(seated(r).every((p) => p.connected)).toBe(true);
    expect(join(r, 'a', 'guest 3', 5, pidKey)).toMatchObject({ ok: true, key: 'fam3' });
    expect(r.pub.players.some((p) => p.vip)).toBe(false);
    expect(joinHost(r, 'mom', 'Boss', 6, pidKey).ok).toBe(true);
    expect(r.pub.players.find((p) => p.vip)?.name).toBe('Boss');
    expect(seatsFor(gameById('halls')!, seated(r))).toHaveLength(15);
    expect(standings(r.pub.players)).toHaveLength(15);
    expect(joinHost(r, 'b', 'Other', 7, pidKey).ok).toBe(false);
    // The host's phone died: a new one carries on.
    expect(joinHost(r, 'b', 'Boss', 7 + AWAY_MS, pidKey).ok).toBe(true);
    expect(r.pub.players.filter((p) => p.vip)).toHaveLength(1);
  });

  it('gives a name to one phone at a time, and back when that phone lets go', () => {
    const { r } = familyRoom();
    join(r, 'a', NAMES[0], 5, pidKey);
    expect(join(r, 'b', NAMES[0], 6, pidKey).ok).toBe(false);
    // Tapped the wrong one: picking another lets go of the first.
    expect(join(r, 'a', NAMES[1], 7, pidKey)).toMatchObject({ ok: true, key: 'fam2' });
    expect(join(r, 'b', NAMES[0], 8, pidKey)).toMatchObject({ ok: true, key: 'fam1' });
    playerByKey(r, 'fam1')!.score = 40;
    leave(r, 'b');
    expect(playerByKey(r, 'fam1')).toMatchObject({ score: 40, role: 'player' });
    expect(playerByKey(r, 'fam1')!.held).toBeUndefined();
  });

  it('shares a phone between names, who keep their seats when it goes', () => {
    const { r } = familyRoom();
    join(r, 'a', NAMES[0], 5, pidKey);
    join(r, 'b', NAMES[3], 5, pidKey);
    expect(addName(r, 'fam1', NAMES[1], 6)).toEqual({ ok: true, key: 'fam2' });
    expect(addName(r, 'fam1', NAMES[2], 6).ok).toBe(true);
    expect(addName(r, 'fam1', NAMES[3], 6).ok).toBe(false);
    expect(join(r, 'c', NAMES[1], 6, pidKey).ok).toBe(false);
    expect(dropName(r, 'fam1', 'fam2')).toBe(true);
    kick(r, 'fam1');
    expect(seated(r)).toHaveLength(15);
    expect(r.pub.players.some((p) => p.phone)).toBe(false);
  });
});

describe('moving people in a rotation', () => {
  it('keeps the order for everyone else, and puts a newcomer last', () => {
    const teams = [['a', 'b', 'c', 'd'], ['x']];
    const next = [2, 0];
    movePlayer(teams, next, 'a', null);
    expect(teams[0][next[0]]).toBe('c');
    movePlayer(teams, next, 'a', 0);
    const order = teams[0].map((_, i) => teams[0][(next[0] + i) % 4]);
    expect(order).toEqual(['c', 'd', 'b', 'a']);
    expect(movePlayer(teams, next, 'x', 0)).toBeTruthy();
    expect(teams[1]).toEqual(['x']);
  });
});

describe.each(COUNTED.map((g) => [g.logic.title, g.logic.id]))('%s with people coming and going', (_t, id) => {
  const mod = gameById(id)!;
  const L = mod.logic;

  it('never waits for somebody who left, and everyone gets a fair score', () => {
    for (const seed of [1, 2, 3]) {
      const h = hostTable(L, seats(15), seed);
      const people = seats(17).map((p, i) => ({ ...p, key: `fam${i + 1}`, name: `N${i}` }));
      const teams = () => L.night!.teams(h.s);
      let changes = 0;
      for (let i = 0; i < 4000 && !L.isOver(h.s); i++) {
        if (h.rand() < 0.35 && h.s.phase !== 'over') {
          const p = people[Math.floor(h.rand() * people.length)];
          const on = teams().findIndex((t) => t.keys.includes(p.key));
          const to = h.rand() < 0.4 ? null : Math.floor(h.rand() * teams().length);
          const wrong = L.night!.place(h.s, p, to, h.ctx());
          if (!wrong && on !== (to ?? -1)) changes++;
          const all = teams().flatMap((t) => t.keys);
          expect(new Set(all).size).toBe(all.length);
          expect(all.includes(p.key)).toBe(wrong ? on >= 0 : to !== null);
        }
        const pub = h.pub();
        const inIt = teams().flatMap((t) => t.keys);
        const up = id === 'halls' ? (pub.picker ?? pub.buzz?.key) : id === 'loose' ? (pub.solver?.key ?? pub.picker) : id === 'stocking' ? pub.up : ['pick', 'ready', 'draw'].includes(pub.phase) ? pub.seats[pub.drawer] : null;
        if (up) expect(inIt, `${pub.phase}`).toContain(up);
        const pad = mod.views.pad!({ pub, priv: h.hostPriv(), players: people.map((p) => ({ ...p, look: 0, role: 'player', vip: false, connected: true, score: 0, joinedAt: 0 })) });
        const live = [...(pad.groups ?? []).flatMap((g) => g.buttons), ...(pad.peeks ?? []).flatMap((k) => k.choices)].filter((b) => !b.disabled && b.id && !/^(undo|skip|back|shuffle|mode|teams|reopen)/.test(b.id));
        h.wait(6000 + h.rand() * 9000);
        if (live.length && h.rand() < 0.8) h.act(live[Math.floor(h.rand() * live.length)].id);
        else h.tap({ t: 'next' });
      }
      expect(L.isOver(h.s)).toBe(true);
      expect(changes).toBeGreaterThan(20);
      const g = grade(L.night!.ledger(h.s))!;
      for (const v of Object.values(g.points)) expect(v >= 0 && v <= 1000).toBe(true);
      expect(Math.max(...Object.values(g.points))).toBeGreaterThan(300);
    }
  });

  it('remembers which team somebody was on', () => {
    const h = hostTable(L, seats(15));
    h.next('teams', 'rules');
    const key = L.night!.teams(h.s)[1].keys[0];
    expect(L.night!.place(h.s, { key, name: 'x' }, null, h.ctx())).toBeNull();
    expect(L.night!.ledger(h.s).was[key]).toBe(1);
    expect(L.night!.place(h.s, { key, name: 'x' }, 1, h.ctx())).toBeNull();
    expect(L.night!.teams(h.s)[1].keys).toContain(key);
  });
});

describe('who gets the points', () => {
  it('Jeopardy: whoever answered, and an undo takes them back', () => {
    const L = gameById('halls')!.logic;
    const h = hostTable(L, seats(15));
    h.next('teams', 'rules', 'pick', 'read');
    h.act('buzz:0');
    const [a, b] = h.s.teams[0];
    expect(h.act(`who:${h.s.teams[1][0]}`)).toBe(false);
    h.act(`who:${a}`);
    h.act('right');
    expect(h.s.ledger.own).toEqual({ [a]: 100 });
    expect(h.s.ledger.team[b]).toBe(100);
    h.act('undo');
    expect(h.s.ledger.own).toEqual({});
  });

  it('Pictionary: the guesser and the artist, and a wrong name can be swapped', () => {
    const L = gameById('poster')!.logic;
    const h = hostTable(L, seats(15));
    h.next('teams', 'rules');
    h.act('pick:0');
    h.next('ready');
    const [x, y] = h.s.teams[0].filter((i: number) => i !== h.s.drawer);
    const key = (i: number) => h.s.seats[i].key;
    expect(h.act(`won:0:${x}`)).toBe(true);
    expect(h.act(`who:${y}`)).toBe(true);
    expect(h.s.ledger.own).toEqual({ [key(h.s.drawer)]: 100, [key(x)]: 0, [key(y)]: 100 });
  });
});

describe('scoring the evening', () => {
  const ledger = (o: object) => ({ ...newLedger(), ...o });

  it('is out of 1,000 however big the game’s own numbers are', () => {
    const small = grade(ledger({ rounds: 2, here: { a: 2, b: 2 }, own: { a: 10, b: 5 }, team: { a: 40, b: 20 } }))!;
    const big = grade(ledger({ rounds: 2, here: { a: 2, b: 2 }, own: { a: 1000, b: 500 }, team: { a: 4000, b: 2000 } }))!;
    expect(small).toEqual(big);
    expect(small.points).toEqual({ a: 1000, b: 500 });
  });

  it('counts rounds away as typical, so leaving early is no gift and no disaster', () => {
    const g = grade(ledger({ rounds: 4, here: { a: 4, b: 4, c: 4, d: 1 }, own: {}, team: { a: 400, b: 200, c: 200, d: 50 } }))!;
    expect(g.typical).toBe(250);
    expect(g.points.d).toBe(Math.round(62.5 + 0.75 * 250));
    expect(grade(newLedger())).toBeNull();
  });

  it('adds up the games, settles ties for good, and starts fresh', () => {
    const n = newNight();
    let luck = 0;
    addPeople(n, ['Ann', 'Bob', 'Cy'], () => (luck += 0.1));
    n.games.push({ id: 'halls', title: 'J', points: { fam1: 600, fam2: 600 }, typical: 600 });
    n.fixes.fam3 = 50;
    expect(tally(n).map((t) => t.total)).toEqual([600, 600, 650]);
    expect(pickingOrder(n).map((t) => t.person.name)).toEqual(['Cy', 'Bob', 'Ann']);
    n.winnerLast = true;
    expect(pickingOrder(n).map((t) => t.person.name)).toEqual(['Ann', 'Bob', 'Cy']);
    clearPoints(n, () => 0);
    expect(tally(n).map((t) => t.total)).toEqual([0, 0, 0]);
    expect(n.people).toHaveLength(3);
  });
});
