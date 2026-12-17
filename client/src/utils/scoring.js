// Shared scoring rules for local play and authoritative co-op.
export function moveScore(matrix, linesCleared = 0) {
  return matrix.reduce((sum, row) => sum + row.filter(cell => cell === 1).length * 10, 0) + linesCleared * 100;
}
