import { augmentIcons, augmentTiers } from './augments.js';

export const roles = {
  tank: 'Chống chịu',
  carry: 'Sát thương',
  support: 'Hỗ trợ',
};

export const colladId = 'collad';

function validId(id) {
  return typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,39}$/.test(id);
}

function label(value, limit = 48) {
  return typeof value === 'string' && value.trim().length > 0 && value.trim().length <= limit;
}

function validThresholds(thresholds, maxCount) {
  return Array.isArray(thresholds) && thresholds.length > 0 &&
    thresholds.every((count, index) =>
      Number.isInteger(count) && count >= 1 && count <= maxCount &&
      (index === 0 || count > thresholds[index - 1]),
    );
}

const combatLimits = {
  health: [1, 12000], armor: [0, 500], magicResist: [0, 500], attackDamage: [0, 500],
  attackSpeed: [0.1, 5], mana: [0, 500], startMana: [0, 500], spell: [0, 2000],
};

function combatStats(data) {
  if (!data || !Object.entries(combatLimits).every(([key, [min, max]]) =>
    Number.isFinite(data[key]) && data[key] >= min && data[key] <= max)) return undefined;
  return Object.fromEntries(Object.keys(combatLimits).map((key) => [key, data[key]]));
}

export function collabMembers(roster, selectedIds) {
  const fixedIds = roster.champions.filter(({ traits }) => traits.includes(colladId)).map(({ id }) => id);
  return new Set([...fixedIds, ...selectedIds]);
}

export function traitProgress({ id, name, thresholds, countBy }, count) {
  const reached = thresholds.findLast((threshold) => threshold <= count) ?? 0;
  const next = thresholds.find((threshold) => threshold > count) ?? null;
  return { id, name, count, reached, next, countBy };
}

export function isNonUniqueTrait({ thresholds, unique }) {
  return !(unique ?? (thresholds.length === 1 && thresholds[0] === 1));
}

export function parseRoster(data) {
  if (!data || !label(data.name, 64) || !Number.isInteger(data.maxLevel) ||
      data.maxLevel < 2 || data.maxLevel > 12) {
    throw new Error('Cần có tên mùa và maxLevel từ 2 đến 12.');
  }

  if (!Array.isArray(data.traits) || data.traits.length > 80) {
    throw new Error('Cần có danh sách traits, tối đa 80 tộc/hệ.');
  }

  const traitIds = new Set();
  const traits = data.traits.map((trait) => {
    const countBy = trait?.countBy ?? 'units';
    const maxCount = data.maxLevel * (countBy === 'stars' ? 4 : 1);
    if (!trait || !validId(trait.id) || traitIds.has(trait.id) || !label(trait.name) ||
        (trait.englishName !== undefined && !label(trait.englishName)) ||
        (trait.unique !== undefined && typeof trait.unique !== 'boolean') ||
        (countBy !== 'units' && (countBy !== 'stars' || trait.id === colladId)) ||
        !validThresholds(trait.thresholds, maxCount)) {
      throw new Error('Mỗi tộc/hệ cần id riêng, tên và các mốc tăng dần hợp lệ.');
    }

    traitIds.add(trait.id);
    return {
      id: trait.id, name: trait.name.trim(), thresholds: [...trait.thresholds], countBy,
      ...(trait.englishName ? { englishName: trait.englishName.trim() } : {}),
      ...(trait.unique !== undefined ? { unique: trait.unique } : {}),
    };
  });

  if (!traitIds.has(colladId)) {
    throw new Error('Cần có một tộc/hệ với id "collad".');
  }

  if (!Array.isArray(data.champions) || data.champions.length < data.maxLevel ||
      data.champions.length > 120) {
    throw new Error('Số tướng phải đủ cho cấp tối đa và không vượt quá 120.');
  }

  const championIds = new Set();
  const champions = data.champions.map((champion) => {
    if (!champion || !validId(champion.id) || championIds.has(champion.id) ||
        !label(champion.name) || !Number.isInteger(champion.cost) ||
        champion.cost < 1 || champion.cost > 7 || typeof champion.role !== 'string' ||
        !Object.hasOwn(roles, champion.role)) {
      throw new Error('Mỗi tướng cần id riêng, tên, giá 1–7 và vai trò hợp lệ.');
    }

    if (!Array.isArray(champion.traits) || champion.traits.length > 8 ||
        !champion.traits.every((id) => traitIds.has(id)) ||
        new Set(champion.traits).size !== champion.traits.length) {
      throw new Error('Tộc/hệ gốc của tướng phải có trong danh sách traits và không được lặp.');
    }

    if ((champion.colladEligible !== undefined && typeof champion.colladEligible !== 'boolean') ||
        (champion.unlockRequired !== undefined && typeof champion.unlockRequired !== 'boolean') ||
        (champion.exclusiveGroup !== undefined && !validId(champion.exclusiveGroup))) {
      throw new Error('Kiểm tra thông tin Collab, mở khóa và nhóm tướng loại trừ.');
    }

    championIds.add(champion.id);
    const combat = combatStats(champion.combat);
    return {
      id: champion.id,
      name: champion.name.trim(),
      cost: champion.cost,
      role: champion.role,
      traits: [...champion.traits],
      colladEligible: !champion.traits.includes(colladId) && (champion.colladEligible ?? true),
      unlockRequired: champion.unlockRequired ?? false,
      ...(champion.exclusiveGroup ? { exclusiveGroup: champion.exclusiveGroup } : {}),
      ...(combat ? { combat } : {}),
    };
  });

  const augmentData = data.augments ?? [];
  if (!Array.isArray(augmentData) || augmentData.length > 500) {
    throw new Error('Danh sách dữ liệu lõi phải có tối đa 500 mục.');
  }

  const augmentIds = new Set();
  const augments = augmentData.map((augment) => {
    if (!augment || !validId(augment.id) || augmentIds.has(augment.id) ||
        !label(augment.name, 80) || typeof augment.tier !== 'string' ||
        !Object.hasOwn(augmentTiers, augment.tier) ||
        (augment.englishName !== undefined && !label(augment.englishName, 80)) ||
        (augment.iconKind !== undefined &&
          (typeof augment.iconKind !== 'string' || !Object.hasOwn(augmentIcons, augment.iconKind)))) {
      throw new Error('Mỗi lõi cần id riêng, tên và bậc hợp lệ.');
    }
    const { emblem, focusTrait, focusCost, bonusSlots, portraitChampion, description, rounds, emblemChoices, maxEmblemChoices, emblemExclusions } = augment;
    if ((description !== undefined && !label(description, 1800)) ||
        (rounds !== undefined && (!Array.isArray(rounds) || rounds.length > 3 || !rounds.every((round) => ['2-1', '3-2', '4-2'].includes(round)))) ||
        (emblemChoices !== undefined && (!Number.isInteger(emblemChoices) || emblemChoices < 1 || emblemChoices > 3)) ||
        (maxEmblemChoices !== undefined && (!emblemChoices || !Number.isInteger(maxEmblemChoices) || maxEmblemChoices < emblemChoices || maxEmblemChoices > 6)) ||
        (emblemExclusions !== undefined && (!emblemChoices || !Array.isArray(emblemExclusions) || !emblemExclusions.every((id) => traitIds.has(id))))) {
      throw new Error('Kiểm tra mô tả, vòng chọn và số Ấn của lõi.');
    }
    const focusChampion = augment.focusChampion ?? (data.portraitSet === 'tft-set-19' &&
      augment.id === 'tibbers-i-can-t-see-the-stage' && championIds.has('annie') ? 'annie' : undefined);
    if ((emblem !== undefined && !traitIds.has(emblem)) ||
        (focusTrait !== undefined && !traitIds.has(focusTrait)) ||
        (focusChampion !== undefined && !championIds.has(focusChampion)) ||
        (portraitChampion !== undefined && !championIds.has(portraitChampion)) ||
        (focusCost !== undefined && (!Number.isInteger(focusCost) || focusCost < 1 || focusCost > 7)) ||
        (bonusSlots !== undefined && (!Number.isInteger(bonusSlots) || bonusSlots < 1 || bonusSlots > 2))) {
      throw new Error('Hiệu ứng lõi phải tham chiếu tướng, tộc/hệ hoặc số ô hợp lệ.');
    }
    augmentIds.add(augment.id);
    return {
      id: augment.id, name: augment.name.trim(), tier: augment.tier,
      emblem, focusTrait, focusChampion, focusCost, bonusSlots,
      ...(augment.englishName ? { englishName: augment.englishName.trim() } : {}),
      ...(augment.iconKind ? { iconKind: augment.iconKind } : {}),
      ...(portraitChampion ? { portraitChampion } : {}),
      ...(description ? { description: description.trim() } : {}),
      ...(rounds?.length ? { rounds: [...rounds] } : {}),
      ...(emblemChoices ? { emblemChoices, maxEmblemChoices } : {}),
      ...(emblemExclusions?.length ? { emblemExclusions: [...emblemExclusions] } : {}),
    };
  });

  const emblemTraits = data.emblemTraits ?? [...new Set(augments.flatMap(({ emblem }) => emblem ? [emblem] : []))];
  if (!Array.isArray(emblemTraits) || new Set(emblemTraits).size !== emblemTraits.length ||
      emblemTraits.some((id) => !traitIds.has(id))) {
    throw new Error('Danh sách Ấn phải dùng mã tộc/hệ đã khai báo.');
  }

  return {
    name: data.name.trim(), maxLevel: data.maxLevel, traits, champions, augments, emblemTraits: [...emblemTraits],
    ...(data.portraitSet === 'tft-set-19' ? { portraitSet: data.portraitSet } : {}),
  };
}
