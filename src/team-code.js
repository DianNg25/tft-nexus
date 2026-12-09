import gameData from './set19-game-data.json' with { type: 'json' };

const plannerSlots = 10;

export function teamCode(roster, championIds) {
  if (roster.portraitSet !== 'tft-set-19' || !championIds.length || championIds.length > plannerSlots) return null;
  const codes = championIds.map((id) => Object.hasOwn(gameData.champions, id) ? gameData.champions[id].code : null);
  if (codes.some((code) => typeof code !== 'string' || !/^[0-9a-f]{3}$/.test(code) || code === '000') ||
      new Set(codes).size !== codes.length) return null;
  return `02${codes.join('').padEnd(plannerSlots * 3, '0')}TFTSet19`;
}

export function teamIdsFromCode(roster, code) {
  if (roster.portraitSet !== 'tft-set-19' || typeof code !== 'string' || !/^02[0-9a-f]{30}TFTSet19$/i.test(code)) return null;
  const codes = code.slice(2, 32).toLowerCase().match(/.{3}/g).filter((entry) => entry !== '000');
  const available = new Map(roster.champions.map(({ id }) => [gameData.champions[id]?.code, id]));
  const ids = codes.map((entry) => available.get(entry));
  return ids.every(Boolean) && new Set(ids).size === ids.length ? ids : null;
}
