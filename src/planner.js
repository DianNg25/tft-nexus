import { colladId } from './roster.js';

export const modes = {
  balanced: 'Cân bằng',
  collad: 'Ưu tiên Collab',
};

const beamWidth = 64;
const resultLimit = 3;

function roleScore(tanks, carries, support, level) {
  const desiredTanks = level >= 6 ? 2 : 1;
  return Math.min(tanks, desiredTanks) * 2 + Math.min(carries, 2) * 2 +
    Math.min(support, 1) * 1.3;
}

export function championSlot({ id, exclusiveGroup }) {
  return exclusiveGroup ? `group:${exclusiveGroup}` : `champion:${id}`;
}

export function suggestTeams(roster, { level, colladIds, lockedIds, unlockedIds = [], mode }) {
  if (!Number.isInteger(level) || level < 1 || level > roster.maxLevel) {
    throw new Error('Cấp độ nằm ngoài giới hạn của bộ dữ liệu.');
  }

  const collad = new Set(colladIds);
  const locked = new Set(lockedIds);
  const known = new Map(roster.champions.map((champion) => [champion.id, champion]));
  if (locked.size > level || [...locked].some((id) => !known.has(id)) ||
      [...collad].some((id) => !known.get(id)?.colladEligible)) {
    throw new Error('Kiểm tra danh sách Collab và số tướng muốn giữ.');
  }

  const lockedSlots = [...locked].map((id) => championSlot(known.get(id)));
  if (new Set(lockedSlots).size < lockedSlots.length) {
    throw new Error('Các biến thể loại trừ nhau không thể cùng có mặt trong đội hình.');
  }

  const unlocked = new Set([...unlockedIds, ...locked]);
  const available = roster.champions.filter(({ id, unlockRequired }) => !unlockRequired || unlocked.has(id));
  if (new Set(available.map(championSlot)).size < level) {
    throw new Error('Chưa đủ tướng khả dụng cho cấp này. Hãy kiểm tra danh sách tướng đã mở khóa.');
  }

  const traitIndexes = new Map(roster.traits.map((trait, index) => [trait.id, index]));
  const contributions = roster.traits.map(({ id, thresholds }) => {
    const isCollad = id === colladId;
    const weight = isCollad && mode === 'collad' ? 10 : isCollad ? 4.5 : 3.4;
    return Array.from({ length: roster.maxLevel + 1 }, (_, count) => {
      const reached = thresholds.filter((threshold) => threshold <= count).length;
      const next = thresholds[reached];
      const previous = thresholds[reached - 1] ?? 0;
      const progress = next ? (count - previous) / (next - previous) : 0;
      return reached * weight + progress * (weight * 0.45);
    });
  });
  const candidates = available.map((champion, index) => {
    const traits = collad.has(champion.id) && !champion.traits.includes(colladId)
      ? [...champion.traits, colladId]
      : champion.traits;
    return { ...champion, index, slot: championSlot(champion), traitIndexes: traits.map((id) => traitIndexes.get(id)) };
  });

  function canAdd(team, champion) {
    return team.indices.every((index) => candidates[index].slot !== champion.slot);
  }

  function addChampion(team, champion) {
    const counts = team.counts.slice();
    let synergy = team.synergy;
    for (const index of champion.traitIndexes) {
      const score = contributions[index];
      synergy += score[counts[index] + 1] - score[counts[index]];
      counts[index] += 1;
    }

    const tanks = team.tanks + Number(champion.role === 'tank');
    const carries = team.carries + Number(champion.role === 'carry');
    const support = team.support + Number(champion.role === 'support');
    const cost = team.cost + champion.cost;
    const indices = [...team.indices, champion.index].sort((a, b) => a - b);
    const costPenalty = Math.max(0, 9 - level) * 0.16;

    return {
      indices, counts, tanks, carries, support, cost, synergy,
      score: synergy + roleScore(tanks, carries, support, Math.max(2, level)) - cost * costPenalty,
    };
  }

  function compare(a, b) {
    return Math.round((b.score - a.score) * 1e9) || a.cost - b.cost ||
      a.indices.join(',').localeCompare(b.indices.join(','));
  }

  const empty = {
    indices: [], counts: new Uint8Array(roster.traits.length), tanks: 0, carries: 0,
    support: 0, cost: 0, synergy: 0, score: 0,
  };
  let beam = [candidates.filter(({ id }) => locked.has(id)).reduce(addChampion, empty)];

  // A bounded search keeps interactive response times usable for full-size rosters.
  for (let size = locked.size; size < level; size += 1) {
    const next = new Map();
    for (const team of beam) {
      for (const champion of candidates) {
        if (!canAdd(team, champion)) continue;
        const expanded = addChampion(team, champion);
        const key = expanded.indices.join(',');
        if (!next.has(key)) next.set(key, expanded);
      }
    }
    beam = [...next.values()].sort(compare).slice(0, beamWidth);
  }

  const selected = [];
  for (const team of beam) {
    const distinct = selected.every((other) =>
      team.indices.filter((index) => !other.indices.includes(index)).length >= 2,
    );
    if (distinct) selected.push(team);
    if (selected.length === resultLimit) break;
  }
  for (const team of beam) {
    if (selected.length === resultLimit) break;
    if (!selected.includes(team)) selected.push(team);
  }

  function describeTraits(team) {
    return roster.traits.map((trait, index) => {
      const count = team.counts[index];
      const reached = trait.thresholds.findLast((threshold) => threshold <= count) ?? 0;
      const next = trait.thresholds.find((threshold) => threshold > count) ?? null;
      return { id: trait.id, name: trait.name, count, reached, next, countBy: trait.countBy };
    });
  }

  return selected.map((team) => {
    const traits = describeTraits(team);
    const upgrade = level < roster.maxLevel && candidates
      .filter((champion) => canAdd(team, champion))
      .map((champion) => ({ champion, expanded: addChampion(team, champion) }))
      .sort((a, b) => compare(a.expanded, b.expanded))[0];

    return {
      champions: team.indices.map((index) => candidates[index].id),
      traits,
      cost: team.cost,
      upgrade: upgrade ? {
        champion: upgrade.champion.id,
        traits: describeTraits(upgrade.expanded).filter((trait, index) => trait.reached > traits[index].reached),
      } : null,
    };
  });
}
