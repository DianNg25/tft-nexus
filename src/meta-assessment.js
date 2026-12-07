import { boardColumns, suggestPositions } from './positioning.js';
import { damageItemCount, defensiveGear } from './item-roles.js';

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
  const front = [];
  const back = [];
  const close = [];
  for (const unit of formationUnits) {
    const { id, role, cost } = unit;
    const row = Math.floor(cells.indexOf(id) / boardColumns);
    const observedGear = build.gear.get(id);
    const gear = observedGear ?? meta.bestGear.get(id) ?? [];
    const stars = build.stars.get(id) ?? 2;
    const power = 0.55 + cost * 0.12 + (stars - 2) * 0.26;
    const recordedCarry = build.carries.includes(id) || transformations.has(id);
    const recordedTank = formationTanks.includes(id);
    const nativeTank = meta.roles.get(id)?.includes('Tank') ?? role === 'tank';
    if (row < 2 && (recordedTank || (nativeTank && !transformations.has(id)))) {
      const items = gear.filter((item) => defensiveGear.has(item)).length;
      front.push({ id, items, power: power + items * (observedGear ? 0.29 : 0.15) + Number(recordedTank) * 0.15 });
    }
    if (recordedCarry || role === 'carry') {
      const items = damageItemCount(gear);
      const grade = power + items * (observedGear ? 0.36 : 0.19) + Number(recordedCarry) * 0.45 +
        Number(build.requiredAugments.some(({ focusChampion }) => focusChampion === id)) * 0.24;
      const target = melee.has(id) ? close : back;
      target.push({ id, power: grade * (target === back && row < 2 ? 0.55 : 1), exposed: target === back && row < 2 });
    }
  }
  for (const group of [front, back, close]) group.sort((a, b) => b.power - a.power);

  const depth = (group, weights) => weights.reduce((sum, weight, index) => sum + (group[index]?.power ?? 0) * weight, 0);
  const protection = depth(front, [1, 0.7, 0.38, 0.18]);
  const ranged = depth(back, [1, 0.58, 0.26]);
  const meleeDamage = depth(close, [1, 0.58, 0.26]);
  // Take the stronger damage plan and credit a secondary source without requiring a ranged carry.
  const damage = Math.max(ranged, meleeDamage * 0.96) + Math.min(ranged, meleeDamage) * 0.28;
  const sizeScale = Math.min(1, members.length / 8);
  const defenseRating = Math.min(1, protection / (3.1 * sizeScale));
  const damageRating = Math.min(1, damage / (2.8 * sizeScale));
  const effectItems = new Set(members.flatMap(({ id }) => build.gear.get(id) ?? []));
  const utility = [
    { effect: 'Giảm hồi máu', items: ['Red Buff', 'Morellonomicon', 'Sunfire Cape'] },
    { effect: 'Giảm giáp', items: ['Last Whisper', 'Evenshroud'] },
    { effect: 'Giảm kháng phép', items: ['Ionic Spark', 'Void Staff'] },
  ].filter(({ items }) => items.some((name) => effectItems.has(name))).map(({ effect }) => effect);
  const score = 1.5 * Math.min(damageRating, defenseRating) + 0.54 * damageRating + 0.54 * defenseRating + 0.07 * utility.length;
  return { front, back, close, defenseRating, rangedRating: Math.min(1, ranged / (2.8 * sizeScale)), damageRating, utility, score, cells,
    formationUnits, carries: [...back, ...close].sort((a, b) => b.power - a.power).slice(0, 2).map(({ id }) => id),
    tanks: front.slice(0, 2).map(({ id }) => id) };
}
