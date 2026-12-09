import { parseRoster } from './roster.js';

const feed = 'https://raw.githubusercontent.com/DianNg25/tft-nexus/tft-live-set19';
const cacheKey = 'tft-nexus-set19-patch-v1';
export const patchCheckInterval = 15 * 60 * 1000;

function patchParts(tag) {
  const match = typeof tag === 'string' && /^(\d{1,2})\.(\d{1,2})([a-z]?)$/.exec(tag);
  return match && match.slice(1, 4).map((part, index) => index === 2 ? part.charCodeAt(0) || 0 : Number(part));
}

export function comparePatches(left, right) {
  const a = patchParts(left);
  const b = patchParts(right);
  if (!a || !b) return null;
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

const validTime = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const supported = (patch) => Boolean(patchParts(patch)?.[0] === 19);
const validRevision = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export function officialPatchNotes(url) {
  try {
    const parsed = new URL(url);
    if (parsed.origin === 'https://teamfighttactics.leagueoflegends.com' && parsed.pathname.includes('/news/game-updates/')) return parsed.href;
  } catch {
    return undefined;
  }
}

export function parsePatchManifest(data) {
  if (data?.schema !== 1 || !patchParts(data.gamePatch) || !officialPatchNotes(data.notes)) return null;
  if (data.dataset && (!supported(data.dataset.patch) || !validTime(data.dataset.updated) ||
    !validRevision(data.dataset.revision) || comparePatches(data.dataset.patch, data.gamePatch) > 0)) return null;
  return data;
}

export function shouldUpdatePatch(candidate, current) {
  if (!candidate || !supported(candidate.patch)) return false;
  const order = comparePatches(candidate.patch, current.patch);
  return order > 0 || (order === 0 && candidate.revision !== current.revision &&
    Date.parse(candidate.updated) > Date.parse(current.updated));
}

function entriesAre(records, keys, validate) {
  return records && typeof records === 'object' && !Array.isArray(records) &&
    keys.every((id) => Object.hasOwn(records, id) && validate(records[id]));
}

const shortText = (value, limit) => typeof value === 'string' && value.length <= limit;
const validAbility = (ability) => ability && shortText(ability.name, 160) &&
  shortText(ability.description, 5000) && Array.isArray(ability.numbers) && ability.numbers.length <= 35 &&
  ability.numbers.every((row) => Array.isArray(row) && row.length > 0 && row.length <= 4 &&
    row.every((value) => shortText(value, 100))) && (ability.unlock === undefined || shortText(ability.unlock, 1000));
const traitStyles = new Set(['bronze', 'silver', 'gold', 'chromatic', 'prismatic', 'unique']);

export function parsePatchDataset(payload, expected) {
  if (payload?.schema !== 1 || payload.set !== 19 || payload.patch !== expected.patch ||
    payload.updated !== expected.updated || payload.revision !== expected.revision) return null;
  try {
    const roster = parseRoster(payload.roster);
    if (roster.portraitSet !== 'tft-set-19' || roster.champions.length < 80 || roster.augments.length < 200 ||
      !entriesAre(payload.abilities, roster.champions.map(({ id }) => id), validAbility)) return null;
    for (const { id, thresholds } of roster.traits) {
      if (!Object.hasOwn(payload.traits ?? {}, id)) return null;
      const entry = payload.traits[id];
      if (!entry || !shortText(entry.description, 5000) || !entry.levels ||
        !entriesAre(entry.styles, thresholds, (style) => traitStyles.has(style)) ||
        !Object.entries(entry.levels).every(([step, text]) => thresholds.includes(Number(step)) && shortText(text, 3000))) return null;
    }
    return { ...payload, snapshot: payload.roster, roster };
  } catch {
    return null;
  }
}

export function readPatchCache(storage, baseline) {
  try {
    const cached = JSON.parse(storage.getItem(cacheKey));
    const manifest = parsePatchManifest(cached?.manifest);
    if (!manifest || comparePatches(manifest.gamePatch, baseline.patch) < 0) return {};
    const { payload } = cached;
    const dataset = payload && shouldUpdatePatch(payload, baseline) && validTime(payload.updated) &&
      validRevision(payload.revision) && comparePatches(payload.patch, manifest.gamePatch) <= 0
      ? parsePatchDataset(payload, payload) : null;
    return { manifest, dataset };
  } catch {
    return {};
  }
}

export function savePatchCache(storage, manifest, dataset) {
  try {
    const payload = dataset?.schema === 1
      ? { schema: dataset.schema, set: dataset.set, patch: dataset.patch, updated: dataset.updated, revision: dataset.revision,
        roster: dataset.snapshot, abilities: dataset.abilities, traits: dataset.traits }
      : null;
    storage.setItem(cacheKey, JSON.stringify({ manifest, payload }));
  } catch {
    // The current app session can still use the validated data.
  }
}

async function downloadPatch(url, limit, fetchData) {
  const response = await fetchData(url, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Nguồn dữ liệu mùa đang tạm gián đoạn.');
  const body = await response.text();
  if (body.length > limit) throw new Error('Tệp cập nhật vượt quá kích thước hỗ trợ.');
  return JSON.parse(body);
}

export async function checkPatch(current, fetchData = fetch) {
  const manifest = parsePatchManifest(await downloadPatch(`${feed}/manifest.json`, 8192, fetchData));
  if (!manifest) throw new Error('Thông tin bản cập nhật chưa hợp lệ.');
  if (!shouldUpdatePatch(manifest.dataset, current)) return { manifest, dataset: null };
  try {
    const raw = await downloadPatch(`${feed}/data.json?revision=${manifest.dataset.revision}`, 768 * 1024, fetchData);
    const dataset = parsePatchDataset(raw, manifest.dataset);
    if (!dataset) throw new Error('Dữ liệu mùa chưa khớp với bản cập nhật.');
    return { manifest, dataset };
  } catch {
    return { manifest, dataset: null, retry: true };
  }
}
