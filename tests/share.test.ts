/** Phones shared by several players: seats, teams, and whole games played from them. */
import { describe, expect, it } from 'vitest';
import type { GameCtx, GameModule, Seat, ShareStep } from '../src/core/game';
import { pidKey } from '../src/core/protocol';
import { mulberry32 } from '../src/core/rng';
import { AWAY_MS, MAX_PLAYERS, addName, dropName, join, kick, leave, newRoom, onPhone, seated, sweep, touch } from '../src/core/room';
import { byPhone, dealPairs, dealTeams, phonesAreTeams } from '../src/core/share';
import majority from '../src/games/majority/content.json';
import stocking from '../src/games/stocking/content.json';
import { GAMES, canShare, gameById, seatsFor } from '../src/games';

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
    for (const g of GAMES) expect(seatsFor(g, seated(r)), g.logic.id).toHaveLength(canShare(g) ? 3 : 2);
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

/**
 * Plays a whole game using only what each phone is told to show, one person at a
 * time per phone, at a plausible pace. Reports how long it took.
 */
function play(mod: GameModule, phones: number[], seed: number, rehearse = false): { minutes: number; steps: Set<string>; timeouts: number } {
  const L = mod.logic;
  const seats = seatsOn(phones);
  const rand = mulberry32(seed);
  const t0 = 1_800_000_000_000;
  let now = t0;
  const ctx = (): GameCtx => ({ now, rand, timer: 'normal', filter: true, active: seats.map((s) => s.key), rehearse });
  const s = L.setup(seats, ctx());
  const steps = new Set<string>();
  let timeouts = 0;
  const groups = byPhone(seats);
  /** What each phone is busy with, and when it will be done. */
  const busy: Record<number, { sig: string; at: number }> = {};
  let n = 0;

  const send = (keys: string[], data: unknown) => {
    let ok = false;
    for (const key of keys) if (L.onInput(s, { key, role: 'player' }, data, ctx())) ok = true;
    return ok;
  };
  const any = <T,>(xs: T[]): T => xs[Math.floor(rand() * xs.length)];

  /** What this player would tap or type. Null means there's nothing on their screen to do. */
  function move(key: string, pub: any, priv: any): unknown {
    const word = () => `guess${n++ % 7}${rand() < 0.5 ? 'x' : ''}`;
    if (L.id === 'most') {
      if (pub.phase === 'defend') return { t: 'rest', round: pub.round };
      if (pub.phase === 'verdict') return { t: 'jury', round: pub.round, pick: pub.picked.length > 1 ? any(pub.picked) : any(['yes', 'no']) };
      return { t: 'vote', round: pub.round, pick: any(pub.seats) };
    }
    if (L.id === 'oddone') {
      if (pub.phase === 'vote') return { t: 'vote', round: pub.round, target: any(pub.panel.filter((k: string) => k !== key)) };
      return { t: 'answer', round: pub.round, text: pub.kind === 'who' ? any(pub.seats) : pub.kind === 'number' ? '12' : word() };
    }
    if (L.id === 'brain') {
      if (pub.phase === 'argue') return { t: 'vote', round: pub.round, yes: rand() < 0.5, team: pub.teams.findIndex((t: any, i: number) => t.case?.ok === null && i !== priv.team && priv.votes[i] === null) };
      return { t: 'answer', round: pub.round, text: word(), pick: any(pub.teams[priv.team].pair) };
    }
    if (L.id === 'halls') {
      if (pub.phase === 'pick') {
        const c = pub.used.findIndex((col: boolean[]) => col.includes(false));
        return { t: 'pick', step: pub.step, c, r: pub.used[c].indexOf(false) };
      }
      if (pub.phase === 'bet') return { t: 'bet', step: pub.step, n: 0.5 };
      return { t: 'answer', step: pub.step, text: word() };
    }
    // Family Feud and Christmas Family Feud. Now and then somebody knows one.
    const q = (gameAnswers[L.id] ?? {})[pub.question] ?? [];
    const left = q.filter((_: string, i: number) => !pub.board[i]);
    return { t: 'answer', step: pub.step, text: rand() < 0.55 && left.length ? left[0] : `zz${n++}q` };
  }

  /** Seconds a person needs once the phone is in front of them. */
  const typing = (pub: any) => (['oddone', 'brain'].includes(L.id) ? pub.phase === 'answer' && pub.kind !== 'who' && !pub.duo : !['most'].includes(L.id) && pub.phase !== 'bet' && pub.phase !== 'pick');

  while (!L.isOver(s) && now - t0 < 90 * 60_000) {
    now += 500;
    const phase = (s as any).phase;
    const timer = (s as any).timer;
    if (timer && now >= timer.endsAt && ['vote', 'answer', 'bet', 'final', 'turn', 'race'].includes(phase)) timeouts++;
    L.tick(s, ctx());
    for (let g = 0; g < groups.length && !L.isOver(s); g++) {
      const pub = L.publicState(s, ctx()) as any;
      const priv = (k: string) => L.privateState(s, { key: k, role: 'player' }, ctx()) as any;
      const step: ShareStep = mod.views.share!({ pub, priv, mine: groups[g], players: [], send: () => {} });
      steps.add(step.do);
      let act: (() => boolean) | null = null;
      let secs = 0;
      if (step.do === 'pass' || step.do === 'each' || step.do === 'first') {
        expect(step.keys.length).toBeGreaterThan(0);
        for (const k of step.keys) expect(groups[g]).toContain(k);
        const key = step.do === 'first' ? any(step.keys) : step.keys[0];
        const data = move(key, pub, priv(key));
        // Reading and thinking, typing or tapping, and handing over the phone.
        secs = (typing(pub) ? 9 + rand() * 8 : 3 + rand() * 4) + (step.do === 'pass' ? 5 : 0) + (L.id === 'most' && pub.phase === 'defend' ? 35 : 0);
        act = () => {
          const ok = send([key], data);
          expect(ok, `${L.id} ${pub.phase} ${JSON.stringify(data)}`).toBe(true);
          return ok;
        };
      } else if (step.do === 'own') {
        if (L.id === 'oddone') (secs = 80), (act = () => send(groups[g], { t: 'ready', round: pub.round }));
        if (L.id === 'brain') {
          const plea = groups[g].find((k) => pub.teams[priv(k).team].canPlead);
          const open = pub.teams.some((t: any) => t.case?.ok === null);
          if (plea && !open && seed % 2) (secs = 12), (act = () => send([plea], { t: 'plead', round: pub.round }));
          else (secs = 40), (act = () => send(groups[g], { t: 'ready', round: pub.round }));
        }
        if (L.id === 'halls' && pub.phase === 'buzz') {
          const free = groups[g].filter((k) => !pub.tries.some((x: any) => x.team === priv(k).team));
          (secs = 3 + rand() * 9), (act = () => send([any(free)], { t: 'buzz', step: pub.step }));
        }
        if (L.id === 'halls' && pub.phase === 'teams') (secs = 10), (act = () => send([groups[g][0]], { t: 'go', step: pub.step }));
      }
      const sig = act ? `${pub.step ?? `${pub.round}:${pub.phase}`}:${step.do}:${(step as any).keys}` : '';
      if (!act) delete busy[g];
      else if (busy[g]?.sig !== sig) busy[g] = { sig, at: now + secs * 1000 };
      else if (now >= busy[g].at) {
        delete busy[g];
        act();
      }
    }
  }
  expect(L.isOver(s)).toBe(true);
  return { minutes: (now - t0) / 60_000, steps, timeouts };
}

const bank = (qs: Array<{ q: string; a: string[][] }>) => Object.fromEntries(qs.map((q) => [q.q, q.a.map((a) => a[0])]));
const gameAnswers: Record<string, Record<string, string[]>> = { majority: bank(majority.questions as any), stocking: bank(stocking.questions as any) };

const LAYOUTS: Array<[string, number[]]> = [
  ['one phone for six', [6]],
  ['a phone per team of three', [3, 3]],
  ['a phone per pair', [2, 2, 2]],
  ['one shared phone and one of their own', [5, 1]],
  ['one phone for four', [4]],
  ['one phone for eight', [8]],
  ['fifteen on three team phones', [5, 5, 5]],
  ['fifteen on two team phones', [8, 7]],
  ['fifteen on one phone', [15]],
  ['fifteen phones', Array(15).fill(1)],
];

describe.each(GAMES.filter((g) => g.views.share).map((g) => [g.logic.title, g.logic.id]))('%s on shared phones', (_t, id) => {
  const fits = LAYOUTS.filter(([, phones]) => phones.reduce((a, b) => a + b) <= gameById(id)!.logic.maxPlayers);
  it.each(fits)('%s: plays to the end', (name, phones) => {
    const runs = [1, 2, 3].map((seed) => play(gameById(id)!, phones, seed));
    const minutes = runs.map((r) => r.minutes);
    if (process.env.SHOW_TIMES) console.log(id.padEnd(9), name.padEnd(40), minutes.map((m) => m.toFixed(1)).join(' '), 'timeouts', runs.map((r) => r.timeouts).join(' '), [...runs[0].steps].join());
    for (const m of minutes) expect(m).toBeLessThan(31);
    if (phones.reduce((a, b) => a + b) === 6) for (const m of minutes) expect(m).toBeGreaterThan(18);
  });
});

describe.each(GAMES.filter((g) => g.views.share).map((g) => [g.logic.title, g.logic.id]))('play-testing %s', (_t, id) => {
  it.each([[[2, 2, 2]], [[3, 3]], [[3, 2]], [[2, 2, 1]], [[1, 1, 1, 1, 1]]])('plays to the end on phones of %j', (phones) => {
    const minutes = [1, 2, 3].map((seed) => play(gameById(id)!, phones, seed, true).minutes);
    if (process.env.SHOW_TIMES) console.log('playtest', id.padEnd(9), JSON.stringify(phones), minutes.map((m) => m.toFixed(1)).join(' '));
    for (const m of minutes) expect(m).toBeLessThan(31);
    for (const m of minutes) expect(m).toBeGreaterThan(18);
  });
});
