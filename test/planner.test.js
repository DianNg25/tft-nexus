import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoCollad, demoRoster } from '../src/demo-roster.js';
import { suggestTeams } from '../src/planner.js';
import { parseRoster } from '../src/roster.js';

function trait(team, id) {
  return team.traits.find((entry) => entry.id === id);
}

test('Collad only counts match members who are on the suggested board', () => {
  const match = {
    level: 3, mode: 'collad', colladIds: demoCollad, lockedIds: ['borin', 'fenn'],
  };
  const teams = suggestTeams(demoRoster, match);
  assert.equal(teams.length, 3);
  for (const team of teams) {
    assert.equal(new Set(team.champions).size, 3);
    assert.ok(team.champions.includes('borin'));
    assert.ok(team.champions.includes('fenn'));
    const count = team.champions.filter((id) => demoCollad.includes(id)).length;
    assert.equal(count, 1);
    assert.equal(trait(team, 'collad').count, count);
    assert.equal(trait(team, 'collad').reached, 0);
    assert.equal(trait(team, 'collad').next, 2);
  }
});

test('a champion can count toward both Collad and their base traits', () => {
  const [team] = suggestTeams(demoRoster, {
    level: 2, mode: 'balanced', colladIds: demoCollad, lockedIds: ['aira', 'sena'],
  });
  assert.equal(trait(team, 'collad').reached, 2);
  assert.equal(trait(team, 'thien-van').reached, 2);
  assert.equal(trait(team, 'nhat-hoa').reached, 0);
});

test('upgrades add a new champion and report milestones that increase', () => {
  const [team] = suggestTeams(demoRoster, {
    level: 2, mode: 'collad', colladIds: demoCollad, lockedIds: ['aira', 'sena'],
  });
  const { champion, traits } = team.upgrade;
  assert.ok(!team.champions.includes(champion));
  assert.ok(demoCollad.includes(champion));
  assert.ok(traits.some(({ id, reached }) => id === 'collad' && reached === 3));
  assert.ok(traits.every(({ id, reached }) => reached > trait(team, id).reached));
});

test('new matches support empty Collad, and max level omits upgrades', () => {
  const teams = suggestTeams(demoRoster, {
    level: demoRoster.maxLevel, mode: 'balanced', colladIds: [], lockedIds: [],
  });
  assert.equal(teams.length, 3);
  for (const team of teams) {
    assert.equal(team.champions.length, demoRoster.maxLevel);
    assert.equal(trait(team, 'collad').count, 0);
    assert.equal(team.upgrade, null);
  }
});

test('rejects an over-capacity lock list and Collad-ineligible champions', () => {
  const match = { level: 1, mode: 'balanced', colladIds: [], lockedIds: ['aira', 'sena'] };
  assert.throws(() => suggestTeams(demoRoster, match), /Kiểm tra danh sách/);
  const roster = structuredClone(demoRoster);
  roster.champions.find(({ id }) => id === 'aira').colladEligible = false;
  assert.throws(() => suggestTeams(roster, { ...match, lockedIds: [], colladIds: ['aira'] }), /Kiểm tra danh sách/);
});

test('imports variable thresholds and rejects Collad in a fixed trait list', () => {
  const roster = structuredClone(demoRoster);
  roster.traits.find(({ id }) => id === 'collad').thresholds = [1, 4];
  const imported = parseRoster(roster);
  const [team] = suggestTeams(imported, {
    level: 1, mode: 'collad', colladIds: ['aira'], lockedIds: ['aira'],
  });
  assert.equal(trait(team, 'collad').reached, 1);
  assert.equal(trait(team, 'collad').next, 4);

  roster.champions[0].traits.push('collad');
  assert.throws(() => parseRoster(roster), /Collad được chọn trong từng trận/);
});
