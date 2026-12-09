import { boardColumns, boardRows } from './positioning.js';
import { assessMetaBuild, heroAugmentForm, heroAugmentUnlocks, heroDependencies } from './meta-assessment.js';
import { bonusSlots, resolveAugmentEmblems, resolveAugments, traitLadderTarget } from './augments.js';
import { isNonUniqueTrait, traitProgress } from './roster.js';
import { emblemImpact } from './emblem-planning.js';
import { damageItemCount, defensiveGear } from './item-roles.js';
import { compatibleDamageGear } from './combat.js';

export const metaSource = 'https://raw.githubusercontent.com/clutch-ai1/claudeTFTmeloo/HEAD/docs/data.json';
export const metaProject = 'https://github.com/clutch-ai1/claudeTFTmeloo';
export const metaInterval = 15 * 60 * 1000;
export const metaOrigins = {
  ranked: { name: 'Xếp hạng', href: metaProject },
  euw: { name: 'Cao Thủ+ EU Tây', href: metaProject },
  community: { name: 'Bài cộng đồng Việt', href: 'https://github.com/dinhquangminh628/doi-hinh-tft-set-19' },
};

function shortName(name) {
  return typeof name === 'string' && name.length > 0 && name.length <= 96;
}

function itemNames(items) {
  return Array.isArray(items) ? items.filter(shortName).slice(0, 3) : [];
}

const validAverage = (avg) => Number.isFinite(avg) && avg >= 1 && avg <= 8;
const validSample = (games) => Number.isInteger(games) && games >= 100;
const nonnegativeMetric = (value) => value ?? 0;
const communityTiers = ['S', 'A', 'B', 'C', 'D'];

export function metaQuality(build) {
  if (build.origin === 'community') return (2 - communityTiers.indexOf(build.tier)) * 0.18;
  if (build.origin === 'euw') return (4.5 - build.avg) * (build.games / (build.games + 120));
  return 4.5 - build.avg;
}

export function parseMeta(data, roster, supplemental) {
  const patch = data?.euw?.patch;
  if (data?.euw?.season !== 'set19' || typeof patch !== 'string' ||
      !/^19\.\d+(?:\.\d+)?[a-z]?$/.test(patch) ||
      !Number.isFinite(Date.parse(data.updated)) || !Array.isArray(data.comps)) return null;

  const known = new Map(roster.champions.map((champion) => [champion.name, champion.id]));
  const byId = new Map(roster.champions.map((champion) => [champion.id, champion]));
  const bestGear = new Map();
  const melee = new Set();
  const magic = new Set();
  const roles = new Map();
  for (const unit of Array.isArray(data.units) ? data.units : []) {
    const id = known.get(unit?.n);
    const role = unit?.role?.raw;
    if (!id || typeof role !== 'string') continue;
    if (/Fighter|Assassin/.test(role)) melee.add(id);
    if (role.startsWith('Magic')) magic.add(id);
    roles.set(id, role);
  }
  for (const [name, id] of known) {
    const items = itemNames(data.best?.[name]);
    if (items.length) bestGear.set(id, items);
  }
  function lineup(names) {
    if (!Array.isArray(names) || names.length < 1 || names.length > roster.maxLevel || !names.every((name) => known.has(name))) return null;
    const ids = names.map((name) => known.get(name));
    return legalLineup(ids) ? ids : null;
  }
  function slotsFor(ids) {
    return ids.length + Number(ids.includes('baron-nashor'));
  }
  function legalLineup(ids) {
    if (!ids.length || slotsFor(ids) > roster.maxLevel || !ids.every((id) => byId.has(id))) return false;
    const slots = new Set(ids.map((id) => byId.get(id).exclusiveGroup ?? id));
    return slots.size === ids.length;
  }

  function observed(entry, origin) {
    const enoughGames = origin === 'ranked' ? validSample(entry?.n) : Number.isInteger(entry?.n) && entry.n >= 25;
    if (!shortName(entry?.name) || !validAverage(entry.avg) || !enoughGames) return null;
    const champions = lineup(origin === 'ranked' ? entry.core : entry.final);
    if (!champions) return null;

    const teamIds = (names) => Array.isArray(names) ? [...new Set(names.filter((name) => known.has(name)).map((name) => known.get(name)))] : [];
    const gear = new Map();
    const positions = new Map();
    const stars = new Map();
    for (const [name, id] of known) {
      const items = itemNames(entry.items?.[name]?.i);
      if (items.length) gear.set(id, items);
      const star = entry.stars?.[name];
      if (Number.isInteger(star) && star >= 1 && star <= 4) stars.set(id, star);
      const pos = entry.pos?.[name];
      if (Array.isArray(pos) && pos.length === 2 && pos.every(Number.isInteger)) {
        const [row, column] = pos;
        if (row >= 0 && row < boardRows && column >= 0 && column < boardColumns) positions.set(id, pos);
      }
    }
    const augments = Array.isArray(entry.augs) ? entry.augs
      .filter((augment) => shortName(augment?.a) && Number.isInteger(augment.n) && augment.n >= 80)
      .slice(0, 30).map(({ a, n, avg }) => ({ name: a, games: n, avg: validAverage(avg) ? avg : undefined })) : [];
    const variants = [];
    for (let level = 1; level <= roster.maxLevel; level++) {
      const options = origin === 'ranked' ? entry.opts?.[level] : undefined;
      if (!Array.isArray(options)) continue;
      for (const option of options.slice(0, 3)) {
        const members = lineup(option?.u);
        if (members && validAverage(option.avg) && validSample(option.n)) {
          variants.push({ champions: members, slots: slotsFor(members), avg: option.avg, games: option.n, level });
        }
      }
    }
    const top4 = Number.isFinite(entry.top4) && entry.top4 >= 0 && entry.top4 <= 1 ? entry.top4 : undefined;
    const build = { name: entry.name, origin, champions, slots: slotsFor(champions), avg: entry.avg, top4, games: entry.n,
      carries: teamIds(entry.carry), tanks: teamIds(entry.tank), gear, positions, stars, augments, variants };
    build.requiredAugments = heroDependencies(build, roster, byId);
    return build;
  }
  const ranked = data.comps.slice(0, 100).map((entry) => observed(entry, 'ranked')).filter(Boolean);
  const euwSource = [data.euw, supplemental?.euw]
    .filter((entry) => entry?.season === 'set19' && entry.patch === patch && Array.isArray(entry.comps) && Number.isFinite(Date.parse(entry.updated)))
    .sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated))[0];
  const euw = (euwSource?.comps ?? []).slice(0, 100).map((entry) => observed(entry, 'euw')).filter(Boolean);
  const guide = supplemental?.community;
  const community = (guide?.patch === patch && Number.isFinite(Date.parse(guide.updated)) && Array.isArray(guide.comps) ? guide.comps : [])
    .slice(0, 100).flatMap((entry) => {
      if (!shortName(entry?.name) || !communityTiers.includes(entry.tier) ||
          !Array.isArray(entry.champions) || !legalLineup(entry.champions)) return [];
      const champions = entry.champions;
      const required = entry.required && roster.augments.find(({ id, focusChampion }) => id === entry.required &&
        champions.includes(focusChampion));
      const partner = required && heroAugmentForm(roster, required.id)?.partner;
      if ((entry.required && !required) || (partner && !champions.includes(partner))) return [];
      const members = champions.map((id) => byId.get(id)).sort((a, b) => b.cost - a.cost);
      const carries = champions.includes(entry.lead) ? [entry.lead] :
        members.filter(({ role }) => role === 'carry').slice(0, 1).map(({ id }) => id);
      const tanks = members.filter(({ role, id }) => role === 'tank' && !carries.includes(id)).slice(0, 2).map(({ id }) => id);
      return [{ name: entry.name, origin: 'community', tier: entry.tier, champions, slots: slotsFor(champions), carries, tanks,
        requiredAugments: required ? [required] : [], gear: new Map(), positions: new Map(), stars: new Map(), augments: [], variants: [] }];
    });
  const comps = [...ranked, ...euw, ...community];
  const counts = { ranked: ranked.length, euw: euw.length, community: community.length };
  return comps.length ? { patch, updated: data.updated, comps, counts, bestGear, melee, magic, roles } : null;
}

export function closestBuild(meta, championIds) {
  if (!meta) return undefined;
  const ids = new Set(championIds);
  const minimum = Math.max(3, Math.ceil(ids.size / 2));
  return meta.comps.map((comp) => ({ comp, shared: comp.champions.filter((id) => ids.has(id)).length }))
    .filter(({ shared }) => shared >= minimum)
    .sort((a, b) => b.shared - a.shared || metaQuality(b.comp) - metaQuality(a.comp))[0]?.comp;
}

export function buildsForAugment(meta, roster, augment, boardSize = 0, match, choices = match?.augmentEmblems, origin = 'all') {
  if (!meta) return [];
  const champions = new Map(roster.champions.map((champion) => [champion.id, champion]));
  const active = resolveAugments(roster, [...new Set([...(match?.augmentIds ?? []), augment.id])]);
  const revealed = resolveAugmentEmblems(roster, active, choices);
  if (revealed.missing.length) return [];
  const emblems = [...revealed.emblems, ...active.flatMap(({ emblem }) => emblem ? [emblem] : [])];
  const selectedTraits = new Set(emblems);
  const ladder = traitLadderTarget(roster, active);
  const activeIds = new Set(active.map(({ id }) => id));
  const unlocked = new Set([...(match?.unlockedIds ?? []), ...(match?.lockedIds ?? []), ...heroAugmentUnlocks(roster, active)]);
  const size = match ? match.level + bonusSlots(active) : boardSize;
  const trait = augment.focusTrait ?? augment.emblem;
  const milestone = roster.traits.find(({ id }) => id === trait)?.thresholds[0] ?? 1;
  const hero = heroAugmentForm(roster, augment.id);
  const sourceName = augment.englishName ?? augment.name;
  const sameNameVariants = roster.augments.filter((entry) => (entry.englishName ?? entry.name) === sourceName).length > 1;

  const ranked = meta.comps
    .filter((entry) => (origin === 'all' || entry.origin === origin) &&
      entry.requiredAugments.every(({ id }) => activeIds.has(id)))
    .flatMap((build) => [build, ...(size ? build.variants.filter(({ level }) => !match || level === match.level)
      .map((option) => ({ ...build, ...option, top4: undefined })) : [])])
    .filter((build) => (!size || (build.slots ?? build.champions.length) === size) &&
      (!augment.focusChampion || build.champions.includes(augment.focusChampion)) &&
      build.requiredAugments.every((required) => {
        const partner = heroAugmentForm(roster, required.id)?.partner;
        return build.champions.includes(required.focusChampion) && (!partner || build.champions.includes(partner));
      }) && (!hero?.partner || build.champions.includes(hero.partner)) &&
      (!match || (match.lockedIds.every((id) => build.champions.includes(id)) &&
        build.champions.every((id) => !champions.get(id).unlockRequired || unlocked.has(id)))))
    .map((build) => {
      const members = build.champions.map((id) => champions.get(id));
      const measured = !build.level && !sameNameVariants && build.augments.find(({ name }) => name === sourceName);
      const native = trait ? members.filter(({ traits }) => traits.includes(trait)).length : 0;
      const matchesTrait = native > 0 && native + Number(Boolean(augment.emblem) && native < members.length) >= milestone;
      const matchesHero = augment.focusChampion && build.champions.includes(augment.focusChampion);
      const costMatches = augment.focusCost ? members.filter(({ cost }) => cost === augment.focusCost).length : 0;
      const sameHeroPlan = build.requiredAugments.some(({ id }) => id === augment.id);
      if (hero && !sameHeroPlan && !measured) return null;
      const fit = (sameHeroPlan ? 6 : matchesHero ? 1 : 0) + (matchesTrait ? Math.min(native, 6) * 0.36 + 1 : 0) + costMatches * 0.2;
      if ((trait || augment.focusChampion) && !fit && !measured) return null;
      const assessment = assessMetaBuild(build, members, meta, active, roster);
      const emblemHolders = [];
      const nativeCounts = new Map();
      for (const member of members) {
        for (const id of member.traits) nativeCounts.set(id, (nativeCounts.get(id) ?? 0) + 1);
      }
      for (const id of emblems) {
        const holders = members.filter((member) => !member.traits.includes(id) &&
          !emblemHolders.some(({ champion, trait }) => champion === member.id && trait === id) &&
          emblemHolders.filter(({ champion }) => champion === member.id).length < 3);
        const holder = holders.find(({ id }) => !assessment.carries.includes(id) && !assessment.tanks.includes(id)) ?? holders[0];
        if (!holder) {
          if (revealed.emblems.length) return null;
          continue;
        }
        emblemHolders.push({ champion: holder.id, trait: id });
      }
      let synergies = 0;
      let emblemGains = 0;
      let normalTraits = 0;
      const traits = roster.traits.map((entry) => {
        const { id, thresholds, countBy } = entry;
        const nativeCount = countBy === 'stars'
          ? members.filter(({ traits }) => traits.includes(id)).reduce((sum, member) => sum + (build.stars.get(member.id) ?? 1), 0)
          : nativeCounts.get(id) ?? 0;
        const extra = emblemHolders.filter(({ trait }) => trait === id)
          .reduce((sum, { champion }) => sum + (countBy === 'stars' ? build.stars.get(champion) ?? 1 : 1), 0);
        const count = nativeCount + extra;
        const reached = thresholds.filter((step) => step <= count).length;
        synergies += reached;
        if (selectedTraits.has(id)) emblemGains += reached - thresholds.filter((step) => step <= nativeCount).length;
        if (ladder && reached && isNonUniqueTrait(entry)) normalTraits++;
        return traitProgress(entry, count);
      });
      const games = Math.min(measured?.games ?? 0, nonnegativeMetric(build.games));
      const evidence = Math.min(0.7, games / 500);
      const avg = measured?.avg !== undefined ? build.avg + (measured.avg - build.avg) * games / (games + 240) : build.avg;
      const sample = Math.min(1, Math.log10(build.games ?? 1) / 5);
      const strength = build.origin === 'ranked' ? (4.5 - avg) * (1.2 + sample) : metaQuality(build);
      const top4Weight = build.origin === 'ranked' ? 1.6 : (build.games ?? 0) / ((build.games ?? 0) + 120);
      const missingUnlocks = members.filter(({ id, unlockRequired }) => unlockRequired && !unlocked.has(id)).map(({ id }) => id);
      const cost = members.reduce((sum, { cost }) => sum + cost, 0);
      const ladderScore = ladder ? 0.55 * normalTraits - 1.5 * Math.max(0, ladder - normalTraits) : 0;
      const score = fit + assessment.score * 1.28 + evidence * 0.7 + strength * 0.78 + emblemGains * 1.6 + ladderScore +
        (build.top4 === undefined ? 0 : (build.top4 - 0.5) * top4Weight * 0.78) + Math.min(7, synergies) * 0.10 -
        missingUnlocks.length * 0.24 - (match ? Math.max(0, cost - size * 3) * 0.06 : 0);
      return { ...build, fit, assessment, traits, emblemHolders, emblemGains, ladder, normalTraits, missingUnlocks, cost, score, augmentGames: measured?.games };
    })
    .filter(Boolean)
    .sort((a, b) => b.score - a.score || nonnegativeMetric(b.games) - nonnegativeMetric(a.games));
  const seen = new Set();
  return ranked.filter(({ champions }) => {
    const key = [...champions].sort().join(',');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 12);
}

export function lineupReferences(meta, collabIds) {
  if (!meta) return [];
  const collab = new Set(collabIds);
  return meta.comps.filter(({ requiredAugments }) => !requiredAugments.length)
    .map(({ name, champions, avg, games, origin, tier }) => ({
      name, champions, avg, games, origin, tier,
      overlap: champions.filter((id) => collab.has(id)).length,
    }))
    .sort((a, b) => b.overlap - a.overlap || metaQuality(b) - metaQuality(a) ||
      nonnegativeMetric(b.games) - nonnegativeMetric(a.games))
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
  return meta.comps.filter(({ requiredAugments }) => !requiredAugments.length)
    .flatMap((entry) => [entry, ...entry.variants.filter((option) => option.level === level).map((option) => ({ ...entry, ...option }))])
    .map(({ name, champions, avg, games, origin, tier }) => {
      const members = champions.filter((id) => available.has(id));
      let fit = 0;
      const seats = Math.min(members.length, level);
      for (const [id, quantity] of emblems) {
        const count = members.filter((champion) => available.get(champion).traits.includes(id)).length;
        const minimum = Math.max(0, seats - (members.length - count));
        let best = 0;
        for (let native = minimum; native <= Math.min(seats, count); native++) {
          const { gain, tier } = emblemImpact(traits.get(id).thresholds, native, Math.min(quantity, seats - native));
          if (gain) best = Math.max(best, gain * 3 + tier);
        }
        fit += best;
      }
      return { name, champions: members, total: champions.length, avg, games, origin, tier, fit };
    }).filter(({ champions, fit }) => champions.length >= 2 && fit)
    .sort((a, b) => b.fit - a.fit || Math.abs(a.champions.length - level) - Math.abs(b.champions.length - level) ||
      metaQuality(b) - metaQuality(a) || nonnegativeMetric(b.games) - nonnegativeMetric(a.games))
    .slice(0, 12);
}

export function emblemUnitGear(meta) {
  if (!meta) return [];
  const ids = new Set([...meta.roles.keys(), ...meta.bestGear.keys()]);
  return [...ids].map((id) => {
    const items = meta.bestGear.get(id) ?? [];
    return { id, damageItems: damageItemCount(items.filter((item) => compatibleDamageGear({ magic: meta.magic.has(id) }, item))),
      caster: Boolean(meta.roles.get(id)?.includes('Caster')),
      tankItems: items.filter((item) => defensiveGear.has(item)).length };
  });
}
