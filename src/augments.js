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
