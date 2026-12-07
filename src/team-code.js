import gameData from './set19-game-data.json' with { type: 'json' };

const plannerSlots = 10;

export function teamCode(roster, championIds) {
  if (roster.portraitSet !== 'tft-set-19' || !championIds.length || championIds.length > plannerSlots) return null;
  const codes = championIds.map((id) => Object.hasOwn(gameData.champions, id) ? gameData.champions[id].code : null);
  if (codes.some((code) => typeof code !== 'string' || !/^[0-9a-f]{3}$/.test(code) || code === '000') ||
      new Set(codes).size !== codes.length) return null;
  return `02${codes.join('').padEnd(plannerSlots * 3, '0')}TFTSet19`;
}
