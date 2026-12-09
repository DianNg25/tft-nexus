import { boardColumns, suggestPositions } from './positioning.js';
import { damageItemCount, defensiveGear } from './item-roles.js';
import { assessCombat, compatibleDamageGear } from './combat.js';

// These Set 19 augments change a tank's spell and combat role. Annie also uses Tibbers.
const heroForms = {
  'axe-crescendo': { melee: false },
  'bite-marks': { melee: true },
  'dancin-n-prancin': { melee: true },
  'he-s-electric': { melee: true },
  'lifeguard-on-duty': { melee: true },
  'punch-line': { melee: true },
  'tibbers-i-can-t-see-the-stage': { melee: false, partner: 'tibbers' },
};

export function heroAugmentForm(roster, id) {
  return roster.portraitSet === 'tft-set-19' && Object.hasOwn(heroForms, id) ? heroForms[id] : undefined;
}

export function heroAugmentUnlocks(roster, augments) {
  return roster.portraitSet === 'tft-set-19' && augments.some(({ id }) => id === 'tibbers-i-can-t-see-the-stage')
    ? ['tibbers'] : [];
}

export function heroDependencies(build, roster, champions) {
  if (roster.portraitSet !== 'tft-set-19') return [];
  return roster.augments.filter(({ id, focusChampion, name, englishName }) => {
    const form = heroAugmentForm(roster, id);
    if (!form || !build.champions.includes(focusChampion)) return false;
    const unit = champions.get(focusChampion);
    const namedLead = build.name.endsWith(` ${unit.name}`);
    const upgrades = build.stars.get(focusChampion) === 3;
    const row = build.positions.get(focusChampion)?.[0];
    const changedFormation = !form.melee && row >= 2;
    const damageGear = damageItemCount(build.gear.get(focusChampion) ?? []) >= 2;
    const measured = build.augments.some((entry) => entry.name === (englishName ?? name));
    // A tank slot alone is not evidence that the comp uses its hero augment.
    return namedLead && damageGear && (upgrades || changedFormation || measured);
  });
}

export function assessMetaBuild(build, members, meta, augments, roster) {
  const transformations = new Map();
  const melee = new Set(meta.melee);
  const positions = new Map(build.positions);
  const ids = new Set(members.map(({ id }) => id));
  if (roster.portraitSet === 'tft-set-19') {
    for (const { id, focusChampion } of augments) {
      const form = heroAugmentForm(roster, id);
      if (!form || !ids.has(focusChampion) || (form.partner && !ids.has(form.partner))) continue;
      transformations.set(focusChampion, form);
      if (form.melee) melee.add(focusChampion);
      else melee.delete(focusChampion);
      if (!form.melee && positions.get(focusChampion)?.[0] < 2) positions.delete(focusChampion);
    }
  }
  const formationUnits = members.map((unit) => transformations.has(unit.id) ? { ...unit, role: 'carry' } : unit);
  const formationTanks = build.tanks.filter((id) => !transformations.has(id));
  const cells = suggestPositions(formationUnits, { build: { ...build, tanks: formationTanks, positions }, melee, exactBuild: true });
  const items = new Map();
  const combatUnits = formationUnits.map((unit) => {
    const { id } = unit;
    const row = Math.floor(cells.indexOf(id) / boardColumns);
    const observedGear = build.gear.get(id);
    const gear = observedGear ?? meta.bestGear.get(id) ?? [];
    const transformed = transformations.has(id);
    const nativeTank = unit.role === 'tank' || meta.roles.get(id)?.includes('Tank');
    const role = transformed ? 'carry' : nativeTank || formationTanks.includes(id) ? 'tank' :
      unit.role === 'carry' || build.carries.includes(id) ? 'carry' : unit.role;
    const magic = transformed ? !['olaf', 'renekton'].includes(id) : meta.magic.has(id);
    const detail = { ...unit, role, magic, stars: build.stars.get(id) ?? 2, melee: melee.has(id),
      exposed: row < 2 && !melee.has(id), outOfFront: row >= 2 };
    const weight = observedGear ? 1 : 0.65;
    items.set(id, { damage: damageItemCount(gear.filter((item) => compatibleDamageGear(detail, item))) * weight,
      defense: gear.filter((item) => defensiveGear.has(item)).length * weight });
    return detail;
  });
  const review = assessCombat(combatUnits, { size: build.slots ?? members.length, items });
  const effectItems = new Set(members.flatMap(({ id }) => build.gear.get(id) ?? []));
  const utility = [
    { effect: 'Giảm hồi máu', items: ['Red Buff', 'Morellonomicon', 'Sunfire Cape'] },
    { effect: 'Giảm giáp', items: ['Last Whisper', 'Evenshroud'] },
    { effect: 'Giảm kháng phép', items: ['Ionic Spark', 'Void Staff'] },
  ].filter(({ items }) => items.some((name) => effectItems.has(name))).map(({ effect }) => effect);
  const { defenseRating, damageRating, rangedRating } = review.withItems;
  return { ...review, back: review.ranged, close: review.melee, defenseRating, damageRating, rangedRating,
    score: review.score + 0.08 * utility.length,
    utility, cells, formationUnits };
}
