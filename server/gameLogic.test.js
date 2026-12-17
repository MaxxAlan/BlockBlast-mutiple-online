import test from 'node:test';
import assert from 'node:assert/strict';
import { checkGameOver, createEmptyBoard } from '../client/src/utils/gameLogic.js';

test('rotation-only placement keeps game alive', () => {
  const board = createEmptyBoard().map(row => row.fill(1));
  board[0][0] = board[1][0] = board[2][0] = 0;
  const shape = { matrix: [[1, 1, 1]], colorId: 3 };
  assert.equal(checkGameOver(board, [shape]), false);
  assert.deepEqual(shape.matrix, [[1, 1, 1]]);
});
test('full board ends game for nonempty tray', () => {
  const board = createEmptyBoard().map(row => row.fill(1));
  assert.equal(checkGameOver(board, [{ matrix: [[1]] }]), true);
});
test('empty tray awaits refill', () => {
  assert.equal(checkGameOver(createEmptyBoard(), []), false);
});
