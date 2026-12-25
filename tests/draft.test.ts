/** Captains drafting teams, and the games playing with them. */
import { describe, expect, it } from 'vitest';
import { type Draft, draftedTeams, follow, move, parseCaptains, pick, pool, restart, setCaptains, snake, undoPick, upNow } from '../src/core/draft';
import type { GameCtx } from '../src/core/game';
import { grade } from '../src/core/ledger';
import { addPeople, newNight } from '../src/core/night';
import { mulberry32 } from '../src/core/rng';
import { type Player, newRoom, seatFamily } from '../src/core/room';
import { GAMES } from '../src/games';
import { hostTable } from './hosted';

const CAPTAINS = [
  { captain: 'fam3', name: 'The Ants' },
  { captain: 'fam2', name: "Bea's Bees" },
  { captain: 'fam8', name: 'The Cats' },
];
function table(): { d: Draft; players: Player[] } {
  const n = newNight();
  addPeople(n, Array.from({ length: 15 }, (_, i) => `Guest ${i + 1}`), () => 0.5);
  const r = newRoom('ABCD', 'halls');
  seatFamily(r, n.people, 0);
  return { d: setCaptains(undefined, CAPTAINS), players: r.pub.players };
}
function finish(d: Draft, players: Player[]): void {
  while (pool(d, players).length) pick(d, pool(d, players)[0].key, d.log.length, players);
}

describe('the draft', () => {
  it('reads captains from a link, with or without a team name', () => {
    expect(parseCaptains("Ann:The Ants, Bob:Bob's: Bees,Cy")).toEqual([
      { captain: 'Ann', name: 'The Ants' },
      { captain: 'Bob', name: "Bob's: Bees" },
      { captain: 'Cy', name: '' },
    ]);
  });

  it('snakes', () => {
    expect(Array.from({ length: 12 }, (_, i) => snake(i, 3))).toEqual([0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0]);
  });

  it('gives fifteen people three teams of five, one tap each', () => {
    const { d, players } = table();
    expect(pool(d, players)).toHaveLength(12);
    expect(pick(d, 'fam3', 0, players)).toBe(false);
    expect(pick(d, 'fam1', 0, players)).toBe(true);
    // A double tap was meant for the pick that's gone.
    expect(pick(d, 'fam4', 0, players)).toBe(false);
    expect(pick(d, 'fam1', 1, players)).toBe(false);
    expect(d.done).toBe(false);
    finish(d, players);
    expect(d.done).toBe(true);
    expect(d.crews.map((c) => c.keys.length)).toEqual([5, 5, 5]);
    expect(new Set(d.crews.flatMap((c) => c.keys)).size).toBe(15);
  });

  it('takes picks back, and starts over', () => {
    const { d, players } = table();
    finish(d, players);
    const last = d.log[11];
    expect(undoPick(d)).toBe(true);
    expect(d.done).toBe(false);
    expect(upNow(d)).toBe(0);
    expect(pool(d, players).map((p) => p.key)).toEqual([last]);
    restart(d);
    expect(undoPick(d)).toBe(false);
    expect(pool(d, players)).toHaveLength(12);
  });

  it('renames teams without losing picks, and new captains start again', () => {
    const { d, players } = table();
    finish(d, players);
    const renamed = setCaptains(d, [...CAPTAINS].reverse().map((c) => ({ ...c, name: `${c.name}!` })));
    expect(renamed.done).toBe(true);
    expect(renamed.crews.map((c) => c.name)).toEqual(['The Ants!', "Bea's Bees!", 'The Cats!']);
    expect(setCaptains(d, [CAPTAINS[0], { captain: 'fam9', name: 'New' }]).log).toEqual([]);
  });
});

describe('drafted teams in a game', () => {
  const { d, players } = table();
  finish(d, players);

  it('keep whoever is there, put newcomers on the smallest, and step aside if a team is empty', () => {
    const here = players.filter((p) => p.key !== d.crews[1].keys[2]);
    const got = draftedTeams([...here, { key: 'late' }], d.crews)!;
    expect(got.teams.map((t) => t.length)).toEqual([5, 5, 5]);
    expect(got.teams[1]).toContain('late');
    expect(draftedTeams(players.filter((p) => !d.crews[0].keys.includes(p.key)), d.crews)).toBeNull();
    expect(draftedTeams(players, undefined)).toBeNull();
  });

  it('follow people moved during a game, and hold a place for whoever is out', () => {
    const x = structuredClone(d);
    const [a, b] = x.crews[0].keys.slice(1);
    follow(x, [x.crews[0].keys.filter((k) => k !== a && k !== b), [...x.crews[1].keys, a], x.crews[2].keys]);
    expect(x.crews[1].keys).toContain(a);
    expect(x.crews[0].keys).toContain(b);
    move(x, a, 0);
    expect(x.crews[1].keys).not.toContain(a);
  });

  it.each(GAMES.filter((g) => g.featured).map((g) => [g.logic.title, g]))('%s plays through with them', (_t, mod) => {
    const L = mod.logic;
    // Two phones with everyone on them would make two teams, but the draft comes first.
    const seats = players.map((p, i) => ({ key: p.key, name: p.name, ...(i > 1 ? { phone: `fam${1 + (i % 2)}` } : {}) }));
    const ctx: GameCtx = { now: 1, rand: mulberry32(4), timer: 'normal', filter: true, active: [], crews: d.crews };
    const h = hostTable({ ...L, setup: (s, c) => L.setup(s, { ...c, crews: ctx.crews }) } as typeof L, seats);
    const teams = () => L.night!.teams(h.s);
    expect(teams()).toEqual(d.crews.map(({ name, keys }) => ({ name, keys })));
    expect(L.host!.actions!(h.s, h.ctx())).toEqual([]);
    expect(h.act('shuffle')).toBe(false);
    expect(h.act('teams:2')).toBe(false);
    expect(h.act('mode')).toBe(false);
    const seen: string[] = [];
    for (let i = 0; i < 3000 && !L.isOver(h.s); i++) {
      const pad = mod.views.pad!({ pub: h.pub(), priv: h.hostPriv(), players });
      seen.push(JSON.stringify(pad));
      const live = [...(pad.groups ?? []).flatMap((g) => g.buttons), ...(pad.peeks ?? []).flatMap((k) => k.choices)].filter((b) => !b.disabled && b.id && !/^(undo|skip|back|reopen)/.test(b.id));
      h.wait(9000);
      if (live.length && h.rand() < 0.8) h.act(live[Math.floor(h.rand() * live.length)].id);
      else h.tap({ t: 'next' });
    }
    expect(L.isOver(h.s)).toBe(true);
    expect(seen.join()).toContain("Bea's Bees");
    expect(/\bthe The\b|undefined/.test(seen.join())).toBe(false);
    expect(seen.join()).not.toMatch(/for Holly|Team (Naughty|Nice|Jolly)|the Reindeer/);
    expect(Object.keys(grade(L.night!.ledger(h.s))!.points)).toHaveLength(15);
  });
});
