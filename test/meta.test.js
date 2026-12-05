import assert from 'node:assert/strict';
import test from 'node:test';
import { buildsForAugment, parseMeta } from '../src/meta.js';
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
