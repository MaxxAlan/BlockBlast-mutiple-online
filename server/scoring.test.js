import test from 'node:test';
import assert from 'node:assert/strict';
import { moveScore } from '../client/src/utils/scoring.js';
test('shared scoring counts occupied cells and cleared lines', () => {
  assert.equal(moveScore([[1,0],[1,1]]),30);
  assert.equal(moveScore([[1,0],[1,1]],2),230);
  assert.equal(moveScore([[1]],1),110);
});
