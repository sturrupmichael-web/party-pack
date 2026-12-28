/** Things that would trip up a host in the middle of a party. */
import { describe, expect, it } from 'vitest';
import { join, makeVip, newRoom, playerByKey } from '../src/core/room';
import { countedAll, nextUp } from '../src/games';
import { hallsLogic } from '../src/games/halls/logic';
import { hallsViews } from '../src/games/halls/views';
import { posterLogic } from '../src/games/poster/logic';
import { posterViews } from '../src/games/poster/views';
import { stockingLogic } from '../src/games/stocking/logic';
import { hostTable } from './hosted';

describe('the menu after a game', () => {
  it('moves on to a game nobody has played', () => {
    expect(nextUp('halls', ['halls'])).toBe('stocking');
    expect(nextUp('poster', ['halls', 'poster'])).toBe('stocking');
    expect(nextUp('poster', ['halls', 'stocking', 'poster'])).toBeNull();
  });
  it('knows when the picking order is what is left', () => {
    expect(countedAll(['halls', 'stocking'])).toBe(false);
    expect(countedAll(['poster', 'halls', 'stocking'])).toBe(true);
  });
});

describe('a stray key on the laptop', () => {
  it('is held back while an answer is being judged', () => {
    const t = hostTable(hallsLogic, 15);
    const judging = () => hallsLogic.host!.judging!(t.s);
    t.next('teams', 'rules');
    t.act('pick:0:0');
    t.next('read');
    expect(judging()).toBe(false);
    t.act('buzz:0');
    expect(judging()).toBe(true);
    t.act('right');
    expect(judging()).toBe(false);
    t.s.boardNo = 1;
    t.s.lastClue = true;
    t.next('reveal', 'bet');
    t.act('mark:0:1');
    t.act('mark:1:0');
    expect(judging()).toBe(true);
    t.act('mark:2:0');
    expect(judging()).toBe(false);
  });
  it('is held back in the Feud too', () => {
    const t = hostTable(stockingLogic, 15);
    t.next('teams', 'rules', 'read');
    expect(stockingLogic.host!.judging!(t.s)).toBe(false);
    t.act(`buzz:${t.s.racers[0]}`);
    expect(stockingLogic.host!.judging!(t.s)).toBe(true);
  });
});

describe("the host's phone", () => {
  const players = 'abcdefghijklmno'.split('').map((key) => ({ key, name: key.toUpperCase() })) as any[];
  it('says which teams still need marking on the last clue', () => {
    const t = hostTable(hallsLogic, 15);
    t.next('teams', 'rules');
    t.act('pick:0:0');
    t.next('read', 'buzz');
    t.s.boardNo = 1;
    t.s.lastClue = true;
    t.next('reveal', 'bet');
    t.act('mark:0:1');
    const pad = () => hallsViews.pad!({ pub: t.pub(), priv: t.hostPriv(), players });
    expect(pad()).toMatchObject({ next: 'Mark Green and Blue first', nextOff: true });
    t.act('mark:1:1');
    t.act('mark:2:1');
    expect(pad()).toMatchObject({ next: 'Show the scores', nextOff: false });
  });
  it('gives each team a column for a steal, and every tap names the right person', () => {
    const t = hostTable(posterLogic, 14);
    t.next('teams', 'rules');
    t.act('pick:0');
    t.next('ready', 'draw');
    const [g] = posterViews.pad!({ pub: t.pub(), priv: t.hostPriv(), players }).groups!;
    expect(g.cols).toBe(3);
    expect(g.buttons.length % 3).toBe(0);
    const taps = g.buttons.map((b, i) => ({ ...b, col: i % 3 })).filter((b) => b.id);
    expect(taps).toHaveLength(13);
    for (const b of taps) {
      const [, team, seat] = b.id.split(':').map(Number);
      expect(team).toBe(b.col);
      expect(t.s.teams[team]).toContain(seat);
      expect(b.label).toBe(t.s.seats[seat].name);
    }
    expect(g.buttons.filter((b) => !b.id).every((b) => b.disabled)).toBe(true);
  });
  it('can be handed over during a game only when the shell says so', () => {
    const r = newRoom('ABCD', 'halls');
    for (const n of ['Ann', 'Bob']) join(r, n, n, 1, (p) => p);
    r.pub.phase = 'game';
    expect(makeVip(r, 'Bob')).toBe(false);
    expect(makeVip(r, 'Bob', true)).toBe(true);
    expect(playerByKey(r, 'Ann')!.vip).toBe(false);
  });
});
