import { describe, it, expect } from 'vitest'
import {
  emptyBoard, encodeBoard, decodeBoard,
  gameOver, botMove, applyMove, LINES,
  type Board,
} from '../games'

describe('board encoding', () => {
  it('round-trips an empty board', () => {
    expect(encodeBoard(emptyBoard())).toBe('000000000')
    expect(decodeBoard('000000000')).toEqual(emptyBoard())
  })

  it('rejects malformed encodings', () => {
    expect(decodeBoard('123456789')).toBeNull()
    expect(decodeBoard('')).toBeNull()
    expect(decodeBoard('00000000')).toBeNull()
  })
})

describe('gameOver', () => {
  it('detects row, column and diagonal wins', () => {
    expect(gameOver([1, 1, 1, 0, 0, 0, 0, 0, 0])).toBe(1)
    expect(gameOver([2, 0, 0, 2, 0, 0, 2, 0, 0])).toBe(2)
    expect(gameOver([1, 0, 0, 0, 1, 0, 0, 0, 1])).toBe(1)
    expect(gameOver([0, 0, 2, 0, 2, 0, 2, 0, 0])).toBe(2)
  })

  it('detects draws and ongoing games', () => {
    // Full board with no three-in-a-row.
    expect(gameOver([1, 2, 1, 1, 2, 2, 2, 1, 1])).toBe('draw')
    expect(gameOver(emptyBoard())).toBeNull()
    expect(gameOver([1, 1, 0, 2, 2, 0, 0, 0, 0])).toBeNull()
  })

  it('has 8 winning lines', () => {
    expect(LINES).toHaveLength(8)
  })
})

describe('botMove', () => {
  it('takes an immediate win', () => {
    expect(botMove([2, 2, 0, 1, 0, 0, 1, 0, 0])).toBe(2)
  })

  it('blocks an immediate loss', () => {
    // X threatens square 2; O has no win of its own.
    expect(botMove([1, 1, 0, 2, 0, 0, 0, 0, 0])).toBe(2)
  })

  it('prefers winning over blocking', () => {
    // O can win at 5 while X threatens 2 — the win must win.
    expect(botMove([1, 1, 0, 2, 2, 0, 0, 0, 0])).toBe(5)
  })

  it('claims the center on an empty board', () => {
    expect(botMove(emptyBoard())).toBe(4)
  })

  it('always returns a free cell', () => {
    const board: Board = [1, 2, 1, 2, 2, 1, 1, 0, 2] // only cell 7 free
    expect(botMove(board)).toBe(7)
  })
})

describe('applyMove', () => {
  it('places a mark on an empty cell', () => {
    const next = applyMove(emptyBoard(), 4, 1)
    expect(next?.[4]).toBe(1)
  })

  it('rejects occupied cells, bad indices and finished games', () => {
    expect(applyMove([1, 0, 0, 0, 0, 0, 0, 0, 0], 0, 2)).toBeNull()
    expect(applyMove(emptyBoard(), -1, 1)).toBeNull()
    expect(applyMove(emptyBoard(), 9, 1)).toBeNull()
    const finished: Board = [1, 1, 1, 0, 0, 0, 0, 0, 0]
    expect(applyMove(finished, 3, 2)).toBeNull()
  })

  it('does not mutate the input board', () => {
    const board = emptyBoard()
    applyMove(board, 0, 1)
    expect(board[0]).toBe(0)
  })
})
