import assert from 'node:assert/strict';
import test from 'node:test';
import { recommendEquipment } from '../src/equipment.js';
import { closestBuild, parseMeta } from '../src/meta.js';
import { boardColumns, suggestPositions } from '../src/positioning.js';
import snapshot from '../src/meta-snapshot.json' with { type: 'json' };
import gameData from '../src/set19-game-data.json' with { type: 'json' };
import { set19Roster as roster } from '../src/set19-roster.js';
import { teamCode } from '../src/team-code.js';

test('encode Set 19 teams as ten v2 unit slots without losing units', () => {
  const expected = `023fc40f413${'000'.repeat(7)}TFTSet19`;
  assert.equal(teamCode(roster, ['ekko', 'kennen', 'lillia']), expected);
  const allIds = roster.champions.map(({ id }) => id);
  for (const id of allIds) {
    const entry = gameData.champions[id];
    assert.equal(parseInt(teamCode(roster, [id]).slice(2, 5), 16), entry.codeValue);
  }
  assert.equal(new Set(allIds.map((id) => gameData.champions[id].codeValue)).size, allIds.length);
  assert.equal(teamCode(roster, allIds.slice(0, 11)), null);
  assert.equal(teamCode(roster, ['ekko', 'missing']), null);
  assert.equal(teamCode(roster, ['ekko', 'ekko']), null);
  assert.equal(teamCode({}, ['ekko']), null);
});

test('use the meta carry and leave room for emblems on the same champion', () => {
  const items = ['Hand Of Justice', 'Jeweled Gauntlet', "Striker's Flail"];
  const raw = {
    core: ['Kennen', 'Leona', 'Senna'], carry: ['Kennen'], tank: ['Leona'], n: 1200,
    name: 'Bodyguard Kennen', avg: 4.2, items: { Kennen: { i: items } },
  };
  const meta = parseMeta({ ...snapshot, comps: [raw] }, roster);
  const [build] = meta.comps;
  const [carry, tank] = recommendEquipment(roster, {
    champions: build.champions, emblemHolders: [{ champion: 'kennen', trait: 'bodyguard' }],
  }, meta, build);
  assert.equal(carry.champion, 'kennen');
  assert.equal(carry.role, 'Chủ lực');
  assert.deepEqual(carry.items.map(({ en }) => en), items.slice(0, 2));
  assert.equal(tank.champion, 'leona');
  assert.ok(tank.items.every(({ name, icon }) => name && icon));
});

test('offer gear for generated teams using unit statistics without assuming free emblems', () => {
  const meta = parseMeta(snapshot, roster);
  const team = { champions: ['mel', 'illaoi'], emblemHolders: [] };
  const gear = recommendEquipment(roster, team, meta);
  assert.deepEqual(gear.map(({ champion }) => champion), team.champions);
  assert.ok(gear.every(({ items }) => items.length > 0 && items.every(({ en }) => !/ emblem$/i.test(en))));
});

test('the eight-unit emblem lineup uses Annie as a front-line tank instead of borrowing her damage setup', () => {
  const champions = ['elise', 'shyvana', 'katarina', 'briar', 'aurora', 'lux', 'mel', 'annie'];
  const meta = parseMeta(snapshot, roster);
  const reference = closestBuild(meta, champions);
  assert.deepEqual(reference.positions.get('annie'), [3, 6]);
  const units = champions.map((id) => roster.champions.find((champion) => champion.id === id));
  const cells = suggestPositions(units, { build: reference, melee: meta.melee });
  assert.equal(Math.floor(cells.indexOf('annie') / boardColumns), 0);
  const gear = recommendEquipment(roster, { champions }, meta);
  const annie = gear.find(({ champion }) => champion === 'annie');
  assert.equal(annie.role, 'Chống chịu');
  assert.deepEqual(annie.items.map(({ en }) => en), ['Crownguard', 'Gargoyle Stoneplate', 'Gargoyle Stoneplate']);
});
