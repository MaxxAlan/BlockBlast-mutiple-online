import { applyCoopMove } from './coop.js';
import { createEmptyBoard, getRandomShapes, checkGameOver } from '../client/src/utils/gameLogic.js';
import { randomUUID } from 'node:crypto';
export function createVersusState(refill = getRandomShapes) {
  return { board: createEmptyBoard(), score: 0, combo: 0, shapes: refill(3, 0), revision: randomUUID(), gameOver: false };
}
export function applyVersusMove(state, action, refill = getRandomShapes) {
  if (!state || state.gameOver) return null;
  const next = applyCoopMove({sharedBoard:state.board, sharedScore:state.score, sharedCombo:state.combo, sharedShapes:state.shapes, revision:state.revision}, action, refill);
  if (!next) return null;
  return {board:next.sharedBoard, score:next.sharedScore, combo:next.sharedCombo, shapes:next.sharedShapes, revision:randomUUID(), gameOver:checkGameOver(next.sharedBoard,next.sharedShapes)};
}
