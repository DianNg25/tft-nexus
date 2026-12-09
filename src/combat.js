const physicalGear = new Set(['Deathblade', 'Infinity Edge', "Kraken's Fury", 'Last Whisper']);
const magicGear = new Set(["Archangel's Staff", 'Jeweled Gauntlet', "Rabadon's Deathcap", 'Void Staff', 'Morellonomicon']);

export function compatibleDamageGear(unit, name) {
  const item = name.replace(/^Radiant /, '');
  if (physicalGear.has(item)) return !unit.magic;
  if (magicGear.has(item)) return Boolean(unit.magic);
  return true;
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export function unitCombatPower(unit, stars = 2) {
  const data = unit.combat;
  const star = [1, 1.55, 2.3, 3.1][clamp(stars, 1, 4) - 1];
  const fallbackHealth = 570 + unit.cost * 105;
  const base = 0.61 + unit.cost * 0.13;
  if (!data) return { damage: base * star * 0.65, defense: base * star * 0.65 };

  const armor = (data.armor + data.magicResist) / 2;
  const effectiveHealth = data.health * (1 + armor / 100) * star;
  const autos = data.attackDamage * data.attackSpeed;
  const castsPerSecond = data.mana ? clamp((4.5 + 6 * data.attackSpeed + data.startMana / 14) / data.mana, 0.05, 0.35) : 0.18;
  const spell = clamp(data.spell * castsPerSecond, 0, 88 + unit.cost * 11);
  const damage = (0.36 + Math.sqrt((autos * 0.72 + spell) / 90) * 0.63 + unit.cost * 0.067) * star * 0.7;
  return { damage, defense: (0.38 + Math.sqrt(effectiveHealth / 1200) * 0.68 + 0.1 * data.health / fallbackHealth) };
}

export function assessCombat(members, { size = members.length, items = new Map() } = {}) {
  const front = [];
  const ranged = [];
  const melee = [];
  for (const unit of members) {
    const entry = items.get(unit.id) ?? {};
    const { damage, defense } = unitCombatPower(unit, unit.stars ?? 2);
    if (unit.role === 'tank' && !unit.outOfFront) {
      front.push({ id: unit.id, base: defense, power: defense * (1 + (entry.defense ?? 0) * 0.17), items: entry.defense ?? 0 });
    }
    if (unit.role === 'carry') {
      const group = unit.melee ? melee : ranged;
      const base = damage * (unit.exposed ? 0.68 : 1);
      group.push({ id: unit.id, base, power: base * (1 + (entry.damage ?? 0) * 0.24),
        items: entry.damage ?? 0, exposed: Boolean(unit.exposed) });
    }
  }
  for (const group of [front, ranged, melee]) group.sort((a, b) => b.power - a.power);
  const depth = (group, weights, property) => [...group].sort((a, b) => b[property] - a[property])
    .reduce((sum, unit, index) => sum + unit[property] * (weights[index] ?? 0), 0);
  function rates(property) {
    const protection = depth(front, [1, 0.69, 0.31, 0.14], property);
    const back = depth(ranged, [1, 0.54, 0.18], property);
    const close = depth(melee, [0.96, 0.52, 0.17], property);
    const damage = Math.max(back, close) + Math.min(back, close) * 0.32;
    const scale = Math.max(0.55, Math.min(1.1, size / 8));
    const quality = ({ protection, damage }) => Math.min(protection, damage) * 0.92 +
      protection * 0.42 + damage * 0.55;
    return { protection, damage, back, defenseRating: Math.min(1, protection / (3.4 * scale)),
      damageRating: Math.min(1, damage / (2.55 * scale)), rangedRating: Math.min(1, back / (2.55 * scale)),
      score: quality({ protection, damage }) };
  }
  const withoutItems = rates('base');
  const withItems = rates('power');
  return { withoutItems, withItems, front, ranged, melee,
    score: withoutItems.score * 0.69 + withItems.score * 0.31,
    frontline: front.length >= (size >= 5 ? 2 : 1), damage: ranged.length + melee.length > 0,
    tanks: front.slice(0, 2).map(({ id }) => id),
    carries: [...ranged, ...melee].sort((a, b) => b.power - a.power).slice(0, 2).map(({ id }) => id),
  };
}

export function combatGrade(rating) {
  if (rating >= 0.9) return 'Mạnh';
  if (rating >= 0.68) return 'Khá';
  if (rating > 0) return 'Mỏng';
  return 'Thiếu';
}
