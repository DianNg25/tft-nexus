import assert from 'node:assert/strict';
import test from 'node:test';
import { boardColumns, boardRows, suggestPositions } from '../src/positioning.js';

const units = [
  { id: 'tank', cost: 4, role: 'tank' }, { id: 'ranged', cost: 3, role: 'carry' },
  { id: 'fighter', cost: 3, role: 'carry' }, { id: 'support', cost: 2, role: 'support' },
];

test('place tanks, melee, support and ranged carries in different rows without recorded positions', () => {
  const board = suggestPositions(units, { melee: new Set(['fighter']) });
  assert.equal(board.length, boardRows * boardColumns);
  assert.deepEqual(['tank', 'fighter', 'support', 'ranged'].map((id) => Math.floor(board.indexOf(id) / boardColumns)), [0, 1, 2, 3]);
});

test('retain verified positions and resolve occupied spots without dropping units', () => {
  const build = { carries: ['ranged'], positions: new Map([
    ['ranged', [3, 0]], ['support', [3, 0]], ['tank', [0, 4]],
  ]) };
  const board = suggestPositions(units, { build });
  assert.equal(board[4], 'tank');
  assert.equal(board[3 * boardColumns], 'ranged');
  assert.equal(board[3 * boardColumns + 1], 'support');
  assert.deepEqual(board.filter(Boolean).sort(), units.map(({ id }) => id).sort());
});
