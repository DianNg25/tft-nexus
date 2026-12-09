import { assessCombat } from './combat.js';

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
  const unarmed = assessCombat(members, { size: level });
  const items = new Map();
  for (const unit of members) {
    const slots = 3 - (load.get(unit.id) ?? 0);
    const defense = unarmed.tanks.includes(unit.id) ? Math.min(slots, unit.tankItems || 2) : 0;
    const damage = unarmed.carries.includes(unit.id) ? Math.min(slots, unit.damageItems || 2) : 0;
    items.set(unit.id, { defense, damage });
  }
  const review = assessCombat(members, { size: level, items });
  return { ...review, ranged: review.ranged.slice(0, 2).map(({ id }) => id), melee: review.melee.slice(0, 2).map(({ id }) => id) };
}
