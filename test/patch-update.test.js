import assert from 'node:assert/strict';
import test from 'node:test';
import bundled from '../src/set19-patch.json' with { type: 'json' };
import art from '../src/game-trait-icons.json' with { type: 'json' };
import abilityData from '../src/set19-abilities.json' with { type: 'json' };
import traitData from '../src/set19-trait-details.json' with { type: 'json' };
import { set19Snapshot } from '../src/set19-roster.js';
import {
  checkPatch, comparePatches, parsePatchDataset, parsePatchManifest, readPatchCache, savePatchCache, shouldUpdatePatch,
} from '../src/patch-update.js';

const next = { patch: '19.2', updated: '2026-12-16T19:00:00Z', revision: 'a'.repeat(64) };
const manifest = { schema: 1, gamePatch: '19.2', notes: bundled.notes, dataset: next };
const payload = { schema: 1, set: 19, ...next, roster: { ...set19Snapshot, patch: next.patch },
  abilities: abilityData.champions, traits: Object.fromEntries(Object.entries(traitData.traits)
    .map(([id, trait]) => [id, { ...trait, styles: art.traits[id].styles }])) };

test('order TFT hotfixes numerically and reject bad or mismatched update payloads', async () => {
  assert.ok(comparePatches('19.1c', '19.1b') > 0);
  assert.ok(comparePatches('19.10', '19.2') > 0);
  assert.ok(!shouldUpdatePatch({ ...next, patch: '19.1b' }, bundled));
  assert.equal(parsePatchManifest({ ...manifest, notes: 'https://example.com/' }), null);
  assert.equal(parsePatchDataset({ ...payload, revision: 'b'.repeat(64) }, next), null);
  assert.ok(parsePatchDataset(payload, next).roster.champions.length >= 90);
  const fetched = [];
  const result = await checkPatch(bundled, async (url) => {
    fetched.push(url);
    return new Response(JSON.stringify(url.endsWith('/manifest.json') ? manifest : payload));
  });
  assert.equal(result.dataset.patch, '19.2');
  assert.equal(fetched.length, 2);
  assert.equal((await checkPatch(bundled, async (url) => new Response(JSON.stringify(
    url.endsWith('/manifest.json') ? manifest : { ...payload, patch: '19.1' },
  )))).retry, true);
});

test('retain the last installed dataset when Riot announces a patch still waiting on compatible data', () => {
  let saved;
  const storage = { getItem: () => saved, setItem: (_, content) => { saved = content; } };
  const newer = { patch: '19.3', updated: '2026-12-29T19:00:00Z', revision: 'b'.repeat(64) };
  savePatchCache(storage, { ...manifest, gamePatch: '19.3', dataset: newer }, parsePatchDataset(payload, next));
  const read = readPatchCache(storage, bundled);
  assert.equal(read.manifest.gamePatch, '19.3');
  assert.equal(read.dataset.patch, '19.2');
});
