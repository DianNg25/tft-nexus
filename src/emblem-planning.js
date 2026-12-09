export function emblemImpact(thresholds, native, equipped) {
  const before = thresholds.findLastIndex((step) => step <= native);
  const after = thresholds.findLastIndex((step) => step <= native + equipped);
  return { native, equipped, before: thresholds[before] ?? 0, reached: thresholds[after] ?? 0,
    next: thresholds[after + 1] ?? null, gain: after - before, tier: after + 1 };
}

const emblemRoles = new Map(Object.entries({
  arcanist: 'magic', 'beach-pop': 'caster', bodyguard: 'tank', classical: 'caster',
  frontman: 'tank', heartsteel: 'tank', hitmaker: 'carry', jazz: 'carry', juggernaut: 'tank',
  manager: 'support', pentakill: 'carry', prodigy: 'caster', renegade: 'carry', rock: 'carry',
  slayer: 'carry', swiftstriker: 'carry', 'true-damage': 'carry', trickshot: 'carry',
}));

export function emblemRole(id) {
  const role = emblemRoles.get(id);
  return role === 'magic' ? 'carry' : role;
}

export function carrierFit(trait, unit, usedSlots) {
  const target = emblemRoles.get(trait);
  const role = emblemRole(trait);
  const bonus = role === unit.role || (target === 'caster' && unit.caster) ? 6 : target === 'support' && unit.role === 'tank' ? 1 : 0;
  const magic = target === 'magic' && unit.role === 'carry' && unit.magic ? 3 : 0;
  const melee = trait === 'slayer' && unit.role === 'carry' && unit.melee ? 0.75 : 0;
  const protection = role === 'tank' ? unit.tankItems * 0.28 : 0;
  const damage = role === 'carry' ? unit.damageItems * 0.28 : 0;
  const important = role !== unit.role && unit.role === 'carry' && !(target === 'caster' && unit.caster) ? 2.5 : 0;
  return bonus + magic + melee + protection + damage + unit.cost * 0.18 - usedSlots * 3 - important;
}

export function carrierReason(trait, unit) {
  if (trait === 'heartsteel' && unit.role === 'tank') return 'Tuyến trước tận dụng giáp, kháng phép và hiệu ứng Bias';
  if (emblemRole(trait) === 'tank' && unit.role === 'tank') return 'Phù hợp vai trò chống chịu';
  if (trait === 'arcanist' && unit.magic && unit.role === 'carry') return 'Chủ lực phép tận dụng sức mạnh phép thuật và hồi năng lượng';
  if (emblemRole(trait) === 'carry' && unit.role === 'carry') return 'Chủ lực tận dụng hiệu ứng tấn công của Ấn';
  if (emblemRoles.get(trait) === 'caster' && unit.caster) return 'Tướng dùng kỹ năng tận dụng hiệu ứng của Ấn';
  if (emblemRole(trait) === 'support' && unit.role === 'support') return 'Hỗ trợ tận dụng hiệu ứng cho đồng minh';
  return 'Tướng có thể cầm Ấn để cộng tộc/hệ';
}

export function reviewEmblemCombat(members, level, holders) {
  const load = new Map();
  for (const { champion } of holders) load.set(champion, (load.get(champion) ?? 0) + 1);
  const tanks = [];
  const ranged = [];
  const melee = [];
  for (const unit of members) {
    const slots = 3 - (load.get(unit.id) ?? 0);
    const base = 0.61 + unit.cost * 0.17;
    if (unit.role === 'tank') tanks.push({ id: unit.id, power: base + Math.min(slots, unit.tankItems) * 0.18 });
    if (unit.role === 'carry') {
      (unit.melee ? melee : ranged).push({ id: unit.id, power: base + Math.min(slots, unit.damageItems) * 0.22 });
    }
  }
  for (const group of [tanks, ranged, melee]) group.sort((a, b) => b.power - a.power);
  const carries = [...ranged, ...melee].sort((a, b) => b.power - a.power);
  const frontline = tanks.length >= (level >= 5 ? 2 : 1);
  const damage = carries.length >= 1;
  const strength = (group) => (group[0]?.power ?? 0) + (group[1]?.power ?? 0) * 0.55;
  const score = Math.min(strength(tanks), strength(carries)) * 1.7 + strength(tanks) * 0.45 + strength(carries) * 0.55;
  const leading = (group) => group.slice(0, 2).map(({ id }) => id);
  return { frontline, damage, tanks: leading(tanks), carries: leading(carries), ranged: leading(ranged), melee: leading(melee), score };
}
