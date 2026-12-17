import test from 'node:test';
import assert from 'node:assert/strict';
import { moveScore, comboMove } from '../client/src/utils/scoring.js';
test('shared scoring counts occupied cells and cleared lines', () => {
  assert.equal(moveScore([[1,0],[1,1]]),30);
  assert.equal(moveScore([[1,0],[1,1]],2),230);
  assert.equal(moveScore([[1]],1),110);
});

test('combo thresholds, rounding and reset', () => {
  for (const [streak, multiplier, points] of [[1,1,110],[9,1,110],[10,1.1,121],[19,1.1,121],[20,1.15,127],[30,1.18,130],[40,1.19,131],[50,1.195,131],[51,1.195,131]]) {
    assert.deepEqual(comboMove([[1]], 1, streak - 1), { streak, multiplier, points });
  }
  assert.deepEqual(comboMove([[1]], 0, 50), { streak: 0, multiplier: 1, points: 10 });
  assert.equal(comboMove([[1]], 2, 9).streak, 10);
});
