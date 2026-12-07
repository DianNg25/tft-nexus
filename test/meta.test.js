import assert from 'node:assert/strict';
import test from 'node:test';
import { buildsForAugment, parseMeta } from '../src/meta.js';
import { boardColumns } from '../src/positioning.js';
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
  const data = parseMeta({ ...snapshot, comps: [snapshot.comps.find(({ name }) => name === 'Juggernaut Olaf')] }, roster);
  const settings = { level: 7, augmentIds: [augment.id], lockedIds: ['olaf'], unlockedIds: [] };
  assert.deepEqual(buildsForAugment(data, roster, augment, 0, settings), []);
  const [build] = buildsForAugment(data, roster, augment, 0, { ...settings, unlockedIds: ['zac'] });
  assert.equal(build.level, 7);
  assert.equal(build.champions.length, 7);
  assert.equal(build.games, 429);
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
