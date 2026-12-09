import assert from 'node:assert/strict';
import test from 'node:test';
import bundledMeta from '../src/meta-snapshot.json' with { type: 'json' };
import { parseMeta } from '../src/meta.js';
import { adviseOpening, restoreOpening, roundTwoAugments } from '../src/opening.js';
import { set19Roster as roster } from '../src/set19-roster.js';

const meta = parseMeta(bundledMeta, roster);
const match = (settings) => ({ ...restoreOpening(roster), ...settings });
const owned = (...entries) => entries.map(([id, copies = 1]) => ({ id, copies }));

test('craft a physical item for a real upgraded holder, spend each component once and retain the remainder', () => {
  const { base } = adviseOpening(roster, match({
    components: ['sword', 'gloves', 'belt'],
    owned: owned(['kayn', 3], ['sett'], ['lillia'], ['kennen']),
  }), meta);
  assert.equal(base.items[0].gear.en, 'Infinity Edge');
  assert.equal(base.items[0].holder.id, 'kayn');
  assert.equal(base.items[0].holder.stars, 2);
  assert.deepEqual(base.drops, ['belt']);
  assert.equal(base.items.length, 1);
  assert.equal(base.slots, 4);
  assert.ok(base.directions.length);
  assert.ok(base.directions.every(({ build }) => !build.requiredAugments.length));
});

test('hold components if no suitable holder exists and do not assume duplicate components', () => {
  const settings = { owned: owned(['zoe']), components: ['sword', 'gloves'] };
  assert.equal(adviseOpening(roster, match(settings), meta).base.items.length, 0);
  assert.equal(adviseOpening(roster, match({ ...settings, components: ['rod'] }), meta).base.items.length, 0);
});

test('weigh the current frontline, a delayed reward and the existing copies for a hero augment', () => {
  const offered = ['axe-crescendo', 'world-tour', 'electrocharge'];
  const before = adviseOpening(roster, match({
    components: ['sword', 'gloves', 'belt'], owned: owned(['kayn', 3], ['ziggs', 3]), offered,
  }), meta);
  assert.equal(before.options[0].augment.id, 'electrocharge');
  assert.match(before.options[0].reasons.join(' '), /tuyến trước đang mỏng/);
  assert.equal(before.options.find(({ augment }) => augment.id === 'world-tour').items.length, before.base.items.length);

  const after = adviseOpening(roster, match({
    components: ['sword', 'gloves', 'belt'], owned: owned(['olaf', 2], ['kennen'], ['sett']), offered,
  }), meta);
  assert.equal(after.options[0].augment.id, 'axe-crescendo');
  assert.equal(after.options[0].units.find(({ id }) => id === 'olaf').stars, 2);
  assert.equal(after.options[0].units.find(({ id }) => id === 'olaf').role, 'carry');
});

test('grant crown rewards and only count a legal emblem if it opens a breakpoint', () => {
  const offered = ['heartsteel-crown'];
  const { options: [choice] } = adviseOpening(roster, match({
    owned: owned(['kayn'], ['sett'], ['kennen']), offered,
  }), meta);
  assert.ok(choice.units.some(({ id }) => id === 'k-sante'));
  assert.equal(choice.emblem.impact.before, 3);
  assert.equal(choice.emblem.impact.gain, 0);
  assert.equal(choice.traits.find(({ id }) => id === 'heartsteel').count, 3);
  const { options: [withFewer] } = adviseOpening(roster, match({ owned: owned(['sett'], ['kennen']), offered }), meta);
  assert.equal(withFewer.emblem.impact.reached, 3);
  assert.equal(withFewer.emblem.holder.id, 'kennen');
});

test('use the emblem holder’s actual star count and ask the player to reveal a random emblem', () => {
  const { base, options } = adviseOpening(roster, match({
    owned: owned(['kayn', 3], ['lillia', 1], ['kennen'], ['varus']),
    components: ['spatula', 'rod'], offered: ['the-trait-tree', 'trait-ladder'],
  }), meta);
  assert.equal(base.craftedEmblem.impact.reached, 3);
  assert.equal(base.craftedEmblem.impact.equipped, 2);
  assert.match(options.find(({ augment }) => augment.id === 'trait-ladder').reasons.join(' '), /2 tộc\/hệ thường/);
  assert.ok(options.every(({ bonusUnits }) => !bonusUnits.length));
});

test('exclude later offers, keep unknown timing visible, and ignore stale or malformed inputs', () => {
  const later = roster.augments.find(({ rounds }) => rounds?.length && !rounds.includes('2-1'));
  assert.ok(!roundTwoAugments(roster).includes(later));
  assert.ok(roundTwoAugments(roster).some(({ id }) => id === 'know-your-enemy'));
  assert.deepEqual(restoreOpening(roster, {
    level: 9, components: ['sword', 'bad'], owned: [{ id: 'kayn', copies: 99 }, { id: 'missing', copies: 1 }],
    offered: [later.id, 'axe-crescendo', 'axe-crescendo', 'electrocharge'],
  }), { level: 4, components: ['sword'], owned: owned(['kayn', 9]), offered: ['axe-crescendo', 'electrocharge'] });
});

test('offer several distinct, compatible meta directions from the expanded pool', async () => {
  const { default: supplements } = await import('../src/meta-supplement.json', { with: { type: 'json' } });
  const combined = parseMeta(bundledMeta, roster, supplements);
  const { base } = adviseOpening(roster, match({
    components: ['sword', 'gloves', 'belt'], owned: owned(['kayn', 3], ['sett'], ['kennen'], ['lillia']),
  }), combined);
  assert.equal(base.directions.length, 5);
  assert.ok(base.directions.some(({ build }) => build.origin === 'community'));
  assert.ok(base.directions.some(({ build }) => build.origin === 'euw'));
  assert.ok(base.directions.every(({ build, shared }) => !build.requiredAugments.length && shared.length));
  assert.equal(new Set(base.directions.map(({ build }) => [...build.champions].sort().join(','))).size, 5);
});
