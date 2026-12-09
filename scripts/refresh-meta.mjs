import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseAst } from 'rollup/parseAst';
import { metaSource } from '../src/meta.js';
import { teamIdsFromCode } from '../src/team-code.js';
import { set19Roster as roster } from '../src/set19-roster.js';

const communityUrl = 'https://raw.githubusercontent.com/dinhquangminh628/doi-hinh-tft-set-19/main/index.html';
const [rankedFile = metaSource, communityFile = communityUrl] = process.argv.slice(2);
const run = promisify(execFile);

async function readSource(location) {
  if (!location.startsWith('https://')) return readFile(location, 'utf8');
  const { stdout } = await run('curl', ['-fsSL', '--max-time', '20', '--', location], { maxBuffer: 16 * 1024 * 1024 });
  return stdout;
}

function columns(entry, names) {
  return Object.fromEntries(names.filter((key) => Object.hasOwn(entry, key)).map((key) => [key, entry[key]]));
}

function recorded(entry) {
  const members = entry.core ?? entry.final;
  return {
    ...columns(entry, ['name', 'avg', 'top4', 'n', 'carry', 'tank', 'augs', 'opts']),
    ...(entry.core ? { core: members } : { final: members }),
    pos: columns(entry.pos ?? {}, members),
    stars: columns(entry.stars ?? {}, members),
    items: Object.fromEntries(Object.entries(entry.items ?? {}).map(([unit, { i }]) => [unit, { i }])),
  };
}

// Parse just the published literals. The source page's images and scripts are not included.
function communityGuides(html, patch, recordedAt) {
  const script = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1]).find((body) => body.includes('var CATEGORIES'));
  if (!script) throw new Error('Không tìm thấy dữ liệu đội hình Việt.');
  const values = new Map(parseAst(script).body.filter(({ type }) => type === 'VariableDeclaration')
    .flatMap(({ declarations }) => declarations).map(({ id, init }) => [id.name, init]));
  const date = values.get('TIER_UPDATED')?.value;
  const [day, month, year] = (date ?? '').split('/');
  const updated = `${year}-${month}-${day}`;
  const distance = Math.abs(Date.parse(recordedAt) - Date.parse(`${updated}T00:00:00+07:00`));
  if (!Number.isFinite(distance) || distance > 3 * 24 * 60 * 60 * 1000) {
    throw new Error('Ngày của hai nguồn cách nhau quá xa để xác nhận cùng patch.');
  }
  const property = (node, name) => node?.properties?.find(({ key }) => (key.name ?? key.value) === name)?.value;
  const heroes = {
    renekton: 'lifeguard-on-duty', olaf: 'axe-crescendo', kennen: 'he-s-electric', lillia: 'dancin-n-prancin',
    sett: 'punch-line', annie: 'tibbers-i-can-t-see-the-stage', elise: 'bite-marks',
  };
  const leads = {
    'Rock': 'varus', 'Ionic Spark': 'jinx', 'Heartsteel': 'ezreal', 'Cổ Phong': 'xayah', Pentakill: 'karthus',
    'K/DA': 'akali', 'Beach Pop': 'taliyah', 'K/DA Reroll': 'evelynn', 'Hyperpop Reroll': 'ziggs',
    'Renata Vệ Quân': 'renata-glasc',
  };
  const entries = values.get('CATEGORIES').elements.flatMap((group) => property(group, 'comps').elements).filter(Boolean);
  const comps = entries.flatMap((entry) => {
    const name = property(entry, 'name')?.value;
    const champions = teamIdsFromCode(roster, property(entry, 'code')?.value);
    if (!name || !champions?.length || /\bCollab\b/i.test(name)) return [];
    const tier = property(entry, 'tier')?.value;
    const level = property(entry, 'level')?.value;
    const first = [...roster.champions].sort((a, b) => b.name.length - a.name.length)
      .find((unit) => champions.includes(unit.id) && (name === unit.name || name.startsWith(`${unit.name} `)));
    const lead = leads[name] ?? first?.id;
    const required = name.endsWith(' Anh Hùng') ? heroes[lead] : undefined;
    if (name.endsWith(' Anh Hùng') && !required) return [];
    return [{ name, tier, level, champions, lead, required }];
  });
  if (!comps.length) throw new Error('Không có mã đội hình Set 19 hợp lệ trong nguồn cộng đồng.');
  return { patch, updated, comps };
}

const [rankedText, community] = await Promise.all([readSource(rankedFile), readSource(communityFile)]);
const { updated, euw, units, best, comps } = JSON.parse(rankedText);
if (euw?.season !== 'set19' || !/^19\.\d+(?:\.\d+)?[a-z]?$/.test(euw.patch) ||
    !Number.isFinite(Date.parse(updated)) || !euw.comps?.length || !comps?.length) {
  throw new Error('Nguồn thống kê không có dữ liệu Mùa 19 hợp lệ.');
}
const snapshot = { updated, euw: columns(euw, ['season', 'patch']), units: units.map(({ n, role }) => ({ n, role: { raw: role?.raw } })),
  best, comps: comps.map(recorded) };
const supplements = {
  euw: { ...columns(euw, ['season', 'patch', 'updated']), comps: euw.comps.map(recorded) },
  community: communityGuides(community, euw.patch, updated),
};
await Promise.all([
  writeFile(new URL('../src/meta-snapshot.json', import.meta.url), `${JSON.stringify(snapshot)}\n`),
  writeFile(new URL('../src/meta-supplement.json', import.meta.url), `${JSON.stringify(supplements)}\n`),
]);
console.log(`Patch ${euw.patch} · ${snapshot.comps.length} nhóm xếp hạng · ${supplements.euw.comps.length} nhóm EU Tây · ${supplements.community.comps.length} bài cộng đồng Việt`);
