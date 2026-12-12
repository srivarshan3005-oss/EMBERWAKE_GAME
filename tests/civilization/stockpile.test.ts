import { describe, expect, it } from 'vitest';
import { SettlementStockpile } from '@/civilization/stockpile';

describe('SettlementStockpile', () => {
  it('keeps concrete goods separate while exposing useful aggregate counts', () => {
    const stock = new SettlementStockpile();
    stock.add('berries', 6);
    stock.add('tuber', 4);
    stock.add('plant_fiber', 7);
    stock.add('food', 3);
    expect(stock.count('food')).toBe(13);
    expect(stock.count('fiber')).toBe(7);
    stock.add('healing_herb', 2);
    expect(stock.count('medicine')).toBe(2);
    expect(stock.count('berries')).toBe(6);
  });

  it('removes aggregate goods atomically in a deterministic order', () => {
    const stock = new SettlementStockpile();
    stock.add('food', 2);
    stock.add('berries', 5);
    expect(stock.remove('food', 6)).toBe(true);
    expect(stock.count('food')).toBe(1);
    expect(stock.remove('food', 2)).toBe(false);
    expect(stock.count('food')).toBe(1);
  });

  it('rejects invalid quantities and round-trips through save data', () => {
    const stock = new SettlementStockpile();
    stock.add('wood', 12);
    stock.add('stone', 0);
    stock.add('bad', 1.5);
    const restored = new SettlementStockpile();
    restored.deserialize(stock.serialize());
    expect(restored.entries()).toEqual([{ item: 'wood', qty: 12 }]);
    restored.reset();
    expect(restored.entries()).toEqual([]);
  });
});
