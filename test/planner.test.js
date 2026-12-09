import assert from 'node:assert/strict';
import { test } from 'node:test';
import { demoCollad, demoRoster } from '../src/demo-roster.js';
import { emblemReferences, emblemUnitGear, lineupReferences, parseMeta } from '../src/meta.js';
import metaSnapshot from '../src/meta-snapshot.json' with { type: 'json' };
import { suggestTeams } from '../src/planner.js';
import { parseRoster } from '../src/roster.js';
import { set19Roster } from '../src/set19-roster.js';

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

test('imports variable thresholds and rejects duplicate traits', () => {
  const roster = structuredClone(demoRoster);
  roster.traits.find(({ id }) => id === 'collad').thresholds = [1, 4];
  const imported = parseRoster(roster);
  const [team] = suggestTeams(imported, {
    level: 1, mode: 'collad', colladIds: ['aira'], lockedIds: ['aira'],
  });
  assert.equal(trait(team, 'collad').reached, 1);
  assert.equal(trait(team, 'collad').next, 4);

  roster.champions[0].traits.push(roster.champions[0].traits[0]);
  assert.throws(() => parseRoster(roster), /không được lặp/);
});

test('Set 19 includes Sona as fixed Collab and retains both live milestones', () => {
  assert.equal(set19Roster.champions.length, 94);
  assert.equal(set19Roster.traits.length, 49);
  const sona = set19Roster.champions.find(({ id }) => id === 'sona');
  assert.equal(sona.cost, 7);
  assert.equal(sona.colladEligible, false);
  assert.deepEqual(set19Roster.traits.find(({ id }) => id === 'collad').thresholds, [3, 5]);

  const lockedIds = ['sona', 'elise', 'jinx'];
  const match = { level: 3, mode: 'collad', lockedIds, colladIds: ['elise', 'jinx'] };
  const [withSona] = suggestTeams(set19Roster, match);
  assert.equal(trait(withSona, 'collad').count, 3);
  assert.equal(trait(withSona, 'collad').reached, 3);

  const [withoutSona] = suggestTeams(set19Roster, { ...match, lockedIds: ['taric', 'elise', 'jinx'] });
  assert.equal(trait(withoutSona, 'collad').count, 2);
  assert.equal(trait(withoutSona, 'collad').reached, 0);
});

test('Set 19 retains K/DA milestones above the board size and distinguishes star counting', () => {
  const kda = set19Roster.traits.find(({ id }) => id === 'k-da');
  assert.equal(kda.countBy, 'stars');
  assert.deepEqual(kda.thresholds, [3, 5, 7, 10, 13, 15, 21]);
  const [team] = suggestTeams(set19Roster, {
    level: 3, mode: 'balanced', colladIds: [], lockedIds: ['lillia', 'neeko', 'gragas'],
  });
  assert.equal(trait(team, 'k-da').countBy, 'stars');
  assert.equal(trait(team, 'k-da').reached, 3);
});

test('unlockable champions only enter suggestions after being unlocked or kept', () => {
  const match = { level: 7, mode: 'balanced', colladIds: [], lockedIds: [] };
  const needsUnlock = new Set(set19Roster.champions.filter(({ unlockRequired }) => unlockRequired).map(({ id }) => id));
  const teams = suggestTeams(set19Roster, match);
  assert.equal(needsUnlock.size, 32);
  assert.equal(teams.length, 3);
  for (const team of teams) {
    assert.ok(team.champions.every((id) => !needsUnlock.has(id)));
    assert.ok(!needsUnlock.has(team.upgrade.champion));
  }

  const roster = parseRoster({
    name: 'Unlock test',
    maxLevel: 2,
    traits: [{ id: 'collad', name: 'Collab', thresholds: [2] }],
    champions: [
      { id: 'a', name: 'A', cost: 1, role: 'tank', traits: [] },
      { id: 'b', name: 'B', cost: 1, role: 'carry', traits: [], unlockRequired: true },
    ],
  });
  assert.throws(() => suggestTeams(roster, { ...match, level: 2 }), /Chưa đủ tướng khả dụng/);
  const [unlocked] = suggestTeams(roster, { ...match, level: 2, unlockedIds: ['b'] });
  const [held] = suggestTeams(roster, { ...match, level: 2, lockedIds: ['b'] });
  assert.deepEqual(unlocked.champions, ['a', 'b']);
  assert.deepEqual(held.champions, ['a', 'b']);
});

test('a team, its next-level upgrade, and locked choices cannot combine the two Akalis', () => {
  const match = {
    level: 5, mode: 'balanced', colladIds: [], lockedIds: ['akali'], unlockedIds: ['akali-td'],
  };
  const teams = suggestTeams(set19Roster, match);
  assert.equal(teams.length, 3);
  for (const team of teams) {
    assert.ok(!team.champions.includes('akali-td'));
    assert.notEqual(team.upgrade.champion, 'akali-td');
  }
  assert.throws(
    () => suggestTeams(set19Roster, { ...match, lockedIds: ['akali', 'akali-td'] }),
    /biến thể loại trừ nhau/,
  );
});

test('Cursed Crown expands the current and next-level board without changing the player level', () => {
  const match = { level: 2, mode: 'balanced', colladIds: [], lockedIds: ['elise', 'gnar', 'olaf'] };
  assert.throws(() => suggestTeams(set19Roster, match), /số tướng muốn giữ/);
  const teams = suggestTeams(set19Roster, { ...match, augmentIds: ['cursed-crown'] });
  assert.ok(teams.length);
  for (const team of teams) {
    assert.equal(team.champions.length, 4);
    assert.ok(match.lockedIds.every((id) => team.champions.includes(id)));
    assert.ok(team.upgrade && !team.champions.includes(team.upgrade.champion));
  }
});

test('known emblems raise a milestone only on legal holders and retain holders when adding a unit', () => {
  const [team] = suggestTeams(set19Roster, {
    level: 3, mode: 'balanced', colladIds: [], lockedIds: ['ezreal', 'sett', 'olaf'],
    augmentIds: ['heartsteel-crown', 'heartsteel-circlet'],
  });
  assert.deepEqual(team.emblemHolders, [{ champion: 'olaf', trait: 'heartsteel' }]);
  assert.equal(trait(team, 'heartsteel').count, 3);
  assert.ok(team.upgrade.emblemHolders.some(({ champion }) => champion === 'olaf'));

  const [allNative] = suggestTeams(set19Roster, {
    level: 2, mode: 'balanced', colladIds: [], lockedIds: ['ezreal', 'sett'],
    augmentIds: ['heartsteel-crown'],
  });
  assert.deepEqual(allNative.emblemHolders, []);
  assert.equal(trait(allNative, 'heartsteel').count, 2);
});

test('champion augments affect ranking without requiring or unlocking the unit', () => {
  const match = { level: 1, mode: 'balanced', colladIds: [], lockedIds: [] };
  const prior = suggestTeams(set19Roster, match);
  const [withAugment] = suggestTeams(set19Roster, { ...match, augmentIds: ['axe-crescendo'] });
  assert.deepEqual(withAugment.champions, ['olaf']);
  assert.notDeepEqual(prior, suggestTeams(set19Roster, { ...match, augmentIds: ['axe-crescendo'] }));
  assert.deepEqual(prior, suggestTeams(set19Roster, { ...match, augmentIds: ['component-buffet'] }));
});

test('augment selections reject unknown entries and a fourth augment', () => {
  const match = { level: 1, mode: 'balanced', colladIds: [], lockedIds: [] };
  assert.throws(() => suggestTeams(set19Roster, { ...match, augmentIds: ['missing'] }), /tối đa 3 lõi/);
  assert.throws(() => suggestTeams(set19Roster, {
    ...match, augmentIds: ['axe-crescendo', 'cursed-crown', 'heartsteel-crown', 'branching-out'],
  }), /tối đa 3 lõi/);
});

test('manual emblems can reach a milestone with separate holders or report unused copies', () => {
  const settings = {
    level: 3, mode: 'balanced', colladIds: [], lockedIds: ['ziggs', 'olaf', 'taric'],
    emblemIds: ['arcanist', 'arcanist'],
  };
  const [team] = suggestTeams(set19Roster, settings);
  assert.equal(trait(team, 'arcanist').count, 3);
  assert.deepEqual(team.emblemHolders.map(({ champion }) => champion).sort(), ['olaf', 'taric']);
  assert.deepEqual(team.unusedEmblems, []);

  const [limited] = suggestTeams(set19Roster, { ...settings, level: 1, lockedIds: ['ziggs'] });
  assert.deepEqual(limited.emblemHolders, []);
  assert.deepEqual(limited.unusedEmblems, ['arcanist', 'arcanist']);
  assert.throws(() => suggestTeams(set19Roster, { ...settings, emblemIds: ['collad'] }), /Ấn có trong dữ liệu/);
});

test('Collab prioritizes available selected champions while meta overlap breaks comparable ties', () => {
  const roster = parseRoster({
    name: 'Meta and Collab test', maxLevel: 3,
    traits: [{ id: 'collad', name: 'Collab', thresholds: [2, 3] }],
    champions: ['a', 'b', 'c', 'd'].map((id) => ({
      id, name: id, cost: 1, role: 'carry', traits: [],
    })),
  });
  const [team] = suggestTeams(roster, {
    level: 3, mode: 'collad', colladIds: ['a', 'b'], lockedIds: [],
    metaReferences: [{ name: 'Meta D', champions: ['a', 'b', 'd'], avg: 4, games: 1000 }],
  });
  assert.deepEqual(team.champions, ['a', 'b', 'd']);
  assert.equal(trait(team, 'collad').reached, 2);
  assert.deepEqual(team.metaReference, { name: 'Meta D', shared: 3, total: 3 });
});

const picturedCollab = ['lillia', 'illaoi', 'renata-glasc', 'briar', 'mel'];

test('the pictured level 7 match activates Collab even in Balanced mode', () => {
  const references = lineupReferences(parseMeta(metaSnapshot, set19Roster), picturedCollab);
  const match = {
    level: 7, colladIds: picturedCollab, lockedIds: [], ensureCollab: true, metaReferences: references,
  };
  for (const [mode, target] of [['balanced', 3], ['collad', 5]]) {
    const teams = suggestTeams(set19Roster, { ...match, mode });
    assert.equal(teams.length, 3);
    assert.ok(teams.every((team) => trait(team, 'collad').reached >= target));
  }
});

test('the Collab target respects locked slots and exclusive variants', () => {
  const match = {
    level: 3, mode: 'balanced', colladIds: picturedCollab, lockedIds: ['olaf'], ensureCollab: true,
  };
  const teams = suggestTeams(set19Roster, match);
  assert.equal(teams.length, 3);
  assert.ok(teams.every((team) => team.champions.includes('olaf') && trait(team, 'collad').count === 2));

  const variants = ['akali', 'akali-td'];
  const exclusive = suggestTeams(set19Roster, {
    ...match, colladIds: [...variants, 'renata-glasc'], lockedIds: ['akali-td'], unlockedIds: variants,
  });
  assert.ok(exclusive.length);
  assert.ok(exclusive.every((team) => !team.champions.includes('akali') && trait(team, 'collad').count === 2));
});

test('the Collab upgrade suggests the unit that can reach the next breakpoint', () => {
  const [team] = suggestTeams(set19Roster, {
    level: 4, mode: 'balanced', colladIds: picturedCollab, lockedIds: picturedCollab.slice(0, 4),
    ensureCollab: true,
  });
  assert.equal(team.upgrade.champion, 'mel');
  assert.ok(team.upgrade.traits.some(({ id, reached }) => id === 'collad' && reached === 5));
});

test('emblem builds reach the focused trait and give defensive emblems to legal tanks', () => {
  const meta = parseMeta(metaSnapshot, set19Roster);
  const champions = new Map(set19Roster.champions.map((unit) => [unit.id, unit]));
  const level = 7;
  for (const emblem of ['arcanist', 'bodyguard']) {
    const emblemIds = [emblem];
    const [team] = suggestTeams(set19Roster, {
      level, mode: 'balanced', colladIds: [], lockedIds: [], emblemIds,
      metaReferences: emblemReferences(meta, set19Roster, emblemIds, level, []),
      magicIds: [...meta.magic],
    });
    const members = team.champions.map((id) => champions.get(id));
    const [holder] = team.emblemHolders;
    const before = members.filter(({ traits }) => traits.includes(emblem)).length;
    assert.ok(trait(team, emblem).reached >= 4 && trait(team, emblem).reached > before);
    assert.equal(trait(team, emblem).count, before + 1);
    assert.equal(champions.get(holder.champion).role, emblem === 'arcanist' ? 'carry' : 'tank');
    assert.ok(members.filter(({ role }) => role === 'tank').length >= 2);
    assert.ok(members.filter(({ cost }) => cost > 4).length <= 1);
  }
});

test('prioritize Heartsteel breakpoints opened by the emblem and use a frontline holder', () => {
  const meta = parseMeta(metaSnapshot, set19Roster);
  const emblemIds = ['heartsteel'];
  const settings = { level: 7, mode: 'balanced', colladIds: [], lockedIds: ['kayn', 'sett', 'ezreal'], emblemIds,
    unitGear: emblemUnitGear(meta), magicIds: [...meta.magic], meleeIds: [...meta.melee],
    metaReferences: emblemReferences(meta, set19Roster, emblemIds, 7, []) };
  const teams = suggestTeams(set19Roster, settings);
  assert.ok(teams.length);
  for (const team of teams) {
    const [plan] = team.emblemPlan;
    assert.deepEqual([plan.native, plan.equipped, plan.before, plan.reached, plan.gain], [4, 1, 3, 5, 1]);
    const holder = set19Roster.champions.find(({ id }) => id === plan.carriers[0].champion);
    assert.equal(holder.role, 'tank');
    assert.ok(!holder.traits.includes('heartsteel'));
    assert.match(plan.carriers[0].reason, /giáp, kháng phép/);
    assert.ok(team.combat.frontline && team.combat.damage);
  }
});

test('report 3 native plus 1 Heartsteel emblem as staying at 3 and prioritize the next real breakpoint', () => {
  const [team] = suggestTeams(set19Roster, { level: 6, mode: 'balanced', colladIds: [], emblemIds: ['heartsteel'],
    lockedIds: ['kayn', 'sett', 'ezreal', 'jax', 'swain', 'briar'] });
  const [plan] = team.emblemPlan;
  assert.deepEqual([plan.native, plan.equipped, plan.reached, plan.next, plan.gain], [3, 1, 3, 5, 0]);
  assert.ok(team.upgrade.traits.some(({ id, reached }) => id === 'heartsteel' && reached === 5));
});

test('find 7 Heartsteel using two different holders or unlockable Heartsteel units', () => {
  const base = { level: 7, mode: 'balanced', colladIds: [], lockedIds: [] };
  const [two] = suggestTeams(set19Roster, { ...base, emblemIds: ['heartsteel', 'heartsteel'] });
  const [twoPlan] = two.emblemPlan;
  assert.deepEqual([twoPlan.native, twoPlan.equipped, twoPlan.reached], [5, 2, 7]);
  assert.equal(new Set(twoPlan.carriers.map(({ champion }) => champion)).size, 2);
  const [one] = suggestTeams(set19Roster, { ...base, level: 8, emblemIds: ['heartsteel'], unlockedIds: ['alune', 'aphelios'] });
  assert.deepEqual([one.emblemPlan[0].native, one.emblemPlan[0].reached], [6, 7]);
});
