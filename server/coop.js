import { canPlaceShape, placeShape, checkAndClearLines, getRandomShapes } from '../client/src/utils/gameLogic.js';
const rotate = m => m[0].map((_, i) => m.map(row => row[i]).reverse());
export function applyCoopMove(room, action, refill = getRandomShapes) {
  if (!action || action.revision !== room.revision || !Number.isInteger(action.shapeIndex) || !Number.isInteger(action.row) || !Number.isInteger(action.col) || action.row < 0 || action.col < 0 || action.row >= 8 || action.col >= 8) return null;
  const shape = room.sharedShapes?.[action.shapeIndex];
  if (!shape || !Array.isArray(action.matrix)) return null;
  let matrix = shape.matrix;
  const supplied = JSON.stringify(action.matrix);
  let valid = false;
  for (let i = 0; i < 4; i++) {
    if (JSON.stringify(matrix) === supplied) { valid = true; break; }
    matrix = rotate(matrix);
  }
  if (!valid || !canPlaceShape(room.sharedBoard, matrix, action.row, action.col)) return null;
  const placed = placeShape(room.sharedBoard, matrix, shape.colorId, action.row, action.col);
  const { newBoard, linesCleared } = checkAndClearLines(placed);
  const sharedCombo = linesCleared > 0 ? (room.sharedCombo ?? 0) + 1 : 0;
  const bonus = sharedCombo >= 50 ? 1195 : sharedCombo >= 40 ? 1190 : sharedCombo >= 30 ? 1180 : sharedCombo >= 20 ? 1150 : sharedCombo >= 10 ? 1100 : 1000;
  const points = matrix.flat().filter(x => x === 1).length * 10 + linesCleared * 100;
  const score = room.sharedScore + Math.round(points * bonus / 1000);
  const remaining = room.sharedShapes.filter((_, i) => i !== action.shapeIndex);
  return { sharedBoard: newBoard, sharedScore: score, sharedCombo, sharedShapes: remaining.length ? remaining : refill(3, score) };
}
export function snapshot(roomId, room) { return { roomId, board: room.sharedBoard, score: room.sharedScore, combo: room.sharedCombo ?? 0, teamHighScore: room.teamHighScore ?? 0, shapes: room.sharedShapes, revision: room.revision }; }
