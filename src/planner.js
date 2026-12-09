import { bonusSlots, resolveAugmentEmblems, resolveAugments, traitLadderTarget } from './augments.js';
import { colladId, isNonUniqueTrait, traitProgress } from './roster.js';
import { carrierFit, carrierReason, emblemImpact, emblemRole, reviewEmblemCombat } from './emblem-planning.js';
import { unitCombatPower } from './combat.js';

export const modes = {
  balanced: 'Cân bằng',
  collad: 'Ưu tiên Collab',
};

const beamWidth = 64;
const resultLimit = 3;
export const maxManualEmblems = 3;

function shopPenalty(level, epic, legendary) {
  if (level < 7) return epic * 2 + legendary * 9;
  if (level === 7) return Math.max(0, epic - 2) * 1.5 + legendary * 3 + Math.max(0, legendary - 1) * 4;
  if (level === 8) return Math.max(0, legendary - 2) * 2;
  return 0;
}

function roleScore(tanks, carries, support, level) {
  const desiredTanks = level >= 6 ? 2 : 1;
  return Math.min(tanks, desiredTanks) * 2 + Math.min(carries, 2) * 2 +
    Math.min(support, 1) * 1.3;
}

export function championSlot({ id, exclusiveGroup }) {
  return exclusiveGroup ? `group:${exclusiveGroup}` : `champion:${id}`;
}
export const championSeats = ({ id }) => id === 'baron-nashor' ? 2 : 1;

export function suggestTeams(roster, {
  level, colladIds, lockedIds, unlockedIds = [], augmentIds = [], emblemIds = [], augmentEmblems,
  metaReferences = [], magicIds = [], meleeIds = [], unitGear = [], ensureCollab = false, mode,
}) {
  if (!Number.isInteger(level) || level < 1 || level > roster.maxLevel) {
    throw new Error('Cấp độ nằm ngoài giới hạn của bộ dữ liệu.');
  }

  const augments = resolveAugments(roster, augmentIds);
  const revealed = resolveAugmentEmblems(roster, augments, augmentEmblems);
  if (revealed.missing.length) throw new Error('Chọn Ấn đã nhận từ lõi trước khi xếp đội hình.');
  const ladder = traitLadderTarget(roster, augments);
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
  if ([...locked].reduce((sum, id) => sum + championSeats(known.get(id)), 0) > size) {
    throw new Error('Số ô của tướng muốn giữ vượt quá sức chứa của bàn.');
  }

  const lockedSlots = [...locked].map((id) => championSlot(known.get(id)));
  if (new Set(lockedSlots).size < lockedSlots.length) {
    throw new Error('Các biến thể loại trừ nhau không thể cùng có mặt trong đội hình.');
  }

  const unlocked = new Set([...unlockedIds, ...locked]);
  const available = roster.champions.filter(({ id, unlockRequired }) => !unlockRequired || unlocked.has(id));
  if (new Set(available.map(championSlot)).size + Number(available.some(({ id }) => id === 'baron-nashor')) < size) {
    throw new Error('Chưa đủ tướng khả dụng cho cấp này. Hãy kiểm tra danh sách tướng đã mở khóa.');
  }

  const traitIndexes = new Map(roster.traits.map((trait, index) => [trait.id, index]));
  const chosenEmblems = [...emblemIds, ...revealed.emblems];
  const manual = chosenEmblems.length > 0;
  const magic = new Set(magicIds);
  const melee = new Set(meleeIds);
  const gear = new Map(unitGear.map((entry) => [entry.id, entry]));
  const manualIndexes = new Set(chosenEmblems.map((id) => traitIndexes.get(id)));
  const manualBreakpoints = new Map([...manualIndexes].map((index) => [index,
    Array.from({ length: size + 2 }, (_, count) => roster.traits[index].thresholds.filter((step) => step <= count).length),
  ]));
  const emblems = new Map();
  const emblemTraits = [...chosenEmblems, ...augments.flatMap(({ emblem }) => emblem ? [emblem] : [])];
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

  const contributions = roster.traits.map((trait) => {
    const { id, thresholds } = trait;
    const isCollad = id === colladId;
    const solo = thresholds.length === 1 && thresholds[0] === 1;
    const baseWeight = isCollad && mode === 'collad' ? 10 : isCollad ? 4.5 : manual && solo ? 1.5 : 3.4;
    const hasChosenEmblem = chosenEmblems.includes(id);
    const focus = augments.filter(({ focusTrait }) => focusTrait === id).length + Number(hasChosenEmblem);
    const weight = baseWeight + focus * 3 + (hasChosenEmblem ? 2 : 0);
    const ladderWeight = ladder && isNonUniqueTrait(trait) ? 4 : 0;
    const collabBias = isCollad && mode === 'collad' ? 1.5 : 0;
    return Array.from({ length: size + 2 }, (_, count) => {
      const reached = thresholds.filter((threshold) => threshold <= count).length;
      const next = thresholds[reached];
      const previous = thresholds[reached - 1] ?? 0;
      const progress = next ? (count - previous) / (next - previous) : 0;
      return reached * weight + Number(reached > 0) * ladderWeight + progress * (weight * 0.45) + (focus * 0.8 + collabBias) * count;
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
    const stars = champion.cost <= 2 || (level >= 7 && champion.cost <= 3) ? 2 : 1;
    const power = unitCombatPower(champion, stars);
    return {
      ...champion, index, slot: championSlot(champion), seats: championSeats(champion), stars, power, focusScore,
      magic: magic.has(champion.id), melee: melee.has(champion.id),
      caster: gear.get(champion.id)?.caster ?? false,
      tankItems: gear.get(champion.id)?.tankItems ?? 0, damageItems: gear.get(champion.id)?.damageItems ?? 0,
      traitIndexes: indexes,
      affectedTraits: [...new Set([...indexes, ...emblems.keys()])],
      referenceIndexes: references.flatMap((reference, index) => reference.members.has(champion.id) ? [index] : []),
      compatibleEmblems: [...manualIndexes].filter((index) => !indexes.includes(index) &&
        champion.role === emblemRole(roster.traits[index].id)),
    };
  });

  const emblemTargets = [...manualIndexes].map((index) => ({
    index, thresholds: roster.traits[index].thresholds, quantity: emblems.get(index),
    nativeSlots: new Set(candidates.filter(({ traitIndexes }) => traitIndexes.includes(index)).map(({ slot }) => slot)),
    holderSlots: new Set(candidates.filter(({ traitIndexes }) => !traitIndexes.includes(index)).map(({ slot }) => slot)),
  }));

  function possibleEmblems(team, boardSize) {
    const remaining = boardSize - team.seats;
    const slots = team.indices.map((index) => candidates[index].slot);
    let types = 0;
    let depth = 0;
    for (const { index, thresholds, quantity, nativeSlots, holderSlots } of emblemTargets) {
      const freeNative = nativeSlots.size - slots.filter((slot) => nativeSlots.has(slot)).length;
      const freeHolders = holderSlots.size - slots.filter((slot) => holderSlots.has(slot)).length;
      const minimum = team.counts[index] + Math.max(0, remaining - freeHolders);
      const maximum = team.counts[index] + Math.min(remaining, freeNative);
      let bestTier = 0;
      for (const [tier, milestone] of thresholds.entries()) {
        // A holder needs an open team slot and the native count must sit below the milestone.
        if (milestone <= boardSize && Math.max(minimum, milestone - quantity) <= Math.min(maximum, milestone - 1, boardSize - 1)) bestTier = tier + 1;
      }
      types += Number(bestTier > 0);
      depth += bestTier;
    }
    return { types, depth };
  }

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
    return ((shared - 1) ** 2 / (reference.total ?? reference.champions.length)) * (1.8 - (reference.avg ?? 4.5) * 0.08);
  }

  function addChampion(team, champion) {
    const counts = team.counts.slice();
    let synergy = team.synergy;
    for (const index of champion.traitIndexes) counts[index] += 1;
    for (const index of champion.affectedTraits) {
      const before = effectiveCount(index, team.counts[index], team.indices.length);
      const after = effectiveCount(index, counts[index], team.indices.length + 1);
      synergy += contributions[index][after] - contributions[index][before];
      const milestones = manualBreakpoints.get(index);
      if (milestones) {
        // Credit only the breakpoints created by a selected emblem.
        const gain = (withEmblem, native) => (milestones[withEmblem] - milestones[native]) * (5 + milestones[withEmblem] * 4);
        synergy += gain(after, counts[index]) - gain(before, team.counts[index]);
      }
    }
    const compatible = manual ? team.compatible.slice() : team.compatible;
    let holderFit = team.holderFit;
    for (const index of champion.compatibleEmblems) {
      compatible[index] += 1;
      if (compatible[index] <= emblems.get(index)) holderFit += 1.9;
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
    const seats = team.seats + champion.seats;
    const strongestTank = Math.max(team.strongestTank, champion.role === 'tank' ? champion.power.defense : 0);
    const strongestCarry = Math.max(team.strongestCarry, champion.role === 'carry' ? champion.power.damage : 0);
    const indices = [...team.indices, champion.index].sort((a, b) => a - b);
    const epic = team.epic + Number(champion.cost === 4 && !locked.has(champion.id));
    const legendary = team.legendary + Number(champion.cost > 4 && !locked.has(champion.id));
    const costPenalty = Math.max(0, 9 - level) * 0.16;
    const roles = roleScore(tanks, carries, support, Math.max(2, level));
    const balance = manual ? Math.min(tanks, level >= 5 ? 2 : 1) * 1.8 + Math.min(carries, 1) * 2 : 0;
    const rarity = manual ? shopPenalty(level + Number(indices.length > size), epic, legendary) : 0;

    return {
      indices, counts, tanks, carries, support, cost, seats, strongestTank, strongestCarry, synergy, focus, compatible, holderFit, epic, legendary,
      referenceCounts, metaAffinity, nearestReference,
      openCollabSlots: team.openCollabSlots - Number(collabSlots.has(champion.slot)),
      score: metaAffinity * 0.38 + focus + synergy + roles + balance + holderFit +
        2.1 * Math.min(strongestTank, strongestCarry) + strongestTank + strongestCarry - cost * costPenalty - rarity,
    };
  }

  function compare(a, b) {
    return Math.round((b.score - a.score) * 1e9) || a.cost - b.cost ||
      a.indices.join(',').localeCompare(b.indices.join(','));
  }

  function rankEmblemPaths(teams, boardSize) {
    const desiredTanks = boardSize >= 5 ? 2 : 1;
    return teams.map((team) => {
      const missingRoles = Math.max(0, desiredTanks - team.tanks) + Number(team.carries === 0);
      const ready = missingRoles <= boardSize - team.seats;
      return { team, ...possibleEmblems(team, boardSize), ready };
    }).sort((a, b) => b.types - a.types || Number(b.ready) - Number(a.ready) || b.depth - a.depth || compare(a.team, b.team))
      .map(({ team }) => team);
  }

  const empty = {
    indices: [], counts: new Uint8Array(roster.traits.length), tanks: 0, carries: 0,
    support: 0, cost: 0, seats: 0, strongestTank: 0, strongestCarry: 0, synergy: 0, focus: 0, score: 0,
    compatible: new Uint8Array(roster.traits.length), holderFit: 0, epic: 0, legendary: 0,
    referenceCounts: new Uint8Array(references.length), metaAffinity: 0, nearestReference: -1,
    openCollabSlots: collabSlots.size,
  };
  const seed = candidates.filter(({ id }) => locked.has(id)).reduce(addChampion, empty);
  let beam = [seed];

  function possibleCollab(team) {
    const availableSeats = size - team.seats;
    const possibleNative = team.counts[collabIndex] + Math.min(team.openCollabSlots, availableSeats);
    return effectiveCount(collabIndex, possibleNative, team.indices.length + availableSeats);
  }

  let target = 0;
  if (ensureCollab) {
    const maximum = possibleCollab(seed);
    const reachable = collabThresholds.filter((threshold) => threshold <= maximum);
    target = (mode === 'collad' ? reachable.at(-1) : reachable[0]) ?? maximum;
  }

  // A bounded search keeps interactive response times usable for full-size rosters.
  for (let filled = seed.seats; filled < size; filled += 1) {
    const next = new Map();
    for (const team of beam) {
      if (team.seats === size) {
        next.set(team.indices.join(','), team);
        continue;
      }
      for (const champion of candidates) {
        if (team.seats + champion.seats > size || !canAdd(team, champion)) continue;
        const expanded = addChampion(team, champion);
        // Keep space for a reachable Collab breakpoint even when other traits score higher at this step.
        if (target && possibleCollab(expanded) < target) continue;
        const key = expanded.indices.join(',');
        if (!next.has(key)) next.set(key, expanded);
      }
    }
    const ranked = manual ? rankEmblemPaths([...next.values()], size) : [...next.values()].sort(compare);
    beam = ranked.slice(0, beamWidth);
    if (manual && filled + 1 < size) {
      // Reserve search branches that are building toward a selected trait before its next breakpoint.
      const generalSlots = beamWidth / 2;
      const perTrait = Math.floor(generalSlots / manualIndexes.size);
      const kept = new Set(beam.slice(0, generalSlots));
      for (const index of manualIndexes) {
        const partial = ranked.filter((team) => team.counts[index] > 0);
        let added = 0;
        for (const team of partial) {
          if (kept.has(team)) continue;
          kept.add(team);
          added += 1;
          if (added === perTrait) break;
        }
      }
      beam = [...kept];
    }
  }

  beam = beam.filter(({ seats }) => seats === size);
  if (beam.length) {
    const ranked = beam.map((team) => {
      const holders = emblemHolders(team);
      const plan = describeEmblems(team, holders);
      const review = reviewEmblemCombat(team.indices.map((index) => candidates[index]), level, holders);
      return { team, activated: plan.filter(({ gain }) => gain).length, depth: plan.reduce((sum, { gain, tier }) => sum + (gain ? tier : 0), 0),
        roles: Number(review.frontline) + Number(review.damage), score: team.score + review.score * 3.2 };
    }).sort((a, b) => b.activated - a.activated ||
      (mode === 'collad' && !ensureCollab ? b.team.counts[collabIndex] - a.team.counts[collabIndex] : 0) ||
      b.roles - a.roles || b.depth - a.depth || b.score - a.score || compare(a.team, b.team));
    beam = ranked.filter(({ activated }) => activated === ranked[0].activated).map(({ team }) => team);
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

  function describeTraits(team, holders) {
    const equipped = new Map();
    for (const { trait } of holders) equipped.set(trait, (equipped.get(trait) ?? 0) + 1);
    return roster.traits.map((trait, index) => {
      const count = team.counts[index] + (equipped.get(trait.id) ?? 0);
      return traitProgress(trait, count);
    });
  }

  function emblemHolders(team, retained = []) {
    const holders = [];
    const load = new Map();
    const members = team.indices.map((id) => candidates[id]);
    const order = [...emblems].sort(([a], [b]) => team.counts[b] - team.counts[a]);
    for (const [index, total] of order) {
      const trait = roster.traits[index].id;
      const previous = new Set(retained.filter((holder) => holder.trait === trait).map(({ champion }) => champion));
      const rating = (unit) => Number(previous.has(unit.id)) * 20 + (manualIndexes.has(index)
        ? carrierFit(trait, unit, load.get(unit.id) ?? 0) : -(load.get(unit.id) ?? 0) * 2.5);
      const eligible = members.filter((champion) => !champion.traitIndexes.includes(index) && (load.get(champion.id) ?? 0) < 3)
        .sort((a, b) => rating(b) - rating(a))
        .slice(0, total);
      for (const champion of eligible) {
        holders.push({ champion: champion.id, trait });
        load.set(champion.id, (load.get(champion.id) ?? 0) + 1);
      }
    }
    return holders;
  }

  function describeEmblems(team, holders) {
    return emblemTargets.map(({ index, thresholds }) => {
      const { id } = roster.traits[index];
      const carriers = holders.filter(({ trait }) => trait === id).map(({ champion }) => ({ champion,
        reason: carrierReason(id, candidates.find((unit) => unit.id === champion)) }));
      return { id, carriers, ...emblemImpact(thresholds, team.counts[index], carriers.length) };
    });
  }

  function collabMilestone(team) {
    const count = effectiveCount(collabIndex, team.counts[collabIndex], team.indices.length);
    return collabThresholds.findLast((threshold) => threshold <= count) ?? 0;
  }

  return selected.map((team) => {
    const holders = emblemHolders(team);
    const traits = describeTraits(team, holders);
    const unusedEmblems = emblemTraits.slice();
    for (const { trait } of holders) unusedEmblems.splice(unusedEmblems.indexOf(trait), 1);
    const reference = references[team.nearestReference];
    const expansions = level < roster.maxLevel ? candidates
      .filter((champion) => champion.seats === 1 && canAdd(team, champion))
      .map((champion) => ({ champion, expanded: addChampion(team, champion) })) : [];
    const nextTeam = manual ? rankEmblemPaths(expansions.map(({ expanded }) => expanded), size + 1)[0] : null;
    const upgrade = manual ? expansions.find(({ expanded }) => nextTeam === expanded)
      : expansions.sort((a, b) => (ensureCollab ? collabMilestone(b.expanded) - collabMilestone(a.expanded) : 0) || compare(a.expanded, b.expanded))[0];
    const upgradeHolders = upgrade ? emblemHolders(upgrade.expanded, holders) : [];

    return {
      champions: team.indices.map((index) => candidates[index].id),
      traits,
      cost: team.cost,
      emblemHolders: holders,
      ...(manual ? { emblemPlan: describeEmblems(team, holders) } : {}),
      combat: reviewEmblemCombat(team.indices.map((index) => candidates[index]), size, holders),
      unusedEmblems,
      metaReference: reference ? {
        name: reference.name, shared: team.referenceCounts[team.nearestReference],
        total: reference.total ?? reference.champions.length,
      } : null,
      upgrade: upgrade ? {
        champion: upgrade.champion.id,
        emblemHolders: upgradeHolders,
        traits: describeTraits(upgrade.expanded, upgradeHolders).filter((trait, index) => trait.reached > traits[index].reached),
      } : null,
    };
  });
}
