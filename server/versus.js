// Structural validation only; client scoring is not authoritative.
export function validVersusState(previous, score, board) {
  return !!previous && Number.isSafeInteger(score) && score >= (previous.score ?? 0) && Array.isArray(board) && board.length === 8 && board.every(row => Array.isArray(row) && row.length === 8 && row.every(cell => Number.isInteger(cell) && cell >= 0 && cell <= 18));
}
