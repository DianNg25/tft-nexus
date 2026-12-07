import { boardColumns, boardRows } from './positioning.js';

export const metaSource = 'https://raw.githubusercontent.com/clutch-ai1/claudeTFTmeloo/HEAD/docs/data.json';
export const metaProject = 'https://github.com/clutch-ai1/claudeTFTmeloo';
export const metaInterval = 15 * 60 * 1000;

function shortName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 96;
}

function itemNames(items) {
  return Array.isArray(items) ? items.filter(shortName).slice(0, 3) : [];
}

export function parseMeta(data, roster) {
  const patch = data?.euw?.patch;
  if (data?.euw?.season !== 'set19' || typeof patch !== 'string' ||
      !/^19\.\d+(?:\.\d+)?$/.test(patch) ||
      !Number.isFinite(Date.parse(data.updated)) || !Array.isArray(data.comps)) return null;

  const known = new Map(roster.champions.map((champion) => [champion.name, champion.id]));
  const bestGear = new Map();
  const melee = new Set();
  const magic = new Set();
  for (const unit of Array.isArray(data.units) ? data.units : []) {
    const id = known.get(unit?.n);
    const role = unit?.role?.raw;
    if (!id || typeof role !== 'string') continue;
    if (/Fighter|Assassin/.test(role)) melee.add(id);
    if (role.startsWith('Magic')) magic.add(id);
  }
  for (const [name, id] of known) {
    const items = itemNames(data.best?.[name]);
    if (items.length) bestGear.set(id, items);
  }
  const comps = [];
  for (const entry of data.comps.slice(0, 100)) {
    if (!shortName(entry?.name) || !Array.isArray(entry.core) ||
        entry.core.length < 1 || entry.core.length > roster.maxLevel ||
        !entry.core.every((name) => known.has(name)) ||
        !Number.isFinite(entry.avg) || entry.avg < 1 || entry.avg > 8 ||
        !Number.isInteger(entry.n) || entry.n < 100) continue;

    const champions = [...new Set(entry.core.map((name) => known.get(name)))];
    if (champions.length !== entry.core.length) continue;
    const teamIds = (names) => Array.isArray(names) ? names.filter((name) => entry.core.includes(name)).map((name) => known.get(name)) : [];
    const gear = new Map();
    const positions = new Map();
    for (const name of entry.core) {
      const items = itemNames(entry.items?.[name]?.i);
      if (items.length) gear.set(known.get(name), items);
      const pos = entry.pos?.[name];
      if (Array.isArray(pos) && pos.length === 2 && pos.every(Number.isInteger)) {
        const [row, column] = pos;
        if (row >= 0 && row < boardRows && column >= 0 && column < boardColumns) positions.set(known.get(name), pos);
      }
    }
    const augments = Array.isArray(entry.augs) ? entry.augs
      .filter((augment) => shortName(augment?.a) && Number.isInteger(augment.n) && augment.n >= 80)
      .slice(0, 30).map(({ a, n }) => ({ name: a, games: n })) : [];
    comps.push({ name: entry.name, champions, avg: entry.avg, games: entry.n,
      carries: teamIds(entry.carry), tanks: teamIds(entry.tank), gear, positions, augments });
  }
  return comps.length ? { patch, updated: data.updated, comps, bestGear, melee, magic } : null;
}

export function closestBuild(meta, championIds) {
  if (!meta) return undefined;
  const ids = new Set(championIds);
  const minimum = Math.max(3, Math.ceil(ids.size / 2));
  return meta.comps.map((comp) => ({ comp, shared: comp.champions.filter((id) => ids.has(id)).length }))
    .filter(({ shared }) => shared >= minimum)
    .sort((a, b) => b.shared - a.shared || a.comp.avg - b.comp.avg)[0]?.comp;
}

export function buildsForAugment(meta, roster, augment, boardSize = 0) {
  if (!meta) return [];
  const champions = new Map(roster.champions.map((champion) => [champion.id, champion]));
  const trait = augment.focusTrait ?? augment.emblem;
  const milestone = roster.traits.find(({ id }) => id === trait)?.thresholds[0] ?? 1;

  return meta.comps
    .filter((build) => !boardSize || build.champions.length === boardSize)
    .map((build) => {
      const members = build.champions.map((id) => champions.get(id));
      const measured = build.augments.find(({ name }) =>
        name === (augment.englishName ?? augment.name));
      const native = trait ? members.filter(({ traits }) => traits.includes(trait)).length : 0;
      const matchesTrait = native > 0 && native + Number(Boolean(augment.emblem)) >= milestone;
      const matchesHero = augment.focusChampion && build.champions.includes(augment.focusChampion);
      const costMatches = augment.focusCost ? members.filter(({ cost }) => cost === augment.focusCost).length : 0;
      const fit = (matchesHero ? 20 : 0) + (matchesTrait ? native + 5 : 0) + costMatches;
      return { ...build, fit, augmentGames: measured?.games };
    })
    .filter(({ fit, augmentGames }) => (!trait && !augment.focusChampion) || fit > 0 || augmentGames)
    .sort((a, b) => Number(Boolean(b.augmentGames)) - Number(Boolean(a.augmentGames)) ||
      b.fit - a.fit || a.avg - b.avg || b.games - a.games)
    .slice(0, 6);
}

export function lineupReferences(meta, collabIds) {
  if (!meta) return [];
  const collab = new Set(collabIds);
  return meta.comps
    .map(({ name, champions, avg, games }) => ({
      name, champions, avg, games,
      overlap: champions.filter((id) => collab.has(id)).length,
    }))
    .sort((a, b) => b.overlap - a.overlap || a.avg - b.avg || b.games - a.games)
    .slice(0, 24);
}

export function emblemReferences(meta, roster, emblemIds, level, unlockedIds) {
  if (!meta || !emblemIds.length) return [];
  const unlocked = new Set(unlockedIds);
  const traits = new Map(roster.traits.map((trait) => [trait.id, trait]));
  const available = new Map(roster.champions.filter(({ id, unlockRequired }) => !unlockRequired || unlocked.has(id))
    .map((champion) => [champion.id, champion]));
  const emblems = new Map();
  for (const id of emblemIds) emblems.set(id, (emblems.get(id) ?? 0) + 1);
  return meta.comps.map(({ name, champions, avg, games }) => {
    const members = champions.filter((id) => available.has(id));
    let fit = 0;
    for (const [id, quantity] of emblems) {
      const count = members.filter((champion) => available.get(champion).traits.includes(id)).length;
      const total = Math.min(level, count + Math.min(quantity, members.length - count));
      fit += traits.get(id).thresholds.filter((step) => step <= total).length;
    }
    return { name, champions: members, total: champions.length, avg, games, fit };
  }).filter(({ champions, fit }) => champions.length >= 2 && fit)
    .sort((a, b) => b.fit - a.fit || Math.abs(a.champions.length - level) - Math.abs(b.champions.length - level) ||
      a.avg - b.avg || b.games - a.games)
    .slice(0, 12);
}
