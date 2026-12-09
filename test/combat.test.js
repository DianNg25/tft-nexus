import assert from 'node:assert/strict';
import test from 'node:test';
import { assessCombat, compatibleDamageGear } from '../src/combat.js';
import { championSeats, suggestTeams } from '../src/planner.js';
import { set19Roster } from '../src/set19-roster.js';

const get = (id) => set19Roster.champions.find((unit) => unit.id === id);

test('compare the same board with and without equipment, and match offensive item types', () => {
  const board = [get('kennen'), get('lillia'), get('kayn')];
  const empty = assessCombat(board);
  assert.deepEqual(empty.withoutItems, empty.withItems);
  const geared = assessCombat(board, { items: new Map([['kennen', { defense: 1 }], ['kayn', { damage: 2 }]]) });
  assert.equal(geared.withoutItems.damage, empty.withoutItems.damage);
  assert.ok(geared.withItems.damage > geared.withoutItems.damage);
  assert.ok(geared.withItems.protection > geared.withoutItems.protection);
  assert.equal(compatibleDamageGear({ magic: true }, 'Infinity Edge'), false);
  assert.equal(compatibleDamageGear({ magic: true }, 'Jeweled Gauntlet'), true);
});

test('a generated team reserves both Baron Nashor seats and gets a combat assessment without an emblem', () => {
  const [team] = suggestTeams(set19Roster, { level: 6, colladIds: [], lockedIds: ['baron-nashor'], mode: 'balanced' });
  assert.equal(team.champions.reduce((sum, id) => sum + championSeats(get(id)), 0), 6);
  assert.equal(team.champions.length, 5);
  assert.ok(team.combat.withoutItems.damage > 0);
  assert.ok(team.combat.withoutItems.protection > 0);
});
