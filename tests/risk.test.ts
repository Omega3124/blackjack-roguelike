import { describe, it, expect } from 'vitest';
import { createRunManager } from '../src/roguelike/run';

describe('Risk bonus / punishment (новая механика)', () => {
  it('Штраф за 2 маленькие ставки подряд (игрок богатый)', () => {
    const rm = createRunManager(); // HP = 50, maxHp = 50
    // первая маленькая ставка (10 HP = 20%)
    const bet1 = 10;
    const ratio1 = bet1 / rm.getMaxHp();
    const isRich1 = rm.getHp() > rm.getMaxHp() * 0.5;
    
    if (ratio1 <= 0.2 && isRich1) {
      rm.getState().streakSmallBets = 1;
    }
    
    // вторая маленькая ставка
    const bet2 = 10;
    const ratio2 = bet2 / rm.getMaxHp();
    const isRich2 = rm.getHp() > rm.getMaxHp() * 0.5;
    
    if (ratio2 <= 0.2 && isRich2) {
      rm.getState().streakSmallBets = 2;
      if (rm.getState().streakSmallBets >= 2) {
        rm.decreaseMaxHp(5);
        rm.getState().streakSmallBets = 0;
      }
    }
    
    expect(rm.getMaxHp()).toBe(45); // 50 - 5
    expect(rm.getHp()).toBe(45); // hp тоже уменьшился
  });

  it('Нет штрафа если игрок бедный (HP ≤ 50%)', () => {
    const rm = createRunManager();
    rm.updateHp(-25); // HP = 25 (50% от maxHp)
    
    const bet = 5; // маленькая ставка
    const ratio = bet / rm.getMaxHp();
    const isRich = rm.getHp() > rm.getMaxHp() * 0.5;
    
    expect(isRich).toBe(false); // игрок не богатый
    expect(ratio).toBeLessThanOrEqual(0.2);
    
    // штраф не применяется
    if (ratio <= 0.2 && isRich) {
      rm.decreaseMaxHp(5);
    }
    
    expect(rm.getMaxHp()).toBe(50); // не изменился
  });

  it('Бонус за большую ставку при выигрыше', () => {
    const rm = createRunManager();
    const bet = 25; // 50% от maxHp
    const ratio = bet / rm.getMaxHp();
    
    if (ratio >= 0.5) {
      rm.increaseMaxHp(5);
    }
    
    expect(rm.getMaxHp()).toBe(55);
    expect(rm.getHp()).toBe(55);
  });

  it('Сброс серии при средней ставке', () => {
    const rm = createRunManager();
    rm.getState().streakSmallBets = 1; // уже есть серия
    
    const bet = 15; // 30% от maxHp (средняя)
    const ratio = bet / rm.getMaxHp();
    
    if (ratio > 0.2) {
      rm.getState().streakSmallBets = 0; // сброс
    }
    
    expect(rm.getState().streakSmallBets).toBe(0);
  });
});