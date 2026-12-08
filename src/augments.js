export const maxAugments = 3;
export const augmentIcons = {
  combat: '⚔', gold: '●', reroll: '↻', trait: '◈',
  item: '◆', random: '?', utility: '✦',
};
export const augmentTiers = { silver: 'Bạc', gold: 'Vàng', prismatic: 'Kim Cương' };

export function resolveAugments(roster, selectedIds) {
  const byId = new Map((roster.augments ?? []).map((augment) => [augment.id, augment]));
  const ids = [...new Set(selectedIds)];
  if (ids.length > maxAugments || ids.some((id) => !byId.has(id))) {
    throw new Error('Kiểm tra danh sách lõi đã chọn, tối đa 3 lõi trong một trận.');
  }
  return ids.map((id) => byId.get(id));
}

export function bonusSlots(augments) {
  return augments.reduce((count, augment) => count + (augment.bonusSlots ?? 0), 0);
}

export function augmentEmblemOptions(roster, augment) {
  return roster.emblemTraits.filter((id) => !augment.emblemExclusions?.includes(id));
}

export function augmentEmblemChoices(roster, augment, selections) {
  const saved = Object.hasOwn(selections ?? {}, augment.id) ? selections[augment.id] : [];
  const options = augmentEmblemOptions(roster, augment);
  return Array.from({ length: augment.maxEmblemChoices ?? augment.emblemChoices ?? 0 }, (_, index) => {
    const id = Array.isArray(saved) ? saved[index] : undefined;
    return options.includes(id) ? id : '';
  });
}

export function resolveAugmentEmblems(roster, augments, selections) {
  const emblems = [];
  const missing = [];
  for (const augment of augments) {
    const choices = augmentEmblemChoices(roster, augment, selections);
    emblems.push(...choices.filter(Boolean));
    const remaining = choices.slice(0, augment.emblemChoices ?? 0).filter((id) => !id).length;
    if (remaining) missing.push({ augment, remaining });
  }
  return { emblems, missing };
}

export function traitLadderTarget(roster, augments) {
  return roster.portraitSet === 'tft-set-19' && augments.some(({ id }) => id === 'trait-ladder') ? 2 : 0;
}
