import { carrierFit, emblemImpact } from './emblem-planning.js';
import { heroAugmentForm } from './meta-assessment.js';
import { suggestPositions } from './positioning.js';
import { isNonUniqueTrait, traitProgress } from './roster.js';
import { damageItemCount, defensiveGear } from './item-roles.js';
import { assessCombat } from './combat.js';
import { metaQuality } from './meta.js';
import {
  openingAugmentRewards, openingComponents, openingDeferred, openingFrontAugments,
  openingGear, openingRandomLoot, openingRandomUnits, openingRecipes,
} from './opening-data.js';

export const openingLimits = { components: 12, owned: 12, offered: 3 };
export const openingLevels = [3, 4, 5];

export function roundTwoAugments(roster) {
  return roster.augments.filter(({ rounds }) => !rounds?.length || rounds.includes('2-1'));
}

export function restoreOpening(roster, saved) {
  const fields = (key) => Array.isArray(saved?.[key]) ? saved[key] : [];
  const legal = new Map(roundTwoAugments(roster).map((augment) => [augment.id, augment]));
  const offered = [...new Set(fields('offered').filter((id) => legal.has(id)))];
  const owned = new Map();
  for (const entry of fields('owned')) {
    if (roster.champions.some(({ id }) => id === entry?.id) && Number.isInteger(entry.copies)) {
      owned.set(entry.id, { id: entry.id, copies: Math.max(1, Math.min(9, entry.copies)) });
    }
  }
  return {
    level: openingLevels.includes(saved?.level) ? saved.level : 4,
    components: fields('components').filter((id) => Object.hasOwn(openingComponents, id)).slice(0, openingLimits.components),
    owned: [...owned.values()].slice(0, openingLimits.owned),
    offered: offered.filter((id) => legal.get(id).tier === legal.get(offered[0]).tier).slice(0, openingLimits.offered),
  };
}

export function starsFor(copies) {
  if (copies >= 9) return 3;
  return copies >= 3 ? 2 : 1;
}
const unitSlots = ({ id }) => id === 'baron-nashor' ? 2 : 1;

function unitProfile(unit, copies, meta, transformed) {
  const { melee, magic, roles, bestGear } = meta ?? {};
  const gear = bestGear?.get(unit.id) ?? [];
  return {
    ...unit, stars: starsFor(copies), role: transformed ? 'carry' : unit.role,
    melee: transformed ? transformed.melee : Boolean(melee?.has(unit.id)),
    magic: transformed ? !['olaf', 'renekton'].includes(unit.id) : Boolean(magic?.has(unit.id)),
    caster: transformed ? unit.id === 'annie' : Boolean(roles?.get(unit.id)?.includes('Caster')),
    bestGear: gear, tankItems: gear.filter((name) => defensiveGear.has(name)).length, damageItems: damageItemCount(gear),
  };
}

function gearFit(item, unit) {
  if (item.kind === 'tank') return unit.role === 'tank' ? 1 : 0;
  if (item.kind === 'thief') return unit.role === 'support' ? 0.78 : 0.94;
  if (item.en === "Titan's Resolve" && unit.role === 'tank') return 0.93;
  if (unit.role !== 'carry') return 0;
  const fits = {
    physical: unit.magic ? 0 : 1.08,
    magic: unit.magic ? 1.08 : 0,
    mana: unit.caster ? 1.05 : unit.magic ? 0.8 : 0.24,
    attack: unit.caster ? 0.36 : 0.9,
    fighter: unit.melee ? 1 : 0.31,
    flex: 0.83,
  };
  return fits[item.kind] ?? 0;
}

function equipFit(item, unit, load) {
  const fit = gearFit(item, unit);
  if (!fit || load.get(unit.id) + (item.kind === 'thief' ? 3 : 1) > 3) return 0;
  return (fit + (unit.stars - 1) * 0.16 + Number(unit.bestGear.includes(item.en)) * 0.28) /
    (1 + load.get(unit.id) * 0.28);
}

function teamTraits(roster, members, emblem) {
  const counts = new Map();
  for (const unit of members) {
    for (const id of unit.traits) {
      const count = roster.traits.find((trait) => trait.id === id)?.countBy === 'stars' ? unit.stars : 1;
      counts.set(id, (counts.get(id) ?? 0) + count);
    }
  }
  return roster.traits.filter(({ id }) => counts.has(id) || id === emblem?.trait).map((trait) =>
    ({ ...traitProgress(trait, (counts.get(trait.id) ?? 0) + (trait.id === emblem?.trait ? emblem.impact.equipped : 0)),
      unique: !isNonUniqueTrait(trait) }));
}

function assessBoard(roster, units, emblem, focus, size) {
  const traits = teamTraits(roster, units, emblem);
  const unarmed = assessCombat(units, { size });
  const synergy = traits.reduce((total, trait) => total + (trait.reached ? trait.unique ? 0.18 : 0.48 + trait.reached * 0.07 : 0), 0);
  const focused = focus && traits.find(({ id }) => id === focus);
  return { units, traits, emblem,
    score: units.reduce((total, unit) => total + (0.65 + unit.stars * 0.28 + unit.cost * 0.11) * 0.44, 0) +
      unarmed.score * 1.35 + synergy + (focused?.reached ? 0.6 : 0),
  };
}

function emblemFor(roster, units, traitId) {
  const trait = roster.traits.find(({ id }) => id === traitId);
  if (!trait) return null;
  const count = units.reduce((sum, unit) => sum + (unit.traits.includes(traitId) ?
    trait.countBy === 'stars' ? unit.stars : 1 : 0), 0);
  const [best] = units.filter((unit) => !unit.traits.includes(traitId)).map((holder) => ({
    holder,
    impact: emblemImpact(trait.thresholds, count, trait.countBy === 'stars' ? holder.stars : 1),
    fit: carrierFit(traitId, holder, 0),
  })).sort((a, b) => b.impact.gain - a.impact.gain || b.fit - a.fit);
  return best ? { ...best, trait: traitId, name: trait.name } : null;
}

function optimizeGear(board, inventory, freeGear, special) {
  const drops = [...inventory];
  const load = new Map(board.units.map((unit) =>
    [unit.id, Number(board.emblem?.holder.id === unit.id && Boolean(board.emblem.impact.gain))]));
  const items = [];
  let score = 0;
  const holders = (gear) => board.units.map((unit) => ({ gear, holder: unit, fit: equipFit(gear, unit, load) }))
    .sort((a, b) => b.fit - a.fit);
  const equip = (entry, source) => {
    if (!entry?.fit) return;
    const { gear, holder, fit } = entry;
    load.set(holder.id, load.get(holder.id) + (gear.kind === 'thief' ? 3 : 1));
    score += fit * 0.88;
    items.push({ ...entry, source });
  };
  for (const gear of freeGear) {
    const best = holders(gear)[0];
    if (best?.fit >= 0.58) equip(best, 'augment');
    else items.push({ gear, source: 'augment' });
  }

  const craftable = ({ pair: [first, second] }) =>
    drops.includes(first) && (first === second ? drops.filter((id) => id === first).length >= 2 : drops.includes(second));
  const spend = ({ pair }) => { for (const id of pair) drops.splice(drops.indexOf(id), 1); };
  let craftedEmblem;
  if (special) {
    spend(special);
    if (special.trait) {
      craftedEmblem = board.emblem;
      items.push({ gear: { name: `Ấn ${craftedEmblem.name}` }, pair: special.pair, holder: craftedEmblem.holder, source: 'craft' });
    } else {
      items.push({ gear: special.gear, pair: special.pair, source: 'craft' });
      score += 0.3;
    }
  }
  while (drops.length > 1) {
    const candidates = openingRecipes.filter((recipe) => recipe.gear?.kind && craftable(recipe))
      .map(({ pair, gear }) => ({ ...holders(gear)[0], pair })).filter(({ fit }) => fit >= 0.84);
    const best = candidates.sort((a, b) => b.fit - a.fit)[0];
    if (!best) break;
    equip(best, 'craft');
    spend(best);
  }
  return { items, drops, score, craftedEmblem };
}

function boardsFor(roster, units, size, emblemId, focus) {
  const prepare = (members, end) => ({
    ...assessBoard(roster, members, emblemFor(roster, members, emblemId), focus, size),
    end, slots: members.reduce((total, unit) => total + unitSlots(unit), 0),
  });
  const empty = prepare([], 0);
  let groups = [empty];
  const finalists = [];
  for (let count = 0; count < size && groups.length; count++) {
    const expanded = groups.flatMap((group) => units.slice(group.end).flatMap((unit, index) => {
      if (group.slots + unitSlots(unit) > size ||
          (unit.exclusiveGroup && group.units.some((member) => member.exclusiveGroup === unit.exclusiveGroup))) return [];
      return [prepare([...group.units, unit], group.end + index + 1)];
    }));
    groups = expanded.sort((a, b) => b.score - a.score).slice(0, 48);
    finalists.push(...groups.slice(0, 12));
  }
  return finalists.length ? finalists : [empty];
}

function metaDirections(meta, board, available, selectedId) {
  const ready = new Set(board.units.map(({ id }) => id));
  const owned = new Set(available.map(({ id }) => id));
  const gearFor = (build, id) => build.gear.get(id) ?? meta.bestGear.get(id) ?? [];
  const ranked = (meta?.comps ?? []).flatMap((build) => {
    if (build.requiredAugments.some(({ id }) => id !== selectedId)) return [];
    const shared = build.champions.filter((id) => owned.has(id));
    const gear = board.items.filter(({ gear }) => gear.en && build.carries.concat(build.tanks)
      .some((id) => gearFor(build, id).includes(gear.en)));
    const lead = build.carries[0] ?? build.champions[0];
    const bestGear = gearFor(build, lead);
    const recipe = openingRecipes.find(({ pair, gear: item }) => {
      if (!item?.en || !bestGear.includes(item.en) || gear.some(({ gear }) => gear.en === item.en)) return false;
      const held = pair.filter((id) => board.drops.includes(id));
      return held.length === 1 || (pair[0] === pair[1] && board.drops.filter((id) => id === pair[0]).length === 1);
    });
    const missing = recipe && (recipe.pair.find((id) => !board.drops.includes(id)) ?? recipe.pair[0]);
    const nextItem = recipe && { item: recipe.gear.name, component: openingComponents[missing].name };
    if (!shared.length && !gear.length && !nextItem) return [];
    const rating = shared.length * 0.76 + shared.filter((id) => ready.has(id)).length * 0.34 +
      gear.length * 0.92 + Number(build.requiredAugments.length > 0) * 1.6 +
      Number(Boolean(nextItem)) * 0.36 + metaQuality(build) * 0.65;
    return [{ build, lead, shared, gear, nextItem, rating }];
  }).sort((a, b) => b.rating - a.rating);
  const directions = [];
  const differentBoard = (a, b) => a.filter((id) => !b.includes(id)).length + b.filter((id) => !a.includes(id)).length >= 3;
  for (const requireNewLead of [true, false]) {
    for (const candidate of ranked) {
      if (!directions.every((saved) => (!requireNewLead || candidate.lead !== saved.lead) &&
          differentBoard(candidate.build.champions, saved.build.champions))) continue;
      directions.push(candidate);
      if (directions.length >= 5) return directions;
    }
  }
  return directions;
}

function scenario(roster, match, meta, augment) {
  const hero = heroAugmentForm(roster, augment?.id);
  const rewards = openingAugmentRewards[augment?.id] ?? {};
  const bonusUnits = [...(rewards.units ?? []), ...(hero && augment.focusChampion ? [augment.focusChampion] : [])];
  const known = new Map(roster.champions.map((unit) => [unit.id, unit]));
  const owned = new Map(match.owned.map(({ id, copies }) => [id, copies]));
  for (const id of bonusUnits) if (known.has(id)) owned.set(id, (owned.get(id) ?? 0) + 1);
  const units = [...owned].map(([id, copies]) => unitProfile(known.get(id), copies, meta,
    id === augment?.focusChampion && (!hero?.partner || owned.has(hero.partner)) ? hero : undefined));
  const loot = rewards.loot;
  const count = rewards.amount ?? 1;
  const freeGear = openingGear.has(loot) ? Array(count).fill(openingGear.get(loot)) : [];
  const inventory = [...match.components, ...Array(Object.hasOwn(openingComponents, loot) ? count : 0).fill(loot)];
  const available = (pair) => pair[0] === pair[1] ? inventory.filter((id) => id === pair[0]).length >= 2 :
    pair.every((id) => inventory.includes(id));
  const specialRecipes = openingRecipes.filter(({ pair, trait, slots }) =>
    ((trait && !augment?.emblem && roster.emblemTraits.includes(trait)) || slots) && available(pair));
  const size = augment?.id === 'solo-leveling' ? 1 : match.level + (augment?.bonusSlots ?? 0);
  const drafts = [null, ...specialRecipes].flatMap((special) => {
    const cap = size === 1 ? 1 : size + (special?.slots ?? 0);
    return boardsFor(roster, units, cap, augment?.emblem ?? special?.trait, augment?.focusTrait).map((board) => {
      if (special?.trait && !board.emblem?.impact.gain) return null;
      const gear = optimizeGear(board, inventory, freeGear, special);
      const items = new Map();
      for (const entry of gear.items) {
        if (!entry.holder || !entry.gear.kind) continue;
        const { id, role } = entry.holder;
        const bonus = items.get(id) ?? { defense: 0, damage: 0 };
        if (role === 'tank') bonus.defense += entry.fit;
        if (role === 'carry') bonus.damage += entry.fit;
        items.set(id, bonus);
      }
      const combat = assessCombat(board.units, { size: cap, items });
      return { ...board, ...gear, combat, protection: combat.withItems.protection, offense: combat.withItems.damage,
        size: cap, score: board.score + gear.score * 0.47 + (combat.withItems.score - combat.withoutItems.score) * 1.1 +
        (board.emblem?.impact.gain ?? 0) * 0.46 - (special ? 0.19 : 0) +
        (special?.slots && board.slots > size ? 0.55 : 0) };
    }).filter(Boolean);
  });
  const board = drafts.sort((a, b) => b.score - a.score || b.slots - a.slots)[0];
  if (board.emblem && !board.emblem.impact.gain) {
    board.traits = teamTraits(roster, board.units, null);
  }
  board.cells = suggestPositions(board.units, { melee: new Set(board.units.filter(({ melee }) => melee).map(({ id }) => id)) });
  return { augment, ...board, bonusUnits: [...new Set(bonusUnits)], loot, directions: metaDirections(meta, board, units, augment?.id) };
}

function rankAugment(roster, match, meta, augment, base) {
  const board = scenario(roster, match, meta, augment);
  const reasons = [];
  let rating = Math.max(-1.35, Math.min(2.1, (board.score - base.score) * 0.72));
  const early = Boolean(base.units.length);
  const active = board.traits.filter(({ reached, unique }) => reached && !unique);
  const names = new Map(roster.champions.map(({ id, name }) => [id, name]));
  if (augment.emblem) {
    const trait = roster.traits.find(({ id }) => id === augment.emblem);
    const emblem = board.emblem;
    if (emblem?.impact.gain) {
      rating += 1.14;
      reasons.push(`${emblem.holder.name} cầm Ấn ${trait.name} và mở mốc ${emblem.impact.reached}.`);
    } else {
      rating -= 0.18;
      reasons.push(`Chưa dùng Ấn ${trait.name} để mở mốc trên bàn này.`);
    }
  } else if (augment.emblemChoices) {
    rating += active.length ? 0.24 : 0;
    reasons.push('Ấn ngẫu nhiên. Cần xem Ấn thực tế để chốt mốc và người cầm.');
  }
  if (augment.id === 'trait-ladder') {
    rating += active.length >= 2 ? 0.93 : -0.49;
    reasons.push(`Bàn hiện tại kích ${active.length}/2 tộc/hệ thường cho thưởng đầu, trước khi tính Ấn rơi.`);
  }
  if (augment.id === 'small-squad') {
    const count = board.units.filter(({ traits }) => traits.includes('heartsteel')).length;
    if (count > 0 && count < 3) rating += 0.65;
    reasons.push(count > 0 && count < 3 ? `Có ${count} Heartsteel, đang đạt điều kiện dưới 3 tướng.` :
      'Cần từ 1 đến 2 tướng Heartsteel trên bàn để nhận khuếch đại.');
  }
  if (augment.focusTrait && !augment.emblem) {
    const trait = board.traits.find(({ id, reached }) => id === augment.focusTrait && reached);
    rating += trait ? 0.53 : -0.22;
    if (trait) reasons.push(`Bàn đang kích ${trait.name} mốc ${trait.reached}.`);
  }
  if (augment.focusChampion) {
    const owned = match.owned.find(({ id }) => id === augment.focusChampion);
    const lead = board.units.find(({ id }) => id === augment.focusChampion);
    rating += owned ? (owned.copies >= 2 ? 0.77 : 0.36) : -0.54;
    const name = names.get(augment.focusChampion);
    reasons.push(owned ? `Đã có ${name}${lead && lead.stars > starsFor(owned.copies) ? `, lên ${lead.stars}★ ngay sau khi nhận lõi` : ''}.` :
      `Chưa có ${name} trước khi chọn. Hiệu quả phụ thuộc việc tìm thêm bản sao.`);
    const partner = heroAugmentForm(roster, augment.id)?.partner;
    if (partner && !match.owned.some(({ id }) => id === partner)) {
      rating -= 0.56;
      reasons.push(`Cần mua thêm ${names.get(partner)} để dùng dạng kỹ năng chủ lực.`);
    }
  }
  if (augment.focusCost) {
    const count = board.units.filter(({ cost }) => cost === augment.focusCost).length;
    rating += Math.min(3, count) * 0.14;
    if (count) reasons.push(`Có ${count} tướng ${augment.focusCost} vàng trên bàn.`);
  }
  if (openingFrontAugments.has(augment.id)) {
    const weak = base.protection < base.offense * 0.85;
    rating += weak ? 1.45 : 0.73;
    reasons.push(weak ? 'Hỗ trợ tuyến trước đang mỏng để chủ lực có thêm thời gian gây sát thương.' : 'Thêm khả năng chống chịu hoặc sát thương cho tuyến trước ngay từ đầu trận.');
  } else if (openingDeferred.has(augment.id)) {
    rating -= 0.59;
    reasons.push('Hiệu quả chính đến về sau hoặc phụ thuộc diễn biến trận.');
  } else if (openingRandomLoot.has(augment.id)) {
    const gearless = !base.items.some(({ holder }) => holder);
    rating += gearless ? 0.88 : 0.52;
    reasons.push('Có tài nguyên trang bị, chất lượng ghép đồ phụ thuộc món thực tế nhận được.');
  } else if (openingRandomUnits.has(augment.id)) {
    const short = base.slots < match.level;
    rating += short ? 0.91 : 0.44;
    reasons.push(short ? 'Có thể bổ sung tướng vào ô trống. Cần xem tướng rơi thực tế.' :
      'Tặng tướng để nâng cấp hoặc đổi hướng. Cần xem tướng rơi thực tế.');
  } else if (augment.iconKind === 'gold' || augment.iconKind === 'reroll') {
    rating += base.protection > 0 && base.offense > 0 ? 0.57 : 0.19;
    reasons.push('Thiên về kinh tế, kinh nghiệm hoặc đổi cửa hàng. Xem điều kiện trong mô tả lõi.');
  } else if (augment.iconKind === 'combat' && !['solo-leveling', 'small-squad'].includes(augment.id)) {
    rating += early ? 0.6 : 0.28;
    reasons.push('Tăng sức mạnh giao tranh tùy theo hiệu ứng ghi trên lõi.');
  }

  if (board.loot) reasons.push(`Nhận ${openingComponents[board.loot]?.name ?? openingGear.get(board.loot)?.name} từ lõi.`);
  if (board.bonusUnits.length && !augment.focusChampion) reasons.push(`Nhận thêm ${board.bonusUnits.map((id) => names.get(id)).join(', ')}.`);
  if (augment.bonusSlots) {
    reasons.push(board.slots > base.slots ? `Có tướng để tận dụng thêm ${board.slots - base.slots} ô ngay.` : 'Chưa có thêm tướng để tận dụng ô đội hình.');
    if (augment.id === 'cursed-crown') {
      rating -= base.protection && base.offense ? 0.22 : 0.69;
      reasons.push('Thua giao tranh sẽ mất gấp đôi máu người chơi.');
    }
  }
  if (augment.id === 'solo-leveling') {
    const carry = board.units.find(({ role, stars }) => role === 'carry' && stars >= 2);
    rating += carry ? 0.7 : -0.45;
    reasons.push('Chỉ được triển khai 1 tướng trong 5 giao tranh kế tiếp.');
  }
  rating += Math.min(board.directions.length, 2) * 0.13;
  if (!reasons.length) reasons.push('Mức phù hợp phụ thuộc điều kiện riêng của lõi. Xem mô tả trước khi chọn.');
  return { ...board, rating, reasons };
}

export function adviseOpening(roster, match, meta) {
  const base = scenario(roster, match, meta);
  const eligible = new Map(roundTwoAugments(roster).map((augment) => [augment.id, augment]));
  const options = match.offered.map((id) => rankAugment(roster, match, meta, eligible.get(id), base))
    .sort((a, b) => b.rating - a.rating);
  return { base, options };
}
