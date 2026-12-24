import { describe, expect, it } from 'vitest';
import type { GameCtx } from '../src/core/game';
import { mulberry32 } from '../src/core/rng';
import { DOUBLE_ROUNDS, QUESTIONS, ROUNDS, VALUES, WIN_BONUS, majorityLogic as M, question } from '../src/games/majority/logic';
import { findAnswer } from '../src/games/majority/match';

function game(n = 6, timer: GameCtx['timer'] = 'normal') {
  const seats = 'abcdefgh'.slice(0, n).split('').map((k) => ({ key: k, name: k }));
  let now = 1_000_000;
  let active = seats.map((p) => p.key);
  const rand = mulberry32(7);
  const ctx = (): GameCtx => ({ now, rand, timer, filter: true, active });
  const s = M.setup(seats, ctx());
  const h = {
    s,
    ctx,
    drop: (k: string) => (active = active.filter((x) => x !== k)),
    say: (key: string, text: string, t = 'answer') => M.onInput(s, { key, role: 'player' }, { t, text, step: s.step }, ctx()),
    wait: (ms: number) => ((now += ms), M.tick(s, ctx())),
    label: (i: number) => question(s).answers[i].text,
    pub: () => M.publicState(s, ctx()) as any,
    priv: (key: string) => M.privateState(s, { key, role: 'player' }, ctx()) as any,
    /** Team 0's racer wins the race with answer `i`; team 1's racer misses. */
    winRace(i: number) {
      h.say(s.up[1], 'zzqx');
      h.say(s.up[0], h.label(i));
      h.wait(8000);
    },
    miss: (w: string) => (h.say(s.up[0], w), h.wait(8000)),
  };
  h.wait(25_000);
  return h;
}

describe('Majority Rules questions', () => {
  it('are complete, and every accepted wording finds its own answer', () => {
    expect(QUESTIONS.length).toBeGreaterThanOrEqual(100);
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    expect(new Set(QUESTIONS.map((q) => q.q)).size).toBe(QUESTIONS.length);
    const wrong: string[] = [];
    for (const q of QUESTIONS) {
      expect(q.answers).toHaveLength(VALUES.length);
      expect(q.talk).toBeTruthy();
      q.answers.forEach((a, i) => {
        for (const w of [a.text, ...a.also]) {
          const got = findAnswer(q.answers, w);
          if (got !== i) wrong.push(`${q.id}: "${w}" is under "${a.text}" but finds "${got === null ? 'nothing' : q.answers[got].text}"`);
        }
      });
    }
    expect(wrong).toEqual([]);
  });
});

describe('Majority Rules matching', () => {
  const find = (id: string, text: string) => {
    const q = QUESTIONS.find((x) => x.id === id)!;
    const i = findAnswer(q.answers, text);
    return i === null ? null : q.answers[i].text;
  };
  it('forgives endings, filler, typos and longer answers', () => {
    expect(find('partner-habit', 'snores')).toBe('Snoring');
    expect(find('partner-habit', 'He SNORED!')).toBe('Snoring');
    expect(find('partner-habit', 'leaving the toliet seat up')).toBe('Leaving the toilet seat up');
    expect(find('lost-daily', 'the car keys')).toBe('Keys');
    expect(find('lost-daily', 'remot control')).toBe('The TV remote');
    expect(find('restaurant-back', 'there was a hair in my soup')).toBe("There's a hair in it");
    expect(find('old-invent', 'dial-up')).toBe('Dial-up internet');
  });
  it('turns down things that are not on the board', () => {
    expect(find('partner-habit', 'being too tall')).toBeNull();
    expect(find('lost-daily', 'elephant')).toBeNull();
    expect(find('lost-daily', 'the')).toBeNull();
    expect(find('lost-daily', '!!!')).toBeNull();
  });
});

describe('Majority Rules', () => {
  it('splits six players 3v3 and keeps the board secret', () => {
    const h = game();
    expect(h.s.teams.map((t) => t.length)).toEqual([3, 3]);
    expect(h.s.phase).toBe('race');
    expect(h.pub().board).toEqual(Array(6).fill(null));
    h.say(h.s.up[0], h.label(3));
    expect(h.pub().sent).toEqual([h.s.up[0]]);
    expect(JSON.stringify(h.pub())).not.toContain(h.label(3));
  });

  it('the better race answer takes the board, and both answers go up', () => {
    const h = game();
    h.say(h.s.up[0], h.label(4));
    h.say(h.s.up[1], h.label(2));
    expect(h.s.phase).toBe('raceEnd');
    expect(h.s.control).toBe(1);
    expect(h.s.bank).toBe(VALUES[4] + VALUES[2]);
  });

  it('for the same answer, the faster racer wins; the top answer ends the race', () => {
    const h = game();
    h.say(h.s.up[1], h.label(2));
    h.say(h.s.up[0], h.label(2));
    expect(h.s.control).toBe(1);
    const g = game();
    g.say(g.s.up[0], g.label(0));
    expect(g.s.phase).toBe('raceEnd');
    expect(g.s.control).toBe(0);
  });

  it('two dud races come down to a coin flip', () => {
    const h = game();
    const first = [...h.s.up];
    h.say(first[0], 'zzqx');
    h.say(first[1], 'qqzv');
    h.wait(8000);
    expect(h.s.phase).toBe('race');
    expect(h.s.up).not.toEqual(first);
    h.wait(40_000); // nobody answers
    expect(h.s.coinFlip).toBe(true);
    h.wait(8000);
    expect(h.s.phase).toBe('turn');
  });

  it('team mates take turns; clearing the board banks the pot', () => {
    const h = game();
    h.winRace(1);
    const order: string[] = [];
    for (const i of [0, 2, 3, 4, 5]) {
      expect(h.s.phase).toBe('turn');
      order.push(h.s.up[0]);
      h.say(h.s.up[0], h.label(i));
      h.wait(8000);
    }
    expect(new Set(order.slice(0, 3))).toEqual(new Set(h.s.teams[0]));
    expect(h.s.phase).toBe('reveal');
    expect(h.s.scores).toEqual([VALUES.reduce((a, b) => a + b), 0]);
  });

  it('repeats cost nothing', () => {
    const h = game();
    h.winRace(1);
    const p = h.s.up[0];
    h.say(p, h.label(1));
    expect(h.s.phase).toBe('turn');
    expect(h.priv(p).nope.text).toContain('already on the board');
    h.say(p, 'ZZQX');
    expect(h.priv(p).nope.n).toBe(2);
    expect(h.s.strikes).toBe(0);
  });

  it('three misses let the other team steal the pot, with tips from team mates', () => {
    const h = game();
    h.winRace(1);
    ['wibble', 'wobble', 'flarp'].forEach((w) => h.miss(w));
    expect(h.s.phase).toBe('steal');
    const stealer = h.s.up[0];
    const mate = h.s.teams[1].find((k) => k !== stealer)!;
    expect(h.say(h.s.teams[0][0], 'nope', 'tip')).toBe(false);
    h.say(mate, 'try this', 'tip');
    expect(h.priv(stealer).tips).toEqual([{ key: mate, text: 'try this' }]);
    expect(h.priv(h.s.teams[0][0]).tips).toBeNull();
    expect(JSON.stringify(h.pub())).not.toContain('try this');
    h.say(stealer, h.label(0));
    h.wait(8000);
    expect(h.s.scores).toEqual([0, VALUES[1] + VALUES[0]]);
    expect(h.pub().board.every((b: any) => b.text)).toBe(true);
  });

  it('a failed steal leaves the pot with the team that built it', () => {
    const h = game();
    h.winRace(1);
    ['wibble', 'wobble', 'flarp', 'grommet'].forEach((w) => h.miss(w));
    expect(h.s.phase).toBe('reveal');
    expect(h.s.scores).toEqual([VALUES[1], 0]);
  });

  it('ignores the wrong player, late messages, and passes over dropped phones', () => {
    const h = game();
    h.winRace(1);
    const up = h.s.up[0];
    const rival = h.s.teams[1][0];
    expect(h.say(rival, h.label(0))).toBe(false);
    expect(M.onInput(h.s, { key: up, role: 'player' }, { t: 'answer', text: h.label(0), step: h.s.step - 1 }, h.ctx())).toBe(false);
    h.drop(up);
    h.wait(300);
    expect(h.s.up[0]).not.toBe(up);
    expect(h.s.teams[0]).toContain(h.s.up[0]);
  });

  it('stars out swearing on the TV', () => {
    const h = game();
    h.winRace(1);
    h.say(h.s.up[0], 'utter shit');
    expect(h.pub().tries[0].text).toBe('utter ****');
  });

  it.each([4, 5, 8])('plays to the end with %i idle players; the last rounds are double', (n) => {
    const h = game(n);
    let sawDouble = false;
    for (let i = 0; i < 400 && !M.isOver(h.s); i++) {
      if (h.s.round === ROUNDS - 1) {
        if (h.s.phase === 'race') h.say(h.s.up[0], h.label(0));
        sawDouble ||= h.s.bank === VALUES[0] * 2;
      }
      h.wait(50_000);
    }
    expect(M.isOver(h.s)).toBe(true);
    expect(sawDouble).toBe(true);
    const pts = M.results(h.s);
    for (const k of h.s.teams[0]) expect(pts[k]).toBe(VALUES[0] * 2 + WIN_BONUS);
    for (const k of h.s.teams[1]) expect(pts[k]).toBe(0);
  });

  it('runs 20 to 30 minutes with six players at an ordinary pace', () => {
    const h = game();
    const t0 = h.ctx().now - 25_000;
    const rand = mulberry32(3);
    let doubles = 0;
    let due = 0;
    let step = -1;
    while (!M.isOver(h.s)) {
      if (h.s.step !== step) {
        step = h.s.step;
        // Read the question or huddle, think, type: 10 to 20 seconds, 20 to 40 for a steal.
        due = h.ctx().now + (h.s.phase === 'steal' ? 20_000 + rand() * 20_000 : 10_000 + rand() * 10_000);
        if (h.s.phase === 'reveal' && h.pub().double) doubles++;
      }
      if (['race', 'turn', 'steal'].includes(h.s.phase) && h.ctx().now >= due) {
        // Right a bit more than half the time.
        const open = h.s.shown.findIndex((x) => !x);
        for (const k of [...h.s.up]) h.say(k, rand() < 0.55 ? h.label(open) : `zzq${Math.floor(rand() * 1e6)}`);
      }
      h.wait(250);
    }
    const minutes = (h.ctx().now - t0) / 60_000;
    expect(minutes).toBeGreaterThan(20);
    expect(minutes).toBeLessThan(30);
    expect(doubles).toBe(DOUBLE_ROUNDS);
  });

  it('skip always moves on, even with timers off', () => {
    const h = game(6, 'off');
    for (let i = 0; i < 200 && !M.isOver(h.s); i++) M.skip(h.s, h.ctx());
    expect(M.isOver(h.s)).toBe(true);
  });
});
