// Shared scoring rules for local play and authoritative co-op.
export function moveScore(matrix, linesCleared = 0) {
  return matrix.reduce((sum, row) => sum + row.filter(cell => cell === 1).length * 10, 0) + linesCleared * 100;
}

// Consecutive moves clearing at least one line; a miss resets the streak.
export function comboMove(matrix, linesCleared, previousStreak = 0) {
  const streak = linesCleared > 0 ? previousStreak + 1 : 0;
  const multiplier = streak >= 50 ? 1195 : streak >= 40 ? 1190 : streak >= 30 ? 1180 : streak >= 20 ? 1150 : streak >= 10 ? 1100 : 1000;
  return { streak, points: Math.round(moveScore(matrix, linesCleared) * multiplier / 1000), multiplier: multiplier / 1000 };
}
