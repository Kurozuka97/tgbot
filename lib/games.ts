// Tic-tac-toe logic — pure and stateless.
//
// The board travels inside the callback_data string (`ttt:<9 chars>:<idx>`),
// so no game state lives on the server: it survives serverless cold starts,
// instance switches, and deploys. 9 cells × 2 bits ≈ 9 chars well within
// Telegram's 64-byte callback_data limit.

export type Cell = 0 | 1 | 2 // 0 empty, 1 = X (human), 2 = O (bot)
export type Board = Cell[]
export type Outcome = 1 | 2 | 'draw' | null

export const LINES: number[][] = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], // rows
  [0, 3, 6], [1, 4, 7], [2, 5, 8], // cols
  [0, 4, 8], [2, 4, 6],            // diagonals
]

export function emptyBoard(): Board {
  return Array<Cell>(9).fill(0)
}

export function encodeBoard(board: Board): string {
  return board.join('')
}

export function decodeBoard(encoded: string): Board | null {
  if (!/^[012]{9}$/.test(encoded)) return null
  return [...encoded].map(c => Number(c) as Cell)
}

/** Winner (1/2), 'draw' when full with no winner, null when game continues. */
export function gameOver(board: Board): Outcome {
  for (const [a, b, c] of LINES) {
    if (board[a] !== 0 && board[a] === board[b] && board[a] === board[c]) return board[a]
  }
  return board.every(cell => cell !== 0) ? 'draw' : null
}

function winningMove(board: Board, player: 1 | 2): number | null {
  for (let i = 0; i < 9; i++) {
    if (board[i] !== 0) continue
    const copy = board.slice() as Board
    copy[i] = player
    if (gameOver(copy) === player) return i
  }
  return null
}

const CORNERS = [0, 2, 6, 8]
const SIDES = [1, 3, 5, 7]

/**
 * Simple but decent bot: win → block → center → opposite corner → corner →
 * side. Mirrors the classic "can't lose" heuristic without full minimax.
 */
export function botMove(board: Board): number {
  const win = winningMove(board, 2)
  if (win !== null) return win
  const block = winningMove(board, 1)
  if (block !== null) return block
  if (board[4] === 0) return 4
  // Opposite corner of an opponent's corner.
  const opposites: Record<number, number> = { 0: 8, 2: 6, 6: 2, 8: 0 }
  for (const c of CORNERS) {
    if (board[c] === 1 && board[opposites[c]] === 0) return opposites[c]
  }
  const freeCorners = CORNERS.filter(c => board[c] === 0)
  if (freeCorners.length > 0) return pick(freeCorners)
  const freeSides = SIDES.filter(s => board[s] === 0)
  if (freeSides.length > 0) return pick(freeSides)
  // Board full — caller should have checked gameOver first; fall back safe.
  const free = board.map((c, i) => (c === 0 ? i : -1)).filter(i => i >= 0)
  return free[0] ?? 0
}

function pick(list: number[]): number {
  return list[Math.floor(Math.random() * list.length)]
}

/** Apply a move; returns null if the cell is occupied or the game is over. */
export function applyMove(board: Board, index: number, player: 1 | 2): Board | null {
  if (index < 0 || index > 8 || board[index] !== 0 || gameOver(board) !== null) return null
  const next = board.slice() as Board
  next[index] = player
  return next
}
