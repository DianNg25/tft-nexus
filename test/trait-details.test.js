import assert from 'node:assert/strict';
import test from 'node:test';
import { set19Roster } from '../src/set19-roster.js';
import traitDetails from '../src/set19-trait-details.json' with { type: 'json' };
import traitArt from '../src/game-trait-icons.json' with { type: 'json' };

const { traits } = traitDetails;

test('Set 19 trait tooltips cover the roster with resolved descriptions and valid breakpoints', () => {
  assert.equal(Object.keys(traits).length, set19Roster.traits.length);
  for (const { id, thresholds } of set19Roster.traits) {
    const { description, levels } = traits[id];
    const effects = Object.values(levels);
    assert.ok(description || effects.length, id);
    for (const step of Object.keys(levels)) assert.ok(thresholds.includes(Number(step)), id);
    for (const copy of [description, ...effects]) assert.doesNotMatch(copy, /<[^>]+>|@[\w.:*/+-]+@/u, id);
  }
  assert.match(traits.heartsteel.levels[5], /Bias thứ 2/);
  assert.match(traits.arcanist.levels[2], /25% Sức Mạnh Phép Thuật cho Pháp Sư/);
  assert.match(traits['true-damage'].levels[3], /Mặt A[\s\S]*Mặt B/);
});

test('retain real tier styles for every Set 19 threshold', () => {
  for (const { id, thresholds } of set19Roster.traits) {
    assert.deepEqual(Object.keys(traitArt.traits[id].styles).map(Number), thresholds, id);
  }
  assert.equal(traitArt.traits['beach-pop'].styles[1], 'bronze');
  assert.equal(traitArt.traits['ionic-spark'].styles[7], 'chromatic');
  assert.equal(traitArt.traits['ionic-spark'].styles[10], 'prismatic');
  assert.equal(traitArt.traits['k-da'].styles[21], 'prismatic');
  assert.equal(traitArt.traits.heartsteel.styles[7], 'prismatic');
  assert.equal(traitArt.traits['true-damage'].styles[5], 'prismatic');
});
