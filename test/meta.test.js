import assert from 'node:assert/strict';
import test from 'node:test';
import { buildsForAugment, parseMeta } from '../src/meta.js';
import { boardColumns } from '../src/positioning.js';
import { suggestTeams } from '../src/planner.js';
import { isNonUniqueTrait } from '../src/roster.js';
import snapshot from '../src/meta-snapshot.json' with { type: 'json' };
import { set19Roster as roster } from '../src/set19-roster.js';

const getAugment = (id) => roster.augments.find((augment) => augment.id === id);
const meta = parseMeta(snapshot, roster);

test('read ranked Set 19 data and reject a source for a different set', () => {
  assert.ok(meta.comps.length >= 30);
  assert.match(meta.patch, /^19\./);
  assert.equal(parseMeta({ ...snapshot, euw: { season: 'set20', patch: '20.1' } }, roster), null);
});

test('hero augment builds contain the hero, with optional board filtering', () => {
  const builds = buildsForAugment(meta, roster, getAugment('axe-crescendo'));
  assert.ok(builds.length);
  assert.ok(builds.every(({ champions }) => champions.includes('olaf')));
  const size = builds[0].champions.length;
  assert.ok(buildsForAugment(meta, roster, getAugment('axe-crescendo'), size)
    .every(({ champions }) => champions.length === size));
});

test('overall meta samples are distinct from augment-specific evidence', () => {
  const augment = getAugment('cursed-crown');
  assert.ok(buildsForAugment(meta, roster, augment).every(({ augmentGames }) => augmentGames === undefined));
  const item = { ...snapshot.comps[0], augs: [{ a: augment.englishName, avg: 4, n: 100 }] };
  const measured = parseMeta({ ...snapshot, comps: [item] }, roster);
  assert.equal(buildsForAugment(measured, roster, augment)[0].augmentGames, 100);
});

test('separate Set 19 hero builds from ordinary boards with the same tank', () => {
  const annie = snapshot.comps.find(({ name }) => name === 'Ionic Spark Annie');
  const ordinary = { ...annie, name: 'Juggernaut Annie', avg: 4.6, stars: { Annie: 2 },
    items: { Annie: { i: ['Crownguard', 'Spirit Visage', "Warmog's Armor"] } }, pos: { Annie: [0, 3] } };
  const data = parseMeta({ ...snapshot, comps: [annie, ordinary] }, roster);
  const crown = getAugment('cursed-crown');
  const [tank] = buildsForAugment(data, roster, crown);
  assert.equal(tank.name, ordinary.name);
  assert.equal(tank.assessment.front[0].id, 'annie');

  const [build] = buildsForAugment(data, roster, getAugment('tibbers-i-can-t-see-the-stage'));
  assert.equal(build.name, annie.name);
  assert.deepEqual(build.requiredAugments.map(({ focusChampion }) => focusChampion), ['annie']);
  assert.equal(build.assessment.back[0].id, 'annie');
  assert.equal(build.assessment.front[0].id, 'tibbers');
  assert.equal(Math.floor(build.assessment.cells.indexOf('annie') / boardColumns), 3);
});

test('account for both combat roles, including a melee carry without a ranged carry', () => {
  const comp = (name, core, avg, carry = [], tank = []) => ({ name, core, avg, carry, tank, n: 5000 });
  const data = parseMeta({ ...snapshot, comps: [
    comp('Damage only', ['Ahri', 'Alune', 'Ashe', 'Draven', 'Jinx', 'Jhin'], 4, ['Ahri', 'Jhin']),
    comp('Tanks only', ['Taric', 'Garen', 'Leona', 'Zac', 'Shyvana', 'Swain'], 4, [], ['Zac', 'Swain']),
    comp('Balanced', ['Taric', 'Garen', 'Leona', 'Shyvana', 'Ahri', 'Jinx'], 4.15, ['Ahri', 'Jinx'], ['Garen', 'Shyvana']),
    comp('Melee carry', ['Taric', 'Garen', 'Leona', 'Shyvana', 'Viego', 'Jax'], 4.2, ['Viego'], ['Garen', 'Shyvana']),
  ] }, roster);
  const builds = buildsForAugment(data, roster, getAugment('cursed-crown'));
  assert.deepEqual(builds.slice(0, 2).map(({ name }) => name).sort(), ['Balanced', 'Melee carry']);
  const melee = builds.find(({ name }) => name === 'Melee carry');
  assert.equal(melee.assessment.back.length, 0);
  assert.equal(melee.assessment.close[0].id, 'viego');
});

test('filter by the selected hero, open slots, retained units and unlocks using the level-specific sample', () => {
  const augment = getAugment('axe-crescendo');
  const sample = snapshot.comps.find(({ name }) => name === 'Juggernaut Olaf');
  const data = parseMeta({ ...snapshot, comps: [sample] }, roster);
  const settings = { level: 7, augmentIds: [augment.id], lockedIds: ['olaf'], unlockedIds: [] };
  assert.deepEqual(buildsForAugment(data, roster, augment, 0, settings), []);
  const [build] = buildsForAugment(data, roster, augment, 0, { ...settings, unlockedIds: ['zac'] });
  assert.equal(build.level, 7);
  assert.equal(build.champions.length, 7);
  assert.equal(build.games, sample.opts[7][0].n);
  assert.equal(build.top4, undefined);
  assert.equal(build.assessment.back[0].id, 'olaf');
  assert.deepEqual(buildsForAugment(data, roster, augment, 0, { ...settings, lockedIds: ['ahri'], unlockedIds: ['zac'] }), []);
});

test('require Tibbers in an Annie caster lineup and honor the augment unlock', () => {
  const augment = getAugment('tibbers-i-can-t-see-the-stage');
  const annie = snapshot.comps.find(({ name }) => name === 'Ionic Spark Annie');
  const data = parseMeta({ ...snapshot, comps: [annie] }, roster);
  const settings = { level: 8, augmentIds: [augment.id], lockedIds: [], unlockedIds: ['gwen'] };
  const [build] = buildsForAugment(data, roster, augment, 0, settings);
  assert.ok(build.champions.includes('tibbers'));
  assert.deepEqual(build.missingUnlocks, []);
});

test('verify catalog tiers, localized effects and round-specific Blind Box variants', () => {
  const count = (tier) => roster.augments.filter((augment) => augment.tier === tier).length;
  assert.deepEqual(['silver', 'gold', 'prismatic'].map(count), [94, 149, 122]);
  assert.ok(roster.augments.every(({ description }) => description && !/<TFT|\{Augment\./i.test(description)));
  assert.ok(roster.emblemTraits.includes('prodigy'));
  assert.ok(!roster.augments.some(({ id }) => id.startsWith('pyramid-scheme-level-')));
  assert.equal(getAugment('tons-of-stats-gold').tier, 'gold');
  const blindBoxes = roster.augments.filter(({ englishName }) => englishName === 'Blind Box');
  assert.deepEqual(blindBoxes.map(({ rounds, description }) => [rounds[0], Number(description.match(/mất (\d+) vàng/)[1])]),
    [['2-1', 5], ['3-2', 8], ['4-2', 14]]);
});

test('Trait Ladder waits for its first emblem and builds with the revealed trait', () => {
  const ladder = getAugment('trait-ladder');
  assert.deepEqual(buildsForAugment(meta, roster, ladder), []);
  const choices = { [ladder.id]: ['prodigy'] };
  const builds = buildsForAugment(meta, roster, ladder, 0, undefined, choices);
  assert.ok(builds.length);
  assert.ok(builds.every(({ emblemHolders, ladder }) => emblemHolders.some(({ trait }) => trait === 'prodigy') && ladder === 2));
  assert.ok(builds[0].normalTraits >= 2);
  const settings = { level: 7, augmentIds: [ladder.id], colladIds: [], lockedIds: [], mode: 'balanced' };
  assert.throws(() => suggestTeams(roster, settings), /Chọn Ấn/);
  const [generated] = suggestTeams(roster, { ...settings, augmentEmblems: choices });
  assert.ok(generated.emblemHolders.some(({ trait }) => trait === 'prodigy'));
  const reached = new Set(generated.traits.filter(({ reached }) => reached).map(({ id }) => id));
  assert.ok(roster.traits.filter((trait) => reached.has(trait.id) && isNonUniqueTrait(trait)).length >= 2);
});

test('three-Emblem augments use all actual items, and We Stick Together respects its exclusions', () => {
  const tree = getAugment('the-trait-tree');
  assert.deepEqual(buildsForAugment(meta, roster, tree, 0, undefined, { [tree.id]: ['bodyguard', 'bodyguard'] }), []);
  const [build] = buildsForAugment(meta, roster, tree, 0, undefined, { [tree.id]: ['bodyguard', 'bodyguard', 'prodigy'] });
  assert.deepEqual(build.emblemHolders.map(({ trait }) => trait), ['bodyguard', 'bodyguard', 'prodigy']);
  assert.notEqual(build.emblemHolders[0].champion, build.emblemHolders[1].champion);
  const together = getAugment('we-stick-together');
  assert.deepEqual(buildsForAugment(meta, roster, together, 0, undefined, { [together.id]: ['bodyguard'] }), []);
});

test('merge live-ranked, EUW and community boards without inventing community statistics', async () => {
  const { default: supplements } = await import('../src/meta-supplement.json', { with: { type: 'json' } });
  const combined = parseMeta(snapshot, roster, supplements);
  assert.ok(combined.counts.ranked >= 40 && combined.counts.euw >= 25 && combined.counts.community >= 35);
  const open = getAugment('cursed-crown');
  const euw = buildsForAugment(combined, roster, open, 0, undefined, undefined, 'euw');
  assert.ok(euw.some(({ name, games }) => name === 'Jazz Smeech' && games >= 25));
  assert.ok(euw.every(({ origin, augmentGames }) => origin === 'euw' && augmentGames === undefined));
  const community = buildsForAugment(combined, roster, open, 0, undefined, undefined, 'community');
  assert.ok(community.length > 6);
  assert.ok(community.every(({ origin, tier, avg, top4, games, requiredAugments }) =>
    origin === 'community' && tier && avg === undefined && top4 === undefined && games === undefined && !requiredAugments.length));
  const hero = buildsForAugment(combined, roster, getAugment('tibbers-i-can-t-see-the-stage'), 0, undefined, undefined, 'community');
  assert.ok(hero.some(({ name, champions, requiredAugments }) =>
    name === 'Annie Anh Hùng' && champions.includes('tibbers') && requiredAugments[0].focusChampion === 'annie'));
  const baron = combined.comps.find(({ name }) => name === 'Malzahar Phi Thường');
  assert.equal(baron.slots, baron.champions.length + 1);
});

test('use the newest matching EUW data and ignore supplements from other patches', async () => {
  const { default: supplements } = await import('../src/meta-supplement.json', { with: { type: 'json' } });
  const live = { ...snapshot, euw: { ...supplements.euw, updated: '2026-12-10T10:00Z',
    comps: [{ ...supplements.euw.comps[0], name: 'Updated EUW roster' }] } };
  const combined = parseMeta(live, roster, supplements);
  assert.equal(combined.counts.euw, 1);
  assert.ok(combined.comps.some(({ name }) => name === 'Updated EUW roster'));
  const different = parseMeta({ ...snapshot, euw: { season: 'set19', patch: '19.2' } }, roster, supplements);
  assert.equal(different.counts.euw, 0);
  assert.equal(different.counts.community, 0);
});
