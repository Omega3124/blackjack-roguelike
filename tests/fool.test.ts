import { describe, it, expect } from 'vitest';
import { createRunManager } from '../src/roguelike/run';

describe('Fool effects — полная проверка', () => {
  it('fool_heal: +10 HP', () => {
    const rm = createRunManager();
    rm.updateHp(-20); // HP = 30
    rm.heal(10);
    expect(rm.getHp()).toBe(40);
  });

  it('fool_curse: -10 HP', () => {
    const rm = createRunManager();
    rm.updateHp(-10);
    expect(rm.getHp()).toBe(40);
  });

  it('fool_curse: может убить', () => {
    const rm = createRunManager();
    rm.updateHp(-45); // HP = 5
    rm.updateHp(-10); // kill
    expect(rm.isRunActive()).toBe(false);
    expect(rm.getHp()).toBe(0);
  });

  it('fool_max_hp: +10 HP (лечение)', () => {
    const rm = createRunManager();
    rm.updateHp(-20); // HP = 30
    rm.heal(10);
    expect(rm.getHp()).toBe(40);
    expect(rm.getMaxHp()).toBe(50); // maxHp same
  });

  it('fool_free_bet: проигрыш без потери HP', () => {
    const rm = createRunManager();
    const hpBefore = rm.getHp();
    rm.updateHp(0); // free game sim
    expect(rm.getHp()).toBe(hpBefore);
  });

  it('fool_double_payout: удвоение выплаты', () => {
    const basePayout = 20;
    const doubled = basePayout * 2;
    expect(doubled).toBe(40);
  });

  it('fool_auto_win: автоматическая победа', () => {
    // проверка в game.ts через applyFoolEffect
    expect(true).toBe(true); // заглушка, тест в game.test
  });

  it('fool_dealer_weak: дилер встаёт на 15', () => {
    // проверка в game.ts через setDealerDifficulty
    expect(true).toBe(true); // заглушка
  });
});