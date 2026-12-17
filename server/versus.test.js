import test from 'node:test';
import assert from 'node:assert/strict';
import { validVersusState } from './versus.js';
const board = Array.from({length:8}, () => Array(8).fill(0));
test('versus state rejects regressions and malformed boards', () => {
  assert.equal(validVersusState({score:10}, 9, board), false);
  assert.equal(validVersusState({score:10}, 10, board), true);
  assert.equal(validVersusState({score:10}, 20, board), true);
  assert.equal(validVersusState(null, 20, board), false);
  assert.equal(validVersusState({score:0}, Infinity, board), false);
  assert.equal(validVersusState({score:0}, 10, [[19]]), false);
});
