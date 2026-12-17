import { canPlaceShape, placeShape, checkAndClearLines, getRandomShapes } from '../client/src/utils/gameLogic.js';
import { comboMove } from '../client/src/utils/scoring.js';
const rotate = m => m[0].map((_, i) => m.map(row => row[i]).reverse());
export function applyCoopMove(room, action, refill = getRandomShapes) {
  if (!action || action.revision !== room.revision || !Number.isInteger(action.shapeIndex) || !Number.isInteger(action.row) || !Number.isInteger(action.col) || action.row < 0 || action.col < 0 || action.row >= 8 || action.col >= 8) return null;
  const shape = room.sharedShapes?.[action.shapeIndex];
  if (!shape || !Array.isArray(action.matrix) || action.matrix.length === 0 || action.matrix.length > 8) return null;
  const width = Array.isArray(action.matrix[0]) ? action.matrix[0].length : 0;
  if (width === 0 || width > 8 || !action.matrix.every(row => Array.isArray(row) && row.length === width && row.every(cell => cell === 0 || cell === 1))) return null;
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
  const combo = comboMove(matrix, linesCleared, room.sharedCombo ?? 0);
  const score = room.sharedScore + combo.points;
  const remaining = room.sharedShapes.filter((_, i) => i !== action.shapeIndex);
  return { sharedBoard: newBoard, sharedScore: score, sharedCombo: combo.streak, sharedShapes: remaining.length ? remaining : refill(3, score) };
}
export function snapshot(roomId, room) { return { roomId, board: room.sharedBoard, score: room.sharedScore, combo: room.sharedCombo ?? 0, shapes: room.sharedShapes, revision: room.revision }; }
