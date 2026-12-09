import game from './set19-game-data.json' with { type: 'json' };

const itemByName = new Map(Object.values(game.items).map((item) => [item.en, item]));
export const openingComponents = Object.fromEntries(Object.entries({
  sword: 'BFSword', bow: 'RecurveBow', rod: 'NeedlesslyLargeRod', tear: 'TearOfTheGoddess',
  vest: 'ChainVest', cloak: 'NegatronCloak', belt: 'GiantsBelt', gloves: 'SparringGloves',
  spatula: 'Spatula', pan: 'FryingPan',
}).map(([key, id]) => [key, game.items[`DA_Component_${id}`]]));

// Recipes from the Set 19.1 community snapshot linked in the README.
const normalRecipes = [
  ['sword sword', 'Deathblade', 'physical'],
  ['sword bow', 'Giant Slayer', 'flex'],
  ['sword rod', 'Hextech Gunblade', 'magic'],
  ['sword tear', 'Spear of Shojin', 'mana'],
  ['sword vest', 'Edge of Night', 'fighter'],
  ['sword cloak', 'Bloodthirster', 'fighter'],
  ['sword belt', "Sterak's Gage", 'fighter'],
  ['sword gloves', 'Infinity Edge', 'physical'],
  ['bow bow', 'Red Buff', 'attack'],
  ['bow rod', "Guinsoo's Rageblade", 'attack'],
  ['bow tear', 'Void Staff', 'magic'],
  ['bow vest', "Titan's Resolve", 'fighter'],
  ['bow cloak', "Kraken's Fury", 'physical'],
  ['bow belt', "Nashor's Tooth", 'mana'],
  ['bow gloves', 'Last Whisper', 'physical'],
  ['rod rod', "Rabadon's Deathcap", 'magic'],
  ['rod tear', "Archangel's Staff", 'magic'],
  ['rod vest', 'Crownguard', 'tank'],
  ['rod cloak', 'Ionic Spark', 'tank'],
  ['rod belt', 'Morellonomicon', 'magic'],
  ['rod gloves', 'Jeweled Gauntlet', 'magic'],
  ['tear tear', 'Blue Buff', 'mana'],
  ['tear vest', "Protector's Vow", 'tank'],
  ['tear cloak', 'Adaptive Helm', 'tank'],
  ['tear belt', 'Spirit Visage', 'tank'],
  ['tear gloves', 'Hand Of Justice', 'fighter'],
  ['vest vest', 'Bramble Vest', 'tank'],
  ['vest cloak', 'Gargoyle Stoneplate', 'tank'],
  ['vest belt', 'Sunfire Cape', 'tank'],
  ['vest gloves', 'Steadfast Heart', 'tank'],
  ['cloak cloak', "Dragon's Claw", 'tank'],
  ['cloak belt', 'Evenshroud', 'tank'],
  ['cloak gloves', 'Quicksilver', 'attack', 'Áo Choàng Thủy Ngân'],
  ['belt belt', "Warmog's Armor", 'tank'],
  ['belt gloves', "Striker's Flail", 'flex'],
  ['gloves gloves', "Thief's Gloves", 'thief', 'Găng Đạo Tặc'],
];

export const openingGear = new Map(normalRecipes.map(([, en, kind, name]) =>
  [en, { ...(itemByName.get(en) ?? { en, name }), kind }]));

const emblemRecipes = {
  'pan rod': 'arcanist', 'pan vest': 'bodyguard', 'pan belt': 'frontman', 'pan sword': 'hitmaker',
  'pan cloak': 'slayer', 'pan tear': 'prodigy', 'pan gloves': 'renegade', 'pan bow': 'swiftstriker',
  'spatula gloves': 'rock', 'spatula vest': 'heartsteel', 'spatula belt': 'illbeats', 'spatula cloak': 'ionic-spark',
  'spatula rod': 'k-da', 'spatula tear': 'beach-pop', 'spatula sword': 'pentakill', 'spatula bow': 'classical',
};

export const openingRecipes = [
  ...normalRecipes.map(([pair, en]) => ({ pair: pair.split(' '), gear: openingGear.get(en) })),
  ...Object.entries(emblemRecipes).map(([pair, trait]) => ({ pair: pair.split(' '), trait })),
  { pair: ['spatula', 'spatula'], slots: 1, gear: { name: 'Vương Miện Chiến Thuật' } },
  { pair: ['spatula', 'pan'], slots: 1, gear: { name: 'Áo Choàng Chiến Thuật' } },
  { pair: ['pan', 'pan'], slots: 1, gear: { name: 'Khiên Chiến Thuật' } },
];

// Guaranteed rewards usable at 2-1. Unrevealed rewards never enter the board or inventory.
const crownRewards = {
  'arcanist': ['swain', 'Jeweled Gauntlet'], 'beach-pop': ['syndra', 'Blue Buff'],
  choreographer: ['syndra', 'Adaptive Helm'], classical: ['nasus', 'Gargoyle Stoneplate'],
  heartsteel: ['k-sante', 'Steadfast Heart'], hitmaker: ['senna', 'Infinity Edge'],
  illbeats: ['draven', 'Spear of Shojin'], 'ionic-spark': ['elise', 'cloak'],
  jazz: ['galio', 'Spirit Visage'], 'k-da': ['neeko', 'rod'], pentakill: ['gnar', 'bow'],
  renegade: ['qiyana', 'Hand Of Justice'], rock: ['camille', 'Hand Of Justice'],
  slayer: ['camille', "Titan's Resolve"], swiftstriker: ['bard', "Rabadon's Deathcap"],
  'true-damage': ['senna', 'Infinity Edge'],
};

export const openingAugmentRewards = {
  ...Object.fromEntries(Object.entries(crownRewards).map(([id, [unit, loot]]) =>
    [`${id}-crown`, { units: [unit], loot }])),
  'armed-and-generous': { loot: 'Hextech Gunblade' },
  'backup-bows': { loot: 'bow' },
  'band-of-thieves': { loot: "Thief's Gloves" },
  'band-of-thieves-ii': { loot: "Thief's Gloves", amount: 2 },
  'big-solo': { units: ['sett', 'kayn', 'ezreal'] },
  'carve-a-path': { loot: 'sword' },
  'cooking-pot': { loot: 'pan' },
  'cry-me-a-river': { loot: 'tear' },
  'deadlier-blades': { loot: 'Deathblade' },
  'deadlier-caps': { loot: "Rabadon's Deathcap" },
  'death-by-a-thousand-cuts': { units: ['ziggs', 'yunara'] },
  'dig-on-this': { units: ['lucian', 'galio'] },
  'espresso': { loot: 'bow' },
  'extra-buckles': { loot: 'belt' },
  'flowing-tears': { loot: 'tear' },
  'gathering-storm': { units: ['olaf', 'gnar', 'karthus'] },
  'heart-of-steel': { loot: 'Steadfast Heart' },
  'lucky-gloves': { loot: 'gloves', amount: 2 },
  'reroll-exe': { units: ['ziggs', 'ziggs', 'ziggs'] },
  'small-squad': { units: ['sett', 'ezreal'] },
  'speedy-double-kill': { loot: "Guinsoo's Rageblade" },
  'spirit-of-redemption': { loot: 'Spirit Visage' },
  'star-power': { units: ['lillia', 'neeko'] },
  'u-r-f': { loot: 'spatula' },
  'unearthed-treasure': { units: ['taric', 'zoe', 'renekton'] },
};

export const openingDeferred = new Set([
  'caretaker-s-favor', 'world-tour', 'latent-forge', 'infinity-protection', 'future-focused',
  'time-skip', 'comeback-story', 'capital-gains', 'capital-gains-ii', 'tactician-s-kitchen',
]);

export const openingFrontAugments = new Set([
  'bodyguard-training', 'armor-stand', 'sacrificial-dummy', 'the-tower', 'electrocharge', 'electrocharge-ii',
]);

export const openingRandomLoot = new Set([
  'item-grab-bag', 'iron-assets', 'component-quest', 'forged-in-strength', 'golden-gamble',
  'living-forge', 'radiant-relics', 'woven-magic', 'buried-treasures-iii',
  'pandora-s-items', 'pandora-s-items-ii', 'pandora-s-items-iii', 'we-stick-together', 'component-buffet',
]);

export const openingRandomUnits = new Set([
  'backline-blueprint', 'birthday-reunion', 'booster-box', 'booster-pack', 'build-a-bud', 'caretaker-s-ally',
  'champ-delivery', 'champion-airdrop', 'cluttered-mind', 'frontline-foundation', 'kick-start', 'one-twos-three',
  'star-of-the-show', 'warpath', 'worth-the-wait', 'worth-the-wait-ii',
]);
