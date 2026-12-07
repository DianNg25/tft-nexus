export const boardColumns = 7;
export const boardRows = 4;

const centers = [3, 2, 4, 1, 5, 0, 6];
const corners = [6, 0, 5, 1, 4, 2, 3];

export function suggestPositions(champions, { build, melee = new Set(), exactBuild = false } = {}) {
  const cells = Array(boardColumns * boardRows).fill(null);
  const tanks = new Set(build?.tanks);
  const carries = new Set(build?.carries);
  const firstPriority = (unit) => tanks.has(unit.id) || carries.has(unit.id) ? 0 : 1;
  const assigned = Array(boardRows).fill(0);

  function referencePosition(unit) {
    const position = build?.positions?.get(unit.id);
    if (!position || exactBuild) return position;
    const [row] = position;
    if (unit.role === 'tank') return row < 2 ? position : undefined;
    if (melee.has(unit.id)) return row < 3 ? position : undefined;
    return row >= (unit.role === 'support' ? 1 : 2) ? position : undefined;
  }

  const referenced = new Map(champions.map((unit) => [unit.id, referencePosition(unit)]));
  const frontlinePriority = (unit) => Number(!exactBuild && unit.role === 'tank');
  const hasPosition = (unit) => Number(Boolean(referenced.get(unit.id)));
  const sorted = [...champions].sort((a, b) => frontlinePriority(b) - frontlinePriority(a) ||
    hasPosition(b) - hasPosition(a) || firstPriority(a) - firstPriority(b) || b.cost - a.cost);

  for (const unit of sorted) {
    const row = unit.role === 'tank' || (exactBuild && tanks.has(unit.id)) ? 0
      : melee.has(unit.id) ? 1 : unit.role === 'support' ? 2 : 3;
    const columns = row === 3 ? corners : centers;
    const [targetRow, targetColumn] = referenced.get(unit.id) ?? [row, columns[assigned[row] % boardColumns]];
    const targetX = targetColumn + targetRow % 2 / 2;
    let closest = -1;
    let distance = Infinity;
    for (let index = 0; index < cells.length; index += 1) {
      if (cells[index]) continue;
      const y = Math.floor(index / boardColumns);
      const x = index % boardColumns + y % 2 / 2;
      const score = Math.abs(y - targetRow) * 4 + Math.abs(x - targetX);
      if (score >= distance) continue;
      closest = index;
      distance = score;
    }
    if (closest < 0) break;
    cells[closest] = unit.id;
    assigned[Math.floor(closest / boardColumns)] += 1;
  }
  return cells;
}
