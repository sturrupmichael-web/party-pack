/** Fifteen players and a host at the laptop who isn't one of them. */
import { describe, expect, it } from 'vitest';
import type { GameCtx, GameLogic, Seat } from '../src/core/game';
import { pidKey } from '../src/core/protocol';
import { mulberry32 } from '../src/core/rng';
import { MAX_PLAYERS, addName, applyResult, benchExtras, join, newRoom, seatAudience, seated } from '../src/core/room';
import { GAMES } from '../src/games';
import { brainLogic } from '../src/games/brain/logic';
import { hallsLogic } from '../src/games/halls/logic';
import { majorityLogic } from '../src/games/majority/logic';
import { oddoneLogic } from '../src/games/oddone/logic';
import { posterLogic } from '../src/games/poster/logic';
import { stockingLogic } from '../src/games/stocking/logic';

/** Games that seat fifteen and have the host's buttons. */
const CROWD_GAMES = GAMES.filter((g) => g.isNew).map((g) => g.logic.id);

/** Three phones with five names on each. */
const FIFTEEN: Seat[] = [0, 1, 2].flatMap((p) => Array.from({ length: 5 }, (_, i) => ({ key: i ? `p${p}-${i}` : `p${p}`, name: `P${p}${i}`, ...(i ? { phone: `p${p}` } : {}) })));

/** Two from each phone, for a play-test. */
const SIX = FIFTEEN.filter((p) => !/-[234]$/.test(p.key));

function table<S>(L: GameLogic<S>, seats = FIFTEEN, seed = 4, rehearse = false) {
  let now = 1_000_000;
  const rand = mulberry32(seed);
  const ctx = (): GameCtx => ({ now, rand, timer: 'normal', filter: true, active: seats.map((s) => s.key), rehearse });
  const s = L.setup(seats, ctx()) as any;
  return {
    s,
    ctx,
    send: (key: string, data: object) => L.onInput(s, { key, role: 'player' }, { step: s.step, round: s.round, turn: s.turn, ...data }, ctx()),
    skip: () => L.skip(s, ctx()),
    wait: (ms: number) => ((now += ms), L.tick(s, ctx())),
    pub: () => L.publicState(s, ctx()) as any,
    priv: (key: string) => L.privateState(s, { key, role: 'player' }, ctx()) as any,
    buttons: () => L.host!.actions!(s, ctx()).map((a) => a.id),
    press: (id: string) => L.host!.act!(s, id, ctx()),
    fix: (id: string, by: number) => L.host!.adjust(s, id, by),
  };
}

describe('a room of fifteen', () => {
  it('seats everyone from three phones, each with their own look', () => {
    const r = newRoom('ABCD', 'halls');
    for (let p = 0; p < 3; p++) {
      join(r, `pid${p}`, `Cap${p}`, p, pidKey);
      for (let i = 1; i < 5; i++) expect(addName(r, pidKey(`pid${p}`), `N${p}${i}`, p).ok).toBe(true);
    }
    expect(seated(r)).toHaveLength(15);
    expect(new Set(seated(r).map((p) => p.look)).size).toBe(15);
  });

  it('the crowd games take them all; the others still take eight and give the rest their seats back', () => {
    for (const g of GAMES) expect(g.logic.maxPlayers, g.logic.id).toBe(CROWD_GAMES.includes(g.logic.id) ? MAX_PLAYERS : 8);
    const r = newRoom('ABCD', 'mole');
    for (let i = 0; i < 12; i++) join(r, `pid${i}`, `N${i}`, i, pidKey);
    r.pub.players[10].score = 700;
    const looks = r.pub.players.map((p) => p.look);
    benchExtras(r, seated(r).slice(8));
    expect(seated(r)).toHaveLength(8);
    applyResult(r, { gameId: 'mole', title: 'Mole Hunt', points: {} });
    seatAudience(r);
    expect(seated(r)).toHaveLength(12);
    expect(r.pub.players.map((p) => p.look)).toEqual(looks);
    expect(r.pub.players[10].score).toBe(700);
  });

  it('gives the crowd games host buttons, and leaves the others alone', () => {
    for (const g of GAMES) expect(!!g.logic.host, g.logic.id).toBe(CROWD_GAMES.includes(g.logic.id));
  });
});

describe('Christmas Jeopardy with fifteen', () => {
  it('makes each phone a team of five', () => {
    const h = table(hallsLogic);
    expect(h.s.teams.map((t: string[]) => t.map((k) => k.slice(0, 2)))).toEqual(h.s.teams.map((t: string[]) => Array(5).fill(t[0].slice(0, 2))));
    expect(h.buttons()).toEqual([]);
  });

});

describe('the Family Feuds with fifteen', () => {
  it('deals even teams, and everyone gets a go', () => {
    for (const L of [majorityLogic, stockingLogic] as GameLogic<any>[]) {
      const h = table(L);
      expect(h.s.teams.map((t: string[]) => t.length).sort(), L.id).toEqual(L.id === 'majority' ? [7, 8] : [5, 5, 5]);
      const went = new Set<string>();
      for (let i = 0; i < 4000 && h.s.phase !== 'done'; i++) {
        for (const k of [h.s.up, h.s.racers ?? []].flat()) if (k) went.add(k);
        h.wait(15_000);
        h.skip();
      }
      expect(went.size, L.id).toBe(15);
    }
  });

  it('the winner follows a score fixed on the last screen', () => {
    for (const L of [majorityLogic, stockingLogic] as GameLogic<any>[]) {
      const h = table(L);
      for (let i = 0; i < 4000 && h.s.phase !== 'over'; i++) (h.wait(15_000), h.skip());
      h.fix('0', 100_000);
      expect(h.pub().winner).toBe(0);
      h.fix('1', 200_000);
      expect(h.pub().winner).toBe(1);
    }
  });
});

describe('play-testing the big group with six', () => {
  const teamSizes = (t: unknown[][]) => t.map((x) => x.length);

  it('three phones are three teams, as they will be with fifteen', () => {
    for (const L of [oddoneLogic, brainLogic, posterLogic, hallsLogic, stockingLogic]) expect(teamSizes(table(L as GameLogic<any>, SIX, 4, true).s.teams), L.id).toEqual([2, 2, 2]);
    expect(table(brainLogic, SIX, 4, true).s.crews).toBe(true);
  });

  it('without it, six people get the small-group rules', () => {
    expect(table(oddoneLogic, SIX).s.teams).toBeNull();
    expect(table(posterLogic, SIX).s.teams).toBeNull();
    expect(table(brainLogic, SIX).s.crews).toBe(false);
  });

  it('makes no difference to fifteen', () => {
    for (const L of [oddoneLogic, brainLogic, hallsLogic, majorityLogic, stockingLogic]) {
      expect(JSON.stringify(table(L as GameLogic<any>, FIFTEEN, 4, true).s)).toBe(JSON.stringify(table(L as GameLogic<any>).s));
    }
  });
});
