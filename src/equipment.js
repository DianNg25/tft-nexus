import gameData from './set19-game-data.json' with { type: 'json' };

function itemKey(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const itemsByName = new Map(Object.values(gameData.items).map((item) => [itemKey(item.en), item]));
const tankGear = ['Gargoyle Stoneplate', "Warmog's Armor", 'Spirit Visage'];

function closestBuild(meta, championIds) {
  if (!meta) return undefined;
  const ids = new Set(championIds);
  const minimum = Math.max(3, Math.ceil(ids.size / 2));
  return meta.comps.map((comp) => ({ comp, shared: comp.champions.filter((id) => ids.has(id)).length }))
    .filter(({ shared }) => shared >= minimum)
    .sort((a, b) => b.shared - a.shared || a.comp.avg - b.comp.avg)[0]?.comp;
}

export function recommendEquipment(roster, team, meta, exactBuild) {
  if (roster.portraitSet !== 'tft-set-19') return [];
  const match = exactBuild ?? closestBuild(meta, team.champions);
  const known = new Map(roster.champions.map((champion) => [champion.id, champion]));
  const members = new Set(team.champions);
  const ranked = team.champions.map((id) => known.get(id)).sort((a, b) => b.cost - a.cost);
  const used = new Set();
  const result = [];

  function addGroup(ids, role, fallback = []) {
    for (const id of new Set(ids)) {
      if (!members.has(id) || used.has(id)) continue;
      const slots = 3 - (team.emblemHolders ?? []).filter(({ champion }) => champion === id).length;
      if (slots <= 0) continue;
      const fromClient = (gameData.champions[id]?.recommendedItems ?? []).map((item) => gameData.items[item]?.en).filter(Boolean);
      const candidates = [
        [match?.gear?.get(id), exactBuild ? 'Theo đội hình meta' : 'Theo đội hình meta gần nhất'],
        [meta?.bestGear?.get(id), 'Theo thống kê của tướng'],
        [fromClient, 'Theo dữ liệu mùa'],
        [fallback, 'Theo vai trò chống chịu'],
      ];
      for (const [names, source] of candidates) {
        const items = (names ?? []).filter((name) => !/ emblem$/i.test(name))
          .map((name) => itemsByName.get(itemKey(name))).filter(Boolean).slice(0, slots);
        if (!items.length) continue;
        used.add(id);
        result.push({ champion: id, role, source, items });
        return;
      }
    }
  }

  const byRole = (role) => ranked.filter((champion) => champion.role === role).map(({ id }) => id);
  addGroup([...(match?.carries ?? []), ...byRole('carry')], 'Chủ lực');
  addGroup([...(match?.tanks ?? []), ...byRole('tank')], 'Chống chịu', tankGear);
  if (!result.length) addGroup(byRole('support'), 'Hỗ trợ');
  return result;
}
