import test from 'node:test';
import assert from 'node:assert/strict';
import { moveScore, comboMove } from '../client/src/utils/scoring.js';
test('shared scoring counts occupied cells and cleared lines', () => {
  assert.equal(moveScore([[1,0],[1,1]]),30);
  assert.equal(moveScore([[1,0],[1,1]],2),230);
  assert.equal(moveScore([[1]],1),110);
});

test('combo thresholds, rounding and reset', () => {
  for (const [streak, multiplier] of [[1,1],[9,1],[10,1.1],[19,1.1],[20,1.15],[30,1.18],[40,1.19],[50,1.195],[51,1.195]]) {
    assert.deepEqual(comboMove([[1]], 1, streak - 1), { streak, multiplier, points: Math.round(110 * multiplier) });
  }
  assert.deepEqual(comboMove([[1]], 0, 50), { streak: 0, multiplier: 1, points: 10 });
  assert.equal(comboMove([[1]], 2, 9).streak, 10);
});
