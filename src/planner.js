import { bonusSlots, resolveAugments } from './augments.js';
import { colladId } from './roster.js';

export const modes = {
  balanced: 'Cân bằng',
  collad: 'Ưu tiên Collab',
};

const beamWidth = 64;
const resultLimit = 3;
export const maxManualEmblems = 3;

function roleScore(tanks, carries, support, level) {
  const desiredTanks = level >= 6 ? 2 : 1;
  return Math.min(tanks, desiredTanks) * 2 + Math.min(carries, 2) * 2 +
    Math.min(support, 1) * 1.3;
}

export function championSlot({ id, exclusiveGroup }) {
  return exclusiveGroup ? `group:${exclusiveGroup}` : `champion:${id}`;
}

export function suggestTeams(roster, {
  level, colladIds, lockedIds, unlockedIds = [], augmentIds = [], emblemIds = [],
  metaReferences = [], ensureCollab = false, mode,
}) {
  if (!Number.isInteger(level) || level < 1 || level > roster.maxLevel) {
    throw new Error('Cấp độ nằm ngoài giới hạn của bộ dữ liệu.');
  }

  const augments = resolveAugments(roster, augmentIds);
  if (!Array.isArray(emblemIds) || emblemIds.length > maxManualEmblems ||
      emblemIds.some((id) => !roster.emblemTraits?.includes(id))) {
    throw new Error('Chọn tối đa 3 Ấn có trong dữ liệu mùa.');
  }
  const size = level + bonusSlots(augments);
  const collad = new Set(colladIds);
  const locked = new Set(lockedIds);
  const known = new Map(roster.champions.map((champion) => [champion.id, champion]));
  if (locked.size > size || [...locked].some((id) => !known.has(id)) ||
      [...collad].some((id) => !known.get(id)?.colladEligible)) {
    throw new Error('Kiểm tra danh sách Collab và số tướng muốn giữ.');
  }

  const lockedSlots = [...locked].map((id) => championSlot(known.get(id)));
  if (new Set(lockedSlots).size < lockedSlots.length) {
    throw new Error('Các biến thể loại trừ nhau không thể cùng có mặt trong đội hình.');
  }

  const unlocked = new Set([...unlockedIds, ...locked]);
  const available = roster.champions.filter(({ id, unlockRequired }) => !unlockRequired || unlocked.has(id));
  if (new Set(available.map(championSlot)).size < size) {
    throw new Error('Chưa đủ tướng khả dụng cho cấp này. Hãy kiểm tra danh sách tướng đã mở khóa.');
  }

  const traitIndexes = new Map(roster.traits.map((trait, index) => [trait.id, index]));
  const emblems = new Map();
  const emblemTraits = [...emblemIds, ...augments.flatMap(({ emblem }) => emblem ? [emblem] : [])];
  for (const emblem of emblemTraits) {
    const index = traitIndexes.get(emblem);
    emblems.set(index, (emblems.get(index) ?? 0) + 1);
  }
  const references = metaReferences.map((reference) => ({
    ...reference,
    members: new Set(reference.champions),
  }));

  function effectiveCount(index, nativeCount, teamSize) {
    return nativeCount + Math.min(emblems.get(index) ?? 0, teamSize - nativeCount);
  }

  const contributions = roster.traits.map(({ id, thresholds }) => {
    const isCollad = id === colladId;
    const baseWeight = isCollad && mode === 'collad' ? 10 : isCollad ? 4.5 : 3.4;
    const focus = augments.filter(({ focusTrait }) => focusTrait === id).length +
      Number(emblemIds.includes(id));
    const weight = baseWeight + focus * 3;
    const collabBias = isCollad && mode === 'collad' ? 1.5 : 0;
    return Array.from({ length: size + 2 }, (_, count) => {
      const reached = thresholds.filter((threshold) => threshold <= count).length;
      const next = thresholds[reached];
      const previous = thresholds[reached - 1] ?? 0;
      const progress = next ? (count - previous) / (next - previous) : 0;
      return reached * weight + progress * (weight * 0.45) + (focus * 0.8 + collabBias) * count;
    });
  });
  const candidates = available.map((champion, index) => {
    const traits = collad.has(champion.id) && !champion.traits.includes(colladId)
      ? [...champion.traits, colladId]
      : champion.traits;
    const indexes = traits.map((id) => traitIndexes.get(id));
    const focusScore = augments.reduce((score, augment) =>
      score + (augment.focusChampion === champion.id ? 16 : 0) +
        (augment.focusCost === champion.cost ? 2 : 0), 0);
    return {
      ...champion, index, slot: championSlot(champion), focusScore,
      traitIndexes: indexes,
      affectedTraits: [...new Set([...indexes, ...emblems.keys()])],
      referenceIndexes: references.flatMap((reference, index) => reference.members.has(champion.id) ? [index] : []),
    };
  });

  const collabIndex = traitIndexes.get(colladId);
  const collabThresholds = roster.traits[collabIndex].thresholds;
  const collabSlots = new Set(ensureCollab
    ? candidates.filter(({ traitIndexes }) => traitIndexes.includes(collabIndex)).map(({ slot }) => slot)
    : []);

  function canAdd(team, champion) {
    return team.indices.every((index) => candidates[index].slot !== champion.slot);
  }

  function metaScore(index, shared) {
    const reference = references[index];
    if (shared < 2) return 0;
    return ((shared - 1) ** 2 / reference.champions.length) * (1.8 - reference.avg * 0.08);
  }

  function addChampion(team, champion) {
    const counts = team.counts.slice();
    let synergy = team.synergy;
    for (const index of champion.traitIndexes) counts[index] += 1;
    for (const index of champion.affectedTraits) {
      const before = effectiveCount(index, team.counts[index], team.indices.length);
      const after = effectiveCount(index, counts[index], team.indices.length + 1);
      synergy += contributions[index][after] - contributions[index][before];
    }
    const focus = team.focus + champion.focusScore;
    const referenceCounts = team.referenceCounts.slice();
    let metaAffinity = team.metaAffinity;
    let nearestReference = team.nearestReference;
    for (const index of champion.referenceIndexes) {
      referenceCounts[index] += 1;
      const score = metaScore(index, referenceCounts[index]);
      if (score > metaAffinity || (score > 0 && score === metaAffinity && index < nearestReference)) {
        metaAffinity = score;
        nearestReference = index;
      }
    }

    const tanks = team.tanks + Number(champion.role === 'tank');
    const carries = team.carries + Number(champion.role === 'carry');
    const support = team.support + Number(champion.role === 'support');
    const cost = team.cost + champion.cost;
    const indices = [...team.indices, champion.index].sort((a, b) => a - b);
    const costPenalty = Math.max(0, 9 - level) * 0.16;

    return {
      indices, counts, tanks, carries, support, cost, synergy, focus,
      referenceCounts, metaAffinity, nearestReference,
      openCollabSlots: team.openCollabSlots - Number(collabSlots.has(champion.slot)),
      score: metaAffinity + focus + synergy + roleScore(tanks, carries, support, Math.max(2, level)) - cost * costPenalty,
    };
  }

  function compare(a, b) {
    return Math.round((b.score - a.score) * 1e9) || a.cost - b.cost ||
      a.indices.join(',').localeCompare(b.indices.join(','));
  }

  const empty = {
    indices: [], counts: new Uint8Array(roster.traits.length), tanks: 0, carries: 0,
    support: 0, cost: 0, synergy: 0, focus: 0, score: 0,
    referenceCounts: new Uint8Array(references.length), metaAffinity: 0, nearestReference: -1,
    openCollabSlots: collabSlots.size,
  };
  const seed = candidates.filter(({ id }) => locked.has(id)).reduce(addChampion, empty);
  let beam = [seed];

  function possibleCollab(team) {
    const possibleNative = team.counts[collabIndex] + Math.min(team.openCollabSlots, size - team.indices.length);
    return effectiveCount(collabIndex, possibleNative, size);
  }

  let target = 0;
  if (ensureCollab) {
    const maximum = possibleCollab(seed);
    const reachable = collabThresholds.filter((threshold) => threshold <= maximum);
    target = (mode === 'collad' ? reachable.at(-1) : reachable[0]) ?? maximum;
  }

  // A bounded search keeps interactive response times usable for full-size rosters.
  for (let filled = locked.size; filled < size; filled += 1) {
    const next = new Map();
    for (const team of beam) {
      for (const champion of candidates) {
        if (!canAdd(team, champion)) continue;
        const expanded = addChampion(team, champion);
        // Keep space for a reachable Collab breakpoint even when other traits score higher at this step.
        if (target && possibleCollab(expanded) < target) continue;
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
      const count = effectiveCount(index, team.counts[index], team.indices.length);
      const reached = trait.thresholds.findLast((threshold) => threshold <= count) ?? 0;
      const next = trait.thresholds.find((threshold) => threshold > count) ?? null;
      return { id: trait.id, name: trait.name, count, reached, next, countBy: trait.countBy };
    });
  }

  function emblemHolders(team, retained = []) {
    const holders = [];
    for (const [index, total] of emblems) {
      const trait = roster.traits[index].id;
      const previous = new Set(retained.filter((holder) => holder.trait === trait).map(({ champion }) => champion));
      const eligible = team.indices.map((id) => candidates[id])
        .filter((champion) => !champion.traitIndexes.includes(index))
        .sort((a, b) => Number(previous.has(b.id)) - Number(previous.has(a.id)))
        .slice(0, total);
      for (const champion of eligible) {
        holders.push({ champion: champion.id, trait: roster.traits[index].id });
      }
    }
    return holders;
  }

  function collabMilestone(team) {
    const count = effectiveCount(collabIndex, team.counts[collabIndex], team.indices.length);
    return collabThresholds.findLast((threshold) => threshold <= count) ?? 0;
  }

  return selected.map((team) => {
    const traits = describeTraits(team);
    const holders = emblemHolders(team);
    const unusedEmblems = emblemTraits.slice();
    for (const { trait } of holders) unusedEmblems.splice(unusedEmblems.indexOf(trait), 1);
    const reference = references[team.nearestReference];
    const upgrade = level < roster.maxLevel && candidates
      .filter((champion) => canAdd(team, champion))
      .map((champion) => ({ champion, expanded: addChampion(team, champion) }))
      .sort((a, b) => (ensureCollab ? collabMilestone(b.expanded) - collabMilestone(a.expanded) : 0) ||
        compare(a.expanded, b.expanded))[0];

    return {
      champions: team.indices.map((index) => candidates[index].id),
      traits,
      cost: team.cost,
      emblemHolders: holders,
      unusedEmblems,
      metaReference: reference ? {
        name: reference.name, shared: team.referenceCounts[team.nearestReference],
        total: reference.champions.length,
      } : null,
      upgrade: upgrade ? {
        champion: upgrade.champion.id,
        emblemHolders: emblemHolders(upgrade.expanded, holders),
        traits: describeTraits(upgrade.expanded).filter((trait, index) => trait.reached > traits[index].reached),
      } : null,
    };
  });
}
