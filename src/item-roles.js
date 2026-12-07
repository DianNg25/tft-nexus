export const tankGear = ['Gargoyle Stoneplate', "Warmog's Armor", 'Spirit Visage'];

export const defensiveGear = new Set([
  ...tankGear, 'Adaptive Helm', 'Bramble Vest', 'Crownguard', "Dragon's Claw", 'Evenshroud', 'Ionic Spark',
  "Protector's Vow", 'Radiant Gargoyle Stoneplate', 'Steadfast Heart', "Sterak's Gage", 'Sunfire Cape', "Titan's Resolve",
]);

const damageGear = new Set([
  "Archangel's Staff", 'Dawncore', 'Gold Collector', 'Bloodthirster', 'Blue Buff', 'Deathblade', 'Giant Slayer',
  "Guinsoo's Rageblade", 'Hand Of Justice', 'Hextech Gunblade', 'Infinity Edge', 'Jeweled Gauntlet', "Kraken's Fury",
  'Last Whisper', 'Morellonomicon', "Nashor's Tooth", "Rabadon's Deathcap", 'Red Buff', 'Spear of Shojin',
  "Sterak's Gage", "Striker's Flail", "Titan's Resolve", 'Void Staff',
]);

export function damageItemCount(items) {
  return items.filter((item) => damageGear.has(item.replace(/^Radiant /, ''))).length;
}
