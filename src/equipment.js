import gameData from './set19-game-data.json' with { type: 'json' };
import { closestBuild } from './meta.js';
import { defensiveGear, tankGear } from './item-roles.js';
import { compatibleDamageGear } from './combat.js';

function itemKey(name) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const itemsByName = new Map(Object.values(gameData.items).map((item) => [itemKey(item.en), item]));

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
        [team.hero?.id === id ? team.hero.gear : undefined, 'Theo mẫu lõi tướng'],
        [match?.gear?.get(id), exactBuild ? 'Theo đội hình meta' : 'Theo đội hình meta gần nhất'],
        [meta?.bestGear?.get(id), 'Theo thống kê của tướng'],
        [fromClient, 'Theo dữ liệu mùa'],
        [fallback, 'Theo vai trò chống chịu'],
      ];
      for (const [names, source] of candidates) {
        const items = (names ?? []).filter((name) => !/ emblem$/i.test(name))
          .map((name) => itemsByName.get(itemKey(name))).filter(Boolean)
          .filter((item) => exactBuild || role !== 'Chủ lực' || team.hero?.id === id || !meta?.roles.has(id) ||
            compatibleDamageGear({ magic: meta.magic.has(id) }, item.en))
          .filter((item) => exactBuild || role !== 'Chống chịu' || defensiveGear.has(item.en)).slice(0, slots);
        if (!items.length) continue;
        used.add(id);
        result.push({ champion: id, role, source, items });
        return;
      }
    }
  }

  const byRole = (role) => ranked.filter((champion) => champion.role === role).map(({ id }) => id);
  const referenceRole = (ids, role) => (ids ?? []).filter((id) => exactBuild || known.get(id)?.role === role);
  addGroup(exactBuild?.assessment?.carries ?? team.combat?.carries ?? [...referenceRole(match?.carries, 'carry'), ...byRole('carry')], 'Chủ lực');
  addGroup(exactBuild?.assessment?.tanks ?? team.combat?.tanks ?? [...referenceRole(match?.tanks, 'tank'), ...byRole('tank')], 'Chống chịu', tankGear);
  if (!result.length) addGroup(byRole('support'), 'Hỗ trợ');
  return result;
}
