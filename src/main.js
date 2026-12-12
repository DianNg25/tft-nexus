import './styles.css';
import { version } from '../package.json';
import { augmentEmblemChoices, augmentEmblemOptions, augmentIcons, augmentTiers, bonusSlots, maxAugments, resolveAugmentEmblems, resolveAugments, traitLadderTarget } from './augments.js';
import { set19Roster, set19Snapshot } from './set19-roster.js';
import bundledPatch from './set19-patch.json';
import { checkPatch, comparePatches, patchCheckInterval, readPatchCache, savePatchCache } from './patch-update.js';
import { championSeats, championSlot, maxManualEmblems, modes } from './planner.js';
import { combatGrade } from './combat.js';
import { portraitFor } from './portraits.js';
import { buildsForAugment, closestBuild, emblemReferences, emblemUnitGear, lineupReferences, metaInterval, metaOrigins, metaProject, metaSource, parseMeta } from './meta.js';
import { heroAugmentForm, heroAugmentUnlocks } from './meta-assessment.js';
import { gameAugmentIcon } from './augment-art.js';
import set19TraitArt from './game-trait-icons.json';
import PlannerWorker from './planner.worker.js?worker&inline';
import { collabMembers, colladId, isNonUniqueTrait, parseRoster, roles } from './roster.js';
import { recommendEquipment } from './equipment.js';
import { teamCode } from './team-code.js';
import { boardColumns, boardRows, suggestPositions } from './positioning.js';
import { attachDetailTooltip } from './detail-tooltip.js';
import { createEmblemPicker } from './emblem-picker.js';

const storageKey = 'tft-nexus-v1';
const byId = (id) => document.getElementById(id);
const workflows = {
  opening: { heading: 'Mở trận 2-1', hint: 'Nhập đồ rơi, tướng đang có và lõi xuất hiện để chọn hướng mở trận.' },
  augment: { heading: 'Meta theo lõi', hint: 'Chọn lõi để đọc hiệu ứng và xem đội hình.' },
  emblem: { heading: 'Đội hình theo Ấn', hint: 'Thêm Ấn bạn đang có để xem tướng cầm Ấn và mốc kích hoạt.' },
  collad: { heading: 'Đội hình Collab', hint: 'Chọn tướng Collab của trận để ghép đội hình theo meta và mốc tộc/hệ.' },
};
const selectionFields = { collad: 'colladIds', locked: 'lockedIds', unlocked: 'unlockedIds' };
const selectionDescriptions = {
  locked: 'Tướng được chọn sẽ có mặt trong mọi đội hình đề xuất.',
  unlocked: 'Đánh dấu tướng bạn đã mở khóa trong trận để đưa họ vào các gợi ý.',
};
const traitTiers = {
  bronze: 'Đồng', silver: 'Bạc', gold: 'Vàng', chromatic: 'Đa sắc', prismatic: 'Kim Cương', unique: 'Độc nhất',
};

function make(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function starterMatch(roster) {
  return { level: Math.min(7, roster.maxLevel), colladIds: [], lockedIds: [], unlockedIds: [], augmentIds: [], augmentEmblems: {}, emblemIds: [], mode: 'collad' };
}

let cachedPatch = {};
try { cachedPatch = readPatchCache(localStorage, bundledPatch); } catch { /* Storage may be disabled. */ }
let activeSet19 = cachedPatch.dataset ?? { ...bundledPatch, roster: set19Roster, snapshot: set19Snapshot };
let officialPatch = cachedPatch.manifest;
let pendingPatch;
let patchRequest;
let lastPatchCheck = 0;

function validateMatch(saved, roster) {
  const match = starterMatch(roster);
  if (Number.isInteger(saved.level) && saved.level >= 1 && saved.level <= roster.maxLevel) match.level = saved.level;
  if (typeof saved.mode === 'string' && Object.hasOwn(modes, saved.mode)) match.mode = saved.mode;
  const restoreIds = (values, allowed) =>
    Array.isArray(values) ? [...new Set(values.filter((id) => allowed.has(id)))] : [];
  match.colladIds = restoreIds(saved.colladIds, new Set(roster.champions.filter(({ colladEligible }) => colladEligible).map(({ id }) => id)));
  match.lockedIds = restoreIds(saved.lockedIds, new Set(roster.champions.map(({ id }) => id)));
  match.unlockedIds = restoreIds(saved.unlockedIds, new Set(roster.champions.filter(({ unlockRequired }) => unlockRequired).map(({ id }) => id)));
  match.augmentIds = restoreIds(saved.augmentIds, new Set(roster.augments.map(({ id }) => id))).slice(0, maxAugments);
  for (const augment of roster.augments.filter(({ emblemChoices }) => emblemChoices)) {
    const choices = augmentEmblemChoices(roster, augment, saved.augmentEmblems);
    if (choices.some(Boolean)) match.augmentEmblems[augment.id] = choices;
  }
  const emblemIds = Array.isArray(saved.emblemIds) ? saved.emblemIds : [];
  match.emblemIds = emblemIds.filter((id) => roster.emblemTraits.includes(id)).slice(0, maxManualEmblems);
  if (saved.opening && typeof saved.opening === 'object') match.opening = saved.opening;
  return match;
}

function restore() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (stored?.match) {
      const imported = stored.imported ? parseRoster(stored.imported) : null;
      const match = validateMatch(stored.match, imported ?? activeSet19.roster);
      const workflow = typeof stored.workflow === 'string' && Object.hasOwn(workflows, stored.workflow)
        ? stored.workflow : 'augment';
      return { imported, match, workflow };
    }
  } catch {
    // Storage may be unavailable or contain data from an unsupported format.
  }
  return { imported: null, match: starterMatch(activeSet19.roster), workflow: 'augment' };
}

let { imported, match, workflow } = restore();
let picker = 'collad';
let augmentTier = 'all';
let roster;
let championsById;
let traitNames;
let traitThresholds;
let traitSearchNames;
let worker;
let viewedAugment = null;
let metaMatchFilter = false;
let meta = null;
let metaData;
let snapshotRequest;
let metaSupplement;
let supplementRequest;
let liveMeta = false;
let pendingMeta;
let lastMetaRequest = 0;
let submittedCollab = false;
const manualPositions = new Map();

const levelInput = byId('level');
const modeInput = byId('mode');
const search = byId('champion-search');
const rosterList = byId('roster');
const pickedList = byId('picked');
const suggestions = byId('suggestions');
const resultsCaption = byId('results-caption');
const lineupChoices = byId('lineup-choices');
const lineupOptions = byId('lineup-options');
const resultTraits = byId('result-traits');
const boardInfo = byId('board-info');
const resultSummary = byId('result-summary');
const resultDetails = byId('result-details');
const traitPanel = resultTraits.closest('aside');
const boardSettings = byId('board-settings');
const copyLineup = byId('copy-lineup');
const copyStatus = byId('copy-status');
const lineupCode = byId('lineup-code');
const generateButton = byId('generate');
const matchFilters = byId('match-filters');
const rosterFile = byId('roster-file');
const augmentSearch = byId('augment-search');
const augmentOptions = byId('augment-options');
const metaEmblemChoices = byId('meta-emblem-choices');
const pickedAugments = byId('picked-augments');
const pickedEmblems = byId('picked-emblems');
const chooseEmblem = createEmblemPicker({
  dialog: byId('emblem-picker'), make, traitName: (id) => traitNames.get(id), traitIcon,
  searchLabel: (id) => [...traitSearchNames.get(id), 'Ấn'].join(' '), normalized,
});
let championGuideModule;
let championGuide;
let openingView;

function loadChampionGuide() {
  championGuideModule ??= import('./champion-guide.js').catch((error) => {
    championGuideModule = null;
    throw error;
  });
  return championGuideModule;
}

async function openChampionGuide(id, augment, stars) {
  try {
    championGuide ??= loadChampionGuide().then(({ createChampionGuide, championAbility }) => createChampionGuide({
      dialog: byId('champion-guide'), getRoster: () => roster, artwork: championMark, traitIcon, normalized, make,
      getAbility: (source, id) => (source === activeSet19.roster ? activeSet19.abilities?.[id] : undefined) ?? championAbility(source, id),
    }));
    const open = await championGuide;
    open(id, augment, stars);
  } catch {
    championGuide = null;
    notify('Chưa mở được thông tin kỹ năng. Hãy thử mở lại.', true);
  }
}

byId('open-champion-guide').addEventListener('click', () => openChampionGuide());

function detailHeading(art, name, note) {
  const heading = make('div', 'detail-tooltip-heading');
  const labels = make('div');
  labels.append(make('strong', '', name));
  if (note) labels.append(make('p', 'detail-tooltip-note', note));
  heading.append(art, labels);
  return heading;
}

function detailParagraphs(text) {
  const body = make('div', 'detail-tooltip-copy');
  for (const line of text.split(/\n{2,}/).filter(Boolean)) body.append(make('p', '', line));
  return body;
}

const hideDetailsIn = attachDetailTooltip(async (target) => {
  const fragment = document.createDocumentFragment();
  const traitId = target.dataset.detailTrait;
  const activeRoster = roster;
  if (traitId) {
    const trait = activeRoster.traits.find(({ id }) => id === traitId);
    if (!trait) return null;
    const sample = activeRoster.portraitSet === 'tft-set-19'
      ? (activeRoster === activeSet19.roster ? activeSet19.traits : undefined) ?? (await import('./set19-trait-details.json')).default.traits : {};
    if (activeRoster !== roster) return null;
    const progress = target.closest('[data-detail-level]');
    const reached = progress ? Number(progress.dataset.detailLevel) : undefined;
    const tier = traitTiers[traitStyle(traitId, reached)];
    const note = progress ? reached ? [`Đang kích mốc ${reached}`, tier].filter(Boolean).join(' · ') : 'Chưa kích hoạt' : '';
    const profile = Object.hasOwn(sample, traitId) ? sample[traitId] : undefined;
    fragment.append(detailHeading(traitIcon(traitId), trait.name, note));
    if (profile?.description) fragment.append(detailParagraphs(profile.description));
    const list = make('dl', 'detail-breakpoints');
    for (const step of trait.thresholds) {
      const effect = profile?.levels[step];
      if (!effect) continue;
      const row = make('div', 'detail-breakpoint');
      row.dataset.active = step === reached;
      row.dataset.style = traitStyle(traitId, step);
      const label = `${step}${trait.countBy === 'stars' ? ' ★' : ''}`;
      const rank = traitTiers[row.dataset.style];
      const threshold = make('dt', '', label);
      if (rank) threshold.setAttribute('aria-label', `${label} · ${rank}`);
      row.append(threshold, make('dd', '', effect));
      list.append(row);
    }
    if (list.children.length) fragment.append(list);
    if (!profile) fragment.append(make('p', 'detail-tooltip-note', `Mốc kích hoạt · ${trait.thresholds.join(' · ')}`));
    return fragment;
  }
  const unit = championsById.get(target.dataset.detailChampion);
  if (!unit) return null;
  const { championAbility, abilityParagraphs } = await loadChampionGuide();
  if (activeRoster !== roster) return null;
  const profile = (activeRoster === activeSet19.roster ? activeSet19.abilities?.[unit.id] : undefined) ?? championAbility(activeRoster, unit.id);
  const stars = Number(target.dataset.detailStars) || 2;
  const variant = ['akali', 'akali-td'].includes(unit.id) ? ` · ${traitNames.get(unit.traits[0])}` : '';
  fragment.append(detailHeading(championMark(unit), `${unit.name}${variant}`, `${unit.cost} vàng · ${roles[unit.role]}`));
  if (profile) {
    const text = make('div', 'detail-tooltip-copy');
    text.append(...abilityParagraphs(profile, stars, make));
    fragment.append(make('p', 'detail-skill-name', `${profile.name}${profile.numbers.length ? ` · ${stars} ★` : ''}`), text);
    if (profile.unlock) fragment.append(make('p', 'detail-tooltip-note', `Mở khóa · ${profile.unlock}`));
  } else {
    fragment.append(make('p', 'detail-tooltip-note', 'Bộ dữ liệu hiện tại chưa có mô tả kỹ năng.'));
  }
  return fragment;
});

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ imported, match, workflow }));
  } catch {
    // Keep the current match usable when storage is disabled or full.
  }
}

function notify(message, error = false) {
  const notice = byId('notice');
  notice.textContent = message;
  notice.classList.toggle('error', error);
  notice.hidden = !message;
}

function selectionIds() {
  return match[selectionFields[picker]];
}

function acronym(name) {
  return name.split(/\s+/).slice(0, 2).map((word, index, parts) =>
    Array.from(word).slice(0, parts.length === 1 ? 2 : 1).join(''),
  ).join('');
}

function championMark(champion) {
  const mark = make('span', 'champion-mark', acronym(champion.name));
  mark.dataset.cost = champion.cost;
  mark.setAttribute('aria-hidden', 'true');
  const url = portraitFor(roster, champion);
  if (url) {
    const image = make('img');
    image.alt = '';
    image.decoding = 'async';
    image.loading = 'lazy';
    image.src = url;
    image.addEventListener('error', () => image.remove(), { once: true });
    mark.append(image);
  }
  return mark;
}

function traitArt(id) {
  return roster.portraitSet === 'tft-set-19' && Object.hasOwn(set19TraitArt.traits, id)
    ? set19TraitArt.traits[id] : undefined;
}

function traitStyle(id, reached) {
  const updated = roster === activeSet19.roster ? activeSet19.traits?.[id]?.styles : undefined;
  return reached ? (updated ?? traitArt(id)?.styles)?.[reached] ?? 'active' : 'inactive';
}

function traitIcon(id) {
  const name = traitNames.get(id);
  const mark = make('span', 'trait-icon');
  mark.dataset.detailTrait = id;
  mark.setAttribute('aria-hidden', 'true');
  mark.append(make('span', 'trait-fallback', acronym(name)));
  const url = traitArt(id)?.icon;
  if (url) {
    const image = make('img');
    image.alt = '';
    image.decoding = 'async';
    image.addEventListener('error', () => image.remove(), { once: true });
    image.src = url;
    mark.append(image);
  }
  return mark;
}

function normalized(text) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase()
    .replaceAll('đ', 'd').replace(/[-\s]+/g, ' ').trim();
}

function modeLabel(mode) {
  return mode === 'collad' ? `Ưu tiên ${traitNames.get(colladId)}` : modes[mode];
}

function augmentEffects(augment) {
  const effects = [];
  if (augment.emblem) effects.push(`Ấn ${traitNames.get(augment.emblem)}`);
  if (augment.emblemChoices) effects.push(`Cần chọn ${augment.emblemChoices} Ấn đã nhận`);
  if (augment.bonusSlots) effects.push(`+${augment.bonusSlots} ô đội hình`);
  if (augment.focusChampion) effects.push(`Ưu tiên ${championsById.get(augment.focusChampion).name}`);
  if (augment.focusTrait) effects.push(`Ưu tiên ${traitNames.get(augment.focusTrait)}`);
  if (augment.focusCost) effects.push(`Ưu tiên tướng ${augment.focusCost} vàng`);
  return effects;
}

function augmentIcon(augment, lazy = false) {
  const champion = championsById.get(augment.portraitChampion ?? augment.focusChampion);
  const kind = augment.iconKind ?? (augment.emblem || augment.focusTrait ? 'trait' : 'utility');
  const trait = augment.emblem ?? augment.focusTrait;
  const fallback = () => champion ? championMark(champion) : trait ? traitIcon(trait) : augmentIcons[kind];
  const mark = make('span', `augment-icon ${augment.tier}`);
  mark.setAttribute('aria-hidden', 'true');
  const gameIcon = roster.portraitSet === 'tft-set-19' ? gameAugmentIcon(augment.id) : undefined;
  if (gameIcon) {
    const icon = make('img', 'stock-augment-icon');
    icon.alt = '';
    icon.decoding = 'async';
    if (lazy) icon.loading = 'lazy';
    icon.addEventListener('error', () => mark.replaceChildren(fallback()), { once: true });
    icon.src = gameIcon;
    mark.append(icon);
  } else {
    mark.append(fallback());
  }
  return mark;
}

function renderAugmentOptions() {
  const query = normalized(augmentSearch.value);
  const selected = new Set(match.augmentIds);
  const matches = roster.augments
    .filter(({ tier }) => augmentTier === 'all' || tier === augmentTier)
    .map((augment) => ({ augment, effects: augmentEffects(augment) }))
    .filter(({ augment, effects }) => {
      const aliases = [augment.emblem, augment.focusTrait].flatMap((id) => traitSearchNames.get(id) ?? []);
      return normalized([augment.name, augment.englishName, augmentTiers[augment.tier], ...effects, ...aliases].join(' ')).includes(query);
    })
    .sort((a, b) => Number(selected.has(b.augment.id)) - Number(selected.has(a.augment.id)) ||
      Number(b.effects.length > 0) - Number(a.effects.length > 0) ||
      a.augment.name.localeCompare(b.augment.name, 'vi'));

  const scroll = augmentOptions.scrollTop;
  augmentOptions.replaceChildren(...matches.map(({ augment }, index) => {
    const button = make('button', 'augment-option');
    button.type = 'button';
    button.dataset.augment = augment.id;
    button.setAttribute('aria-pressed', viewedAugment?.id === augment.id);
    if (selected.has(augment.id)) button.classList.add('augment-selected');
    const info = make('span', 'augment-option-info');
    const meta = make('span', 'augment-option-meta');
    meta.append(make('small', `augment-tier ${augment.tier}`, augmentTiers[augment.tier]));
    if (augment.rounds?.length === 1) meta.append(make('small', '', `Vòng ${augment.rounds[0]}`));
    if (augment.emblemChoices) meta.append(make('small', 'augment-effect', 'Chọn Ấn'));
    info.append(make('strong', '', augment.name), meta);
    button.append(augmentIcon(augment, index >= 6), info);
    return button;
  }));
  augmentOptions.scrollTop = scroll;

  byId('augment-search-status').textContent = matches.length
    ? `${matches.length} lõi`
    : 'Không tìm thấy lõi phù hợp.';
}

function renderAugments() {
  const selected = resolveAugments(roster, match.augmentIds);
  byId('match-augments').hidden = !selected.length;
  byId('augment-count').textContent = `${selected.length}/${maxAugments}`;
  pickedAugments.replaceChildren(...selected.map((augment) => {
    const button = make('button', 'pick augment-pick');
    button.append(augmentIcon(augment), make('span', '', `${augment.name} ×`));
    button.type = 'button';
    button.dataset.augment = augment.id;
    button.setAttribute('aria-label', `Bỏ lõi ${augment.name}`);
    button.title = augmentEffects(augment).join(' · ') || augment.description || augment.name;
    return button;
  }));

  renderAugmentOptions();
}

function toggleAugment(id) {
  if (match.augmentIds.includes(id)) {
    match.augmentIds = match.augmentIds.filter((selected) => selected !== id);
  } else if (match.augmentIds.length < maxAugments) {
    match.augmentIds.push(id);
  }
  renderAugments();
  if (viewedAugment?.id === id && !match.augmentIds.includes(id)) metaMatchFilter = false;
  matchChanged({ updateMeta: true });
}

function renderRoster() {
  if (!matchFilters.open) return;
  hideDetailsIn(rosterList);
  const query = normalized(search.value);
  const selected = new Set(selectionIds());
  const collab = collabMembers(roster, match.colladIds);
  const matchesPicker = {
    collad: (champion) => champion.colladEligible,
    locked: () => true,
    unlocked: (champion) => champion.unlockRequired,
  };
  const available = roster.champions.filter((champion) => {
    const traits = visibleChampionTraits(champion, collab);
    const labels = traits.flatMap((id) => traitSearchNames.get(id));
    return matchesPicker[picker](champion) &&
      normalized([champion.name, ...labels].join(' ')).includes(query);
  });

  rosterList.replaceChildren(...available.map((champion) => {
    const button = make('button', 'champion-option');
    button.type = 'button';
    button.dataset.champion = champion.id;
    button.dataset.detailChampion = champion.id;
    button.setAttribute('aria-pressed', selected.has(champion.id));
    const traits = visibleChampionTraits(champion, collab);
    const notes = [roles[champion.role], ...traits.map((id) => traitNames.get(id))];
    if (champion.unlockRequired) notes.push('Cần mở khóa');
    button.setAttribute('aria-label', `${champion.name}, ${champion.cost} vàng · ${notes.join(' · ')}`);
    const text = make('span', 'champion-text');
    const icons = make('span', 'champion-traits');
    icons.append(...traits.map(traitIcon));
    if (champion.unlockRequired) icons.append(make('span', 'unlock-note', 'Mở khóa'));
    text.append(make('strong', '', champion.name), icons);
    button.append(championMark(champion), text, make('span', 'cost', `${champion.cost}g`));
    return button;
  }));

  if (available.length === 0) rosterList.append(make('p', 'empty-roster', 'Không tìm thấy tướng phù hợp.'));
}

function visibleChampionTraits(champion, collab) {
  return collab.has(champion.id) && !champion.traits.includes(colladId)
    ? [...champion.traits, colladId] : champion.traits;
}

function renderSelection() {
  hideDetailsIn(pickedList);
  const ids = selectionIds();
  byId('collad-count').textContent = match.colladIds.length;
  byId('locked-count').textContent = match.lockedIds.length;
  byId('unlocked-count').textContent = match.unlockedIds.length;
  const description = byId('picker-description');
  const fixedNames = [...collabMembers(roster, [])].map((id) => championsById.get(id).name);
  const traitName = traitNames.get(colladId);
  description.textContent = picker === 'collad'
    ? `Chọn tướng ${traitName} theo trận, kể cả tướng chưa mua.`
    : selectionDescriptions[picker];
  if (picker === 'collad' && fixedNames.length) {
    description.append(` ${fixedNames.join(', ')} có ${traitName} cố định.`);
  }
  pickedList.replaceChildren(...ids.map((id) => {
    const name = championsById.get(id).name;
    const remove = make('button', 'pick champion-pick');
    remove.append(championMark(championsById.get(id)), make('span', '', `${name} ×`));
    remove.type = 'button';
    remove.dataset.champion = id;
    remove.dataset.detailChampion = id;
    remove.setAttribute('aria-label', `Bỏ chọn ${name}`);
    return remove;
  }));
  if (ids.length === 0) pickedList.append(make('span', 'none-selected', 'Chưa chọn tướng'));
  const selected = new Set(ids);
  for (const button of rosterList.querySelectorAll('button[data-champion]')) {
    button.setAttribute('aria-pressed', selected.has(button.dataset.champion));
  }
}

function planSettings() {
  const isCollab = workflow === 'collad';
  const isEmblem = workflow === 'emblem';
  const references = isCollab ? lineupReferences(meta, [...collabMembers(roster, match.colladIds)])
    : isEmblem ? emblemReferences(meta, roster, match.emblemIds, match.level, [...match.unlockedIds, ...match.lockedIds]) : [];
  return {
    ...match,
    mode: isCollab ? match.mode : 'balanced',
    colladIds: isCollab ? match.colladIds : [],
    ensureCollab: isCollab,
    augmentIds: workflow === 'augment' ? match.augmentIds : [],
    emblemIds: isEmblem ? match.emblemIds : [],
    metaReferences: references,
    magicIds: meta ? [...meta.magic] : [],
    meleeIds: meta ? [...meta.melee] : [],
    unitGear: emblemUnitGear(meta),
  };
}

function renderEmblems() {
  hideDetailsIn(pickedEmblems);
  pickedEmblems.replaceChildren(...match.emblemIds.map((id, index) => {
    const name = traitNames.get(id);
    const chip = make('div', 'owned-emblem');
    chip.dataset.detailTrait = id;
    const remove = make('button', 'owned-emblem-remove', '×');
    remove.type = 'button';
    remove.dataset.emblemIndex = index;
    remove.setAttribute('aria-label', `Bỏ Ấn ${name} khỏi ô ${index + 1}`);
    chip.append(traitIcon(id), make('span', '', name), remove);
    return chip;
  }));
  byId('emblem-count').textContent = `${match.emblemIds.length}/${maxManualEmblems}`;
  byId('add-emblem').disabled = match.emblemIds.length >= maxManualEmblems || !roster.emblemTraits.length;
  byId('emblem-status').textContent = roster.emblemTraits.length
    ? 'Gợi ý giả định tướng cầm Ấn còn ô trang bị.'
    : 'Bộ dữ liệu này chưa khai báo Ấn tộc/hệ.';
}

function renderWorkflow() {
  const active = workflows[workflow];
  const opening = workflow === 'opening';
  byId('app-page').dataset.workflow = workflow;
  byId('team-workspace').hidden = opening;
  byId('opening-workspace').hidden = !opening;
  for (const input of byId('workflows').querySelectorAll('input')) {
    input.checked = input.value === workflow;
  }
  byId('page-title').textContent = active.heading;
  byId('workflow-description').textContent = active.hint;
  byId('setup-title').textContent = workflow === 'augment' ? 'Danh mục lõi'
    : workflow === 'collad' ? `Tướng ${traitNames.get(colladId)}` : 'Thiết lập trận';
  byId('augment-setup').hidden = workflow !== 'augment' || !roster.augments.length;
  boardSettings.textContent = !byId('augment-setup').hidden ? 'Chọn lõi' : 'Thiết lập trận';
  byId('emblem-setup').hidden = workflow !== 'emblem';
  byId('collad-picker-field').hidden = workflow !== 'collad';
  byId('collad-mode-field').hidden = workflow !== 'collad';
  picker = workflow === 'collad' ? 'collad' : 'locked';
  document.querySelector(`.switcher input[value="${picker}"]`).checked = true;
  matchFilters.open = !opening && (workflow !== 'augment' || !roster.augments.length);
  renderRoster();
  renderSelection();
  renderEmblems();
  if (opening) renderOpening();
}

async function renderOpening() {
  try {
    openingView ??= import('./opening-view.js').then(({ createOpeningView }) => createOpeningView({
      byId, make, normalized, championMark, augmentIcon, traitChip, traitIcon, hideDetailsIn, renderCombatReview,
      active: () => workflow === 'opening', getContext: () => ({ roster, state: match.opening, meta, liveMeta }),
      saveOpening: (opening) => { match.opening = opening; save(); },
    }));
    (await openingView)();
  } catch {
    openingView = null;
    const results = byId('opening-results');
    results.removeAttribute('aria-busy');
    results.replaceChildren(make('p', 'panel opening-loading', 'Chưa tải được dữ liệu mở trận. Hãy mở lại tab để thử lại.'));
  }
}

function renderValidation() {
  byId('match-level-summary').textContent = `Cấp ${match.level}`;
  const message = byId('match-validation');
  const slots = new Set(match.lockedIds.map((id) => championSlot(championsById.get(id))));
  let error = '';
  const augmentIds = workflow === 'augment' ? match.augmentIds : [];
  const augments = resolveAugments(roster, augmentIds);
  const size = match.level + bonusSlots(augments);
  if (match.lockedIds.reduce((sum, id) => sum + championSeats(championsById.get(id)), 0) > size) {
    error = 'Số tướng muốn giữ vượt quá số ô đội hình hiện tại.';
  } else if (slots.size < match.lockedIds.length) {
    error = 'Các biến thể loại trừ nhau không thể được giữ cùng lúc.';
  } else if (resolveAugmentEmblems(roster, augments, match.augmentEmblems).missing.length) {
    error = 'Chọn đủ Ấn đã nhận từ các lõi đang dùng.';
  }
  message.textContent = error;
  message.hidden = !error;
  const missingPreview = workflow === 'augment' && viewedAugment &&
    resolveAugmentEmblems(roster, [viewedAugment], match.augmentEmblems).missing.length;
  const incomplete = (workflow === 'emblem' && !match.emblemIds.length) ||
    (workflow === 'collad' && !match.colladIds.length) || missingPreview;
  generateButton.disabled = Boolean(error || worker || incomplete);
}

function setResultState(title, detail) {
  hideDetailsIn(resultTraits);
  const box = make('div', 'empty-results');
  box.append(make('h3', '', title), make('p', '', detail));
  suggestions.replaceChildren(box);
  resultTraits.replaceChildren();
  traitPanel.hidden = true;
  resultDetails.replaceChildren();
  resultSummary.hidden = true;
  lineupOptions.replaceChildren();
  lineupChoices.hidden = true;
  lineupChoices.onchange = null;
  setLineupCopy([]);
  byId('result-status').textContent = title;
  resultsCaption.hidden = true;
}

function cancelGeneration() {
  if (worker) worker.terminate();
  worker = null;
  suggestions.removeAttribute('aria-busy');
  generateButton.firstChild.textContent = 'Gợi ý đội hình ';
}

function matchChanged({ updateMeta = false } = {}) {
  submittedCollab = false;
  manualPositions.clear();
  if (updateMeta && viewedAugment) {
    save();
    renderAugmentBuilds();
    return;
  }
  const wasPreviewing = Boolean(viewedAugment);
  viewedAugment = null;
  metaMatchFilter = false;
  if (wasPreviewing) renderAugmentOptions();
  byId('meta-tools').hidden = true;
  cancelGeneration();
  save();
  renderValidation();
  const ready = workflow === 'emblem' ? match.emblemIds.length :
    workflow === 'collad' ? match.colladIds.length : match.augmentIds.length;
  setResultState('Chưa có đội hình', ready
    ? 'Bấm “Gợi ý đội hình” để dùng thiết lập hiện tại.'
    : workflows[workflow].hint);
}

function toggleChampion(id) {
  const key = selectionFields[picker];
  const ids = match[key];
  match[key] = ids.includes(id) ? ids.filter((saved) => saved !== id) : [...ids, id];
  if (picker === 'collad') {
    const scroll = rosterList.scrollTop;
    const focused = rosterList.contains(document.activeElement);
    renderRoster();
    if (focused) (rosterList.querySelector(`[data-champion="${id}"]`) ?? search).focus({ preventScroll: true });
    rosterList.scrollTop = scroll;
  }
  renderSelection();
  matchChanged({ updateMeta: true });
}

function renderDataset() {
  hideDetailsIn(document.body);
  roster = imported ?? activeSet19.roster;
  rosterList.replaceChildren();
  meta = roster.portraitSet === 'tft-set-19' ? parseMeta(metaData, roster, metaSupplement) : null;
  championsById = new Map(roster.champions.map((champion) => [champion.id, champion]));
  traitNames = new Map(roster.traits.map(({ id, name }) => [id, name]));
  traitThresholds = new Map(roster.traits.map(({ id, thresholds }) => [id, thresholds]));
  traitSearchNames = new Map(roster.traits.map(({ id, name, englishName }) => [id, [name, englishName ?? '']]));
  byId('collad-picker-name').textContent = `${traitNames.get(colladId)} trong trận`;
  modeInput.querySelector('option[value="collad"]').textContent = modeLabel('collad');
  const dataset = byId('dataset');
  dataset.textContent = imported ? roster.name : `Mùa 19 · ${activeSet19.patch}`;
  dataset.title = roster.name;
  byId('use-set19').hidden = !imported;
  augmentSearch.value = '';
  augmentTier = 'all';
  const tierCounts = new Map();
  for (const { tier } of roster.augments) tierCounts.set(tier, (tierCounts.get(tier) ?? 0) + 1);
  for (const input of byId('augment-tiers').querySelectorAll('input')) {
    const all = input.value === 'all';
    input.nextElementSibling.querySelector('small').textContent = all ? roster.augments.length : tierCounts.get(input.value) ?? 0;
  }
  byId('augment-tiers').querySelector('input[value="all"]').checked = true;
  search.value = '';
  levelInput.replaceChildren(...Array.from({ length: roster.maxLevel }, (_, index) => {
    const level = index + 1;
    return new Option(`Cấp ${level}`, String(level));
  }));
  levelInput.value = match.level;
  modeInput.value = match.mode;
  renderWorkflow();
  renderAugments();
  renderValidation();
  renderPatchStatus();
}

function traitChip(trait, emblems = 0) {
  const { id, name, count, reached, next, countBy } = trait;
  const label = id === colladId
    ? `${count} ${name} · ${reached ? `mốc ${reached}` : 'chưa kích'}`
    : countBy === 'stars' ? `${name} · ${count} sao ước tính`
    : emblems && reached && count !== reached ? `${name} · mốc ${reached} (${count})` : `${count} ${name}`;
  const chip = make('li', 'trait');
  chip.dataset.trait = id;
  chip.dataset.detailTrait = id;
  chip.dataset.detailLevel = reached;
  chip.tabIndex = 0;
  chip.dataset.style = traitStyle(id, reached);
  const text = make('span', 'trait-copy');
  const thresholds = make('span', 'trait-thresholds');
  thresholds.setAttribute('aria-hidden', 'true');
  for (const step of traitThresholds.get(id) ?? []) {
    const marker = make('span', step === reached ? 'is-reached' : '', String(step));
    thresholds.append(marker);
  }
  text.append(make('span', 'trait-label', label), thresholds);
  chip.append(traitIcon(id), text);
  const tier = traitTiers[chip.dataset.style];
  chip.setAttribute('aria-label', [label, reached ? `Đang kích mốc ${reached}` : 'Chưa kích hoạt', tier, next && `Mốc tiếp theo ${next}`]
    .filter(Boolean).join(' · '));
  if (emblems) chip.append(make('span', 'trait-emblems', `+${emblems} Ấn`));
  return chip;
}

function lineupTraits(traits, { showCollab = false, emblemHolders = [], focusTraits = [], showInactive = true } = {}) {
  const block = make('div', 'lineup-traits');
  const active = make('ul', 'trait-list');
  const inactive = make('ul', 'trait-list');
  active.setAttribute('aria-label', 'Tộc hệ chính');
  inactive.setAttribute('aria-label', 'Tộc hệ chưa kích hoạt');
  const priority = new Set(focusTraits);
  const listed = [...traits].sort((a, b) => Number(priority.has(b.id)) - Number(priority.has(a.id)) || b.reached - a.reached || b.count - a.count);
  for (const trait of listed) {
    const pin = showCollab && trait.id === colladId;
    if (!pin && (!trait.count || (!trait.reached && !showInactive))) continue;
    const emblems = emblemHolders.filter(({ trait: id }) => id === trait.id).length;
    const chip = traitChip(trait, emblems);
    if (pin) {
      active.prepend(chip);
    } else if (trait.reached) {
      active.append(chip);
    } else {
      inactive.append(chip);
    }
  }
  if (active.children.length) block.append(active);
  if (inactive.children.length) {
    const details = make('details', 'other-traits');
    details.append(make('summary', '', `${inactive.children.length} tộc hệ chưa kích hoạt`), inactive);
    block.append(details);
  }
  return block;
}

function renderBoard(ids, { collab, locked = new Set(), emblemHolders = [], build, exactBuild = false, formation }) {
  const layout = make('div', 'battlefield');
  const toolbar = make('div', 'formation-toolbar');
  const actions = make('div', 'formation-actions');
  const inspect = make('button', 'button quiet formation-inspect', 'Xem kỹ năng');
  inspect.type = 'button';
  inspect.setAttribute('aria-haspopup', 'dialog');
  const reset = make('button', 'button quiet', 'Về vị trí gợi ý');
  reset.type = 'button';
  actions.append(inspect, reset);
  toolbar.append(make('span', 'formation-edge', 'Hàng trước'));
  const grid = make('div', 'hex-board');
  grid.setAttribute('role', 'group');
  grid.setAttribute('aria-label', 'Bàn cờ 4 hàng, 7 cột');
  const hint = make('p', 'formation-hint', 'Chọn tướng rồi chọn ô hoặc kéo tướng để đổi vị trí.');
  const status = make('p', 'sr-only');
  status.setAttribute('role', 'status');
  const controls = make('div', 'formation-controls');
  controls.append(hint, actions);
  layout.append(toolbar, grid, controls, status);

  const key = JSON.stringify([build?.name, [...ids].sort()]);
  const units = build?.assessment?.formationUnits ?? formation?.units ?? ids.map((id) => championsById.get(id));
  const initial = build?.assessment?.cells ?? suggestPositions(units, { build, melee: formation?.melee ?? meta?.melee, exactBuild });
  const plannedRoles = new Map(units.map(({ id, role }) => [id, role]));
  let cells = manualPositions.get(key) ?? initial;
  let selected = -1;
  let dragging = -1;
  let focusIndex = cells.findIndex(Boolean);
  const portraits = new Map();
  for (const id of ids) {
    const champion = championsById.get(id);
    const notes = [roles[plannedRoles.get(id) ?? champion.role]];
    const badges = make('span', 'unit-badges');
    if (collab.has(id)) {
      notes.push(traitNames.get(colladId));
      badges.append(traitIcon(colladId));
    }
    const emblems = emblemHolders.filter(({ champion }) => champion === id)
      .map(({ trait }) => trait);
    if (emblems.length) {
      notes.push(`Cầm Ấn ${emblems.map((trait) => traitNames.get(trait)).join(', ')}`);
      badges.append(...emblems.map(traitIcon));
    }
    if (locked.has(id)) notes.push('Đã giữ');
    const portrait = make('span', 'unit-portrait');
    portrait.append(championMark(champion), make('span', 'unit-name', champion.name));
    if (badges.children.length) portrait.append(badges);
    const title = [champion.name, `${champion.cost} vàng`, ...notes].join(' · ');
    portraits.set(id, { portrait, title, cost: champion.cost, hasEmblem: emblems.length > 0 });
  }

  const buttons = cells.map((_, i) => {
    const button = make('button', 'hex-cell');
    button.type = 'button';
    button.dataset.cell = i;
    return button;
  });
  for (let i = 0; i < boardRows; i += 1) {
    const row = make('div', 'hex-row');
    row.append(...buttons.slice(i * boardColumns, (i + 1) * boardColumns));
    grid.append(row);
  }

  function paint() {
    for (const [index, button] of buttons.entries()) {
      const id = cells[index];
      const tile = portraits.get(id);
      const coord = `Hàng ${Math.floor(index / boardColumns) + 1}, ô ${index % boardColumns + 1}`;
      button.tabIndex = index === focusIndex ? 0 : -1;
      button.draggable = Boolean(tile);
      button.classList.toggle('lineup-unit', Boolean(tile));
      button.classList.toggle('has-emblem', Boolean(tile?.hasEmblem));
      button.classList.toggle('is-collad', collab.has(id));
      button.classList.toggle('is-locked', locked.has(id));
      button.dataset.cost = tile?.cost ?? '';
      button.title = tile?.title ?? coord;
      button.setAttribute('aria-label', `${coord} · ${tile?.title ?? 'Ô trống'}`);
      button.setAttribute('aria-pressed', index === selected);
      button.replaceChildren(...(tile ? [tile.portrait] : []));
    }
    reset.disabled = !manualPositions.has(key);
    inspect.disabled = selected < 0;
    const unit = championsById.get(cells[selected]);
    inspect.setAttribute('aria-label', unit ? `Xem kỹ năng của ${unit.name}` : 'Chọn tướng để xem kỹ năng');
  }

  function move(from, to) {
    const unit = championsById.get(cells[from]);
    if (!unit || from === to) return;
    cells = cells.slice();
    [cells[from], cells[to]] = [cells[to], cells[from]];
    manualPositions.set(key, cells);
    selected = -1;
    focusIndex = to;
    status.textContent = `Đã chuyển ${unit.name} đến hàng ${Math.floor(to / boardColumns) + 1}, ô ${to % boardColumns + 1}.`;
    paint();
  }

  function showAbility(id) {
    const active = workflow === 'augment'
      ? [...(exactBuild ? build?.requiredAugments ?? [] : []), ...(viewedAugment ? [viewedAugment] : []),
        ...(!viewedAugment || metaMatchFilter ? resolveAugments(roster, match.augmentIds) : [])]
      : [];
    const augment = active.find((core) => core.focusChampion === id && core.description && heroAugmentForm(roster, core.id));
    openChampionGuide(id, augment, exactBuild ? build?.stars.get(id) : undefined);
  }

  grid.addEventListener('click', (event) => {
    const cell = event.target.closest('[data-cell]');
    if (!cell) return;
    const index = Number(cell.dataset.cell);
    if (selected >= 0 && selected !== index) {
      move(selected, index);
      return;
    }
    selected = cells[index] && selected !== index ? index : -1;
    focusIndex = index;
    status.textContent = selected < 0 ? 'Chọn tướng để bắt đầu.' : `Đã chọn ${championsById.get(cells[index]).name}. Chọn ô đích.`;
    paint();
  });
  grid.addEventListener('keydown', (event) => {
    const delta = { ArrowUp: -boardColumns, ArrowDown: boardColumns, ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (event.key === 'Escape') {
      selected = -1;
      status.textContent = 'Đã bỏ chọn ô.';
      paint();
      return;
    }
    if (!delta) return;
    event.preventDefault();
    const next = focusIndex + delta;
    if (next < 0 || next >= buttons.length || (event.key === 'ArrowLeft' && focusIndex % boardColumns === 0) ||
        (event.key === 'ArrowRight' && next % boardColumns === 0)) return;
    buttons[focusIndex].tabIndex = -1;
    focusIndex = next;
    buttons[next].tabIndex = 0;
    buttons[next].focus();
  });
  grid.addEventListener('dragstart', (event) => {
    const cell = event.target.closest('[data-cell]');
    if (!cell?.draggable) return;
    dragging = Number(cell.dataset.cell);
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', cells[dragging]);
  });
  grid.addEventListener('dragover', (event) => { if (dragging >= 0) event.preventDefault(); });
  grid.addEventListener('drop', (event) => {
    const cell = event.target.closest('[data-cell]');
    if (dragging < 0 || !cell) return;
    event.preventDefault();
    move(dragging, Number(cell.dataset.cell));
    dragging = -1;
  });
  grid.addEventListener('dragend', () => { dragging = -1; });
  grid.addEventListener('contextmenu', (event) => {
    const cell = event.target.closest('[data-cell]');
    const id = cells[Number(cell?.dataset.cell)];
    if (!id) return;
    event.preventDefault();
    showAbility(id);
  });
  inspect.addEventListener('click', () => showAbility(cells[selected]));
  reset.addEventListener('click', () => {
    cells = initial;
    selected = -1;
    manualPositions.delete(key);
    status.textContent = 'Đã đặt lại vị trí gợi ý.';
    paint();
    buttons[focusIndex].focus();
  });

  paint();
  return layout;
}

function renderEquipment(team, exactBuild, equipmentRoster = roster) {
  const groups = recommendEquipment(equipmentRoster, team, meta, exactBuild);
  if (!groups.length) return null;
  const section = make('section', 'equipment');
  const heading = make('h3', '', 'Trang bị gợi ý');
  const list = make('ul', 'equipment-groups');
  for (const { champion, role, source, items } of groups) {
    const unit = championsById.get(champion);
    const group = make('li', 'equipment-group');
    const header = make('div', 'equipment-holder');
    const labels = make('div');
    labels.append(make('strong', '', unit.name), make('span', 'equipment-role', `${role} · ${source}`));
    header.append(championMark(unit), labels);
    const gear = make('ul', 'equipment-items');
    for (const item of items) {
      const slot = make('li', 'equipment-item');
      slot.title = item.en;
      if (item.icon) {
        const image = make('img');
        image.alt = '';
        image.src = item.icon;
        slot.append(image);
      }
      slot.append(make('span', '', item.name));
      gear.append(slot);
    }
    group.append(header, gear);
    list.append(group);
  }
  section.append(heading, list);
  return section;
}

function renderTeam(team, index, settings) {
  const card = make('article', 'lineup');
  const details = make('div', 'team-details');
  card.setAttribute('aria-label', `Phương án ${index + 1}`);
  const seats = team.champions.reduce((sum, id) => sum + championSeats(championsById.get(id)), 0);
  const slots = seats !== settings.level || seats !== team.champions.length ? ` · ${seats} ô` : '';
  const newMilestones = (team.emblemPlan ?? []).filter(({ gain }) => gain).map(({ id, reached }) => `${reached} ${traitNames.get(id)}`);
  const emblemSummary = settings.emblemIds.length ? ` · ${newMilestones.length ? `Ấn mở mốc ${newMilestones.join(', ')}` : 'Ấn chưa mở mốc mới'}` : '';
  const info = `Cấp ${settings.level}${slots} · ${team.cost} vàng${emblemSummary}`;
  const collab = collabMembers(roster, settings.colladIds);
  const build = closestBuild(meta, team.champions);
  const activeRoster = rosterForHero(settings.hero);
  let formation;
  if (settings.hero) {
    const melee = new Set(meta?.melee);
    if (settings.hero.melee) melee.add(settings.hero.id);
    else melee.delete(settings.hero.id);
    const ids = new Set(team.champions);
    formation = { melee, units: activeRoster.champions.filter(({ id }) => ids.has(id)) };
  }
  card.append(renderBoard(team.champions, {
    collab, locked: new Set(settings.lockedIds), emblemHolders: team.emblemHolders, build, formation,
  }));
  if (settings.emblemIds.length && team.emblemPlan) details.append(renderEmblemPlan(team));
  const equipment = renderEquipment({ ...team, hero: settings.hero }, undefined, activeRoster);
  if (equipment) details.append(equipment);
  if (team.combat) details.append(renderCombatReview(team.combat));

  const traits = lineupTraits(team.traits, {
    showCollab: settings.ensureCollab, emblemHolders: team.emblemHolders, focusTraits: settings.emblemIds,
  });
  const colladTrait = team.traits.find(({ id }) => id === colladId);
  const unlocked = new Set([...settings.unlockedIds, ...settings.lockedIds]);
  const availableCollabSlots = new Set([...collab].map((id) => championsById.get(id))
    .filter(({ id, unlockRequired }) => !unlockRequired || unlocked.has(id)).map(championSlot));
  if (colladTrait.next && availableCollabSlots.size >= colladTrait.next) {
    const next = make('p', 'next-trait', `Thêm ${colladTrait.next - colladTrait.count} tướng để đạt mốc ${colladTrait.next} ${colladTrait.name}`);
    traits.insertBefore(next, traits.querySelector('.other-traits'));
  }

  if (team.emblemHolders.length && !settings.emblemIds.length) {
    const items = team.emblemHolders.map(({ champion, trait }) =>
      `${championsById.get(champion).name} cầm Ấn ${traitNames.get(trait)}`);
    details.append(make('p', 'emblem-plan', items.join(' · ')));
    const gains = (team.emblemPlan ?? []).filter(({ gain }) => gain).map(({ id, reached }) => `${reached} ${traitNames.get(id)}`);
    if (gains.length) details.append(make('p', 'lineup-meta emblem-gains', `Ấn giúp kích ${gains.join(' · ')}`));
  }
  const ladder = traitLadderTarget(roster, resolveAugments(roster, settings.augmentIds));
  if (ladder) details.append(ladderProgress(team.traits, ladder));
  if (team.unusedEmblems.length) {
    details.append(make('p', 'lineup-meta unassigned-emblems',
      `Chưa có tướng phù hợp cầm ${team.unusedEmblems.map((id) => `Ấn ${traitNames.get(id)}`).join(', ')}.`));
  }
  if (team.metaReference) {
    const { name, shared, total } = team.metaReference;
    details.append(make('p', 'lineup-meta meta-reference', `Gần meta ${name} · Trùng ${shared}/${total} tướng`));
  }
  if (team.upgrade) {
    const upgrade = make('div', 'upgrade');
    const champion = championsById.get(team.upgrade.champion);
    const description = make('p', '', `Thêm ${champion.name}`);
    if (team.upgrade.traits.length) {
      const preferred = new Set(settings.emblemIds);
      const activated = [...team.upgrade.traits].sort((a, b) => Number(preferred.has(b.id)) - Number(preferred.has(a.id)))
        .map(({ reached, name, countBy }) => countBy === 'stars' ? `${name} (mốc ${reached} sao ước tính)` : `${reached} ${name}`).join(' · ');
      description.append(make('span', '', ` · Kích ${activated}`));
    }
    const newEmblems = team.upgrade.emblemHolders.filter((next) =>
      !team.emblemHolders.some(({ champion, trait }) => champion === next.champion && trait === next.trait));
    if (newEmblems.length) {
      const items = newEmblems.map(({ champion, trait }) =>
        `${championsById.get(champion).name} cầm Ấn ${traitNames.get(trait)}`);
      description.append(make('span', '', ` · ${items.join(' · ')}`));
    }
    const upgradeText = make('div', 'upgrade-text');
    upgradeText.append(make('strong', '', `Cấp ${settings.level + 1}`), description);
    upgrade.append(championMark(champion), upgradeText);
    details.append(upgrade);
  }
  return { card, traits, info, details };
}

function renderEmblemPlan(team) {
  const section = make('section', 'emblem-review');
  section.append(make('h3', '', 'Mốc kích hoạt và người cầm Ấn'));
  for (const { id, native, equipped, before, reached, next, gain, carriers } of team.emblemPlan) {
    const row = make('div', 'emblem-milestone');
    row.dataset.emblemTrait = id;
    row.dataset.gain = Boolean(gain);
    const heading = make('div', 'emblem-milestone-heading');
    heading.append(traitIcon(id), make('strong', '', `Ấn ${traitNames.get(id)}`),
      make('span', 'emblem-milestone-status', gain ? `Mở mốc ${reached}` : 'Chưa mở mốc mới'));
    const trait = team.traits.find((entry) => entry.id === id);
    const basis = trait.countBy === 'stars' ? 'sao ước tính' : 'tướng';
    const total = native + equipped;
    const gap = !gain && next ? ` · Cần thêm ${next - total} để đạt mốc ${next}` : '';
    const detail = gain ? `${before ? `Mốc ${before}` : 'Chưa kích hoạt'} → mốc ${reached}` : reached ? `Vẫn ở mốc ${reached}` : 'Tộc/hệ chưa kích hoạt';
    row.append(heading, make('p', '', `${native} ${basis} + ${equipped} Ấn = ${total} · ${detail}${gap}`));
    for (const { champion, reason } of carriers) {
      const suggestion = make('p', 'emblem-holder-reason');
      suggestion.append(make('strong', '', championsById.get(champion).name), ` · ${reason}`);
      row.append(suggestion);
    }
    section.append(row);
  }
  const names = (ids) => ids.map((id) => championsById.get(id).name).join(', ');
  const { tanks, carries, ranged, frontline, damage } = team.combat;
  const roles = make('div', 'emblem-combat');
  roles.append(make('p', '', `Tuyến trước · ${tanks.length ? names(tanks) : 'Chưa có tướng chống chịu'}${!frontline && tanks.length ? ' · Mỏng' : ''}`),
    make('p', '', `Chủ lực · ${damage ? names(carries) : 'Chưa có tướng sát thương'}${damage && !ranged.length ? ' · Cận chiến' : ''}`));
  if (ranged.length && !carries.some((id) => ranged.includes(id))) roles.append(make('p', '', `Sát thương tầm xa · ${names(ranged)}`));
  section.append(roles);
  return section;
}

function setLineupCopy(ids) {
  const code = teamCode(roster, ids);
  lineupCode.hidden = true;
  lineupCode.value = code ?? ids.map((id) => championsById.get(id).name).join(', ');
  copyLineup.hidden = !ids.length;
  copyLineup.dataset.format = code ? 'code' : 'names';
  copyLineup.textContent = code ? 'Sao chép mã' : 'Sao chép danh sách';
  copyLineup.title = code ? 'Dán mã tướng vào Công Cụ Lập Đội của ĐTCL.'
    : 'Sao chép tên các tướng trong phương án.';
  copyStatus.textContent = '';
}

copyLineup.addEventListener('click', async () => {
  const value = lineupCode.value;
  const format = copyLineup.dataset.format;
  let copied = false;
  try {
    await navigator.clipboard.writeText(value);
    copied = true;
  } catch {
    if (lineupCode.value !== value) return;
    lineupCode.hidden = false;
    lineupCode.select();
    try {
      copied = document.execCommand('copy');
    } catch {
      // The selected field stays available when automatic copying is blocked.
    }
    if (copied) copyLineup.focus({ preventScroll: true });
  }
  if (lineupCode.value !== value) return;
  lineupCode.hidden = copied;
  copyStatus.textContent = !copied ? 'Bấm Ctrl+C để sao chép nội dung đã chọn.'
    : format === 'code' ? 'Đã sao chép mã. Dán vào Công Cụ Lập Đội của ĐTCL.' : 'Đã sao chép danh sách tướng.';
});

function renderLineupChoices(entries, render, { reset = false } = {}) {
  const focused = lineupChoices.contains(document.activeElement);
  const previous = Number(lineupOptions.querySelector('input:checked')?.value ?? 0);
  const initial = reset ? 0 : Math.min(previous, entries.length - 1);
  const controls = entries.map(({ name }, index) => {
    const label = make('label');
    const text = `Phương án ${index + 1}`;
    if (name) label.title = name;
    const input = make('input');
    input.type = 'radio';
    input.name = 'lineup';
    input.value = String(index);
    input.checked = index === initial;
    if (name) input.setAttribute('aria-label', `${text} · ${name}`);
    label.append(input, make('span', '', text));
    return label;
  });

  function show(index) {
    hideDetailsIn(resultTraits);
    const { card, traits, info, details } = render(entries[index], index);
    suggestions.replaceChildren(card);
    resultTraits.replaceChildren(traits.children.length ? traits : make('p', 'tray-empty', 'Chưa có mốc tộc hệ kích hoạt.'));
    traitPanel.hidden = false;
    boardInfo.textContent = info;
    resultDetails.replaceChildren(details);
    resultSummary.hidden = false;
    setLineupCopy(entries[index].champions);
    byId('result-status').textContent = `Đang xem phương án ${index + 1} trong ${entries.length} đội hình. ${info}`;
  }

  lineupOptions.replaceChildren(...controls);
  lineupChoices.hidden = entries.length < 2;
  lineupChoices.onchange = (event) => show(Number(event.target.value));
  show(initial);
  if (focused && !lineupChoices.hidden) controls[initial].firstElementChild.focus({ preventScroll: true });
}

function renderTeams(teams, settings, preview) {
  if (!teams.length) {
    setResultState('Chưa tạo được đội hình', 'Hãy kiểm tra số ô và tướng khả dụng.');
    return;
  }
  renderLineupChoices(teams, (team, index) => renderTeam(team, index, settings));
  const augments = resolveAugments(roster, settings.augmentIds);
  const applied = augments.filter((augment) => augmentEffects(augment).length);
  const detail = applied.length ? ` · Theo ${applied.length} lõi có quy tắc xếp đội` : '';
  const basis = preview ? ' · Tự ghép theo lõi' : '';
  const patch = settings.metaReferences.length ? ` · Meta patch ${meta.patch}` : '';
  const missingCollab = settings.ensureCollab && teams.length &&
    teams.every((team) => !team.traits.find(({ id }) => id === colladId).reached);
  const collabStatus = missingCollab ? ' · Chưa đủ tướng khả dụng hoặc ô để kích Collab' : '';
  resultsCaption.textContent = `${teams.length} phương án${basis}${detail}${patch}${collabStatus}`;
  resultsCaption.hidden = false;
}

function rosterForHero(hero) {
  if (!hero) return roster;
  return { ...roster, champions: roster.champions.map((unit) => unit.id === hero.id ? { ...unit, role: 'carry' } : unit) };
}

function generate({ showResults = false, settings = planSettings(), preview = false } = {}) {
  if (!preview && generateButton.disabled) return;
  if (workflow === 'collad') submittedCollab = true;
  cancelGeneration();
  setResultState('Đang tìm đội hình…', 'Đang tính các mốc tộc/hệ và số ô đội hình.');
  suggestions.setAttribute('aria-busy', 'true');

  function failed(message) {
    cancelGeneration();
    renderValidation();
    setResultState('Chưa tạo được đội hình', message);
  }

  try {
    worker = new PlannerWorker();
    renderValidation();
    generateButton.firstChild.textContent = 'Đang tính… ';
    worker.addEventListener('message', ({ data }) => {
      if (data.error) {
        failed(data.error);
        return;
      }
      cancelGeneration();
      renderValidation();
      renderTeams(data.teams, settings, preview);
      if (showResults) revealResults();
    });
    worker.addEventListener('error', () => failed('Hãy thử tải lại trang rồi tính lại.'));
    worker.postMessage({ roster: rosterForHero(settings.hero), match: settings });
  } catch {
    failed('Trình duyệt chưa khởi động được bộ tính đội hình.');
  }
}

function revealResults() {
  const needsEmblems = !byId('meta-tools').hidden && !metaEmblemChoices.hidden && resultSummary.hidden;
  const heading = byId(needsEmblems ? 'meta-augment' : 'results-title');
  const { top, bottom } = heading.getBoundingClientRect();
  if (top >= 0 && bottom < window.innerHeight) return;
  heading.focus({ preventScroll: true });
  heading.scrollIntoView({ block: 'start' });
}

function renderMetaBuild(build) {
  const card = make('article', 'lineup');
  const details = make('div', 'team-details');
  const source = metaOrigins[build.origin];
  card.dataset.metaOrigin = build.origin;
  const average = build.avg?.toLocaleString('vi-VN', { maximumFractionDigits: 2 });
  const top4 = build.top4?.toLocaleString('vi-VN', { style: 'percent', maximumFractionDigits: 1 });
  const info = [`${build.slots ?? build.champions.length} ô`, build.tier && `Tier ${build.tier}`,
    average && `Hạng TB ${average}`, top4 && `Top 4 ${top4}`].filter(Boolean).join(' · ');
  const { assessment, emblemHolders } = build;
  const games = build.games?.toLocaleString('vi-VN');
  const traits = lineupTraits(build.traits, { emblemHolders, showInactive: false });
  const planned = { ...build, carries: assessment.carries, tanks: assessment.tanks };
  card.append(make('h3', 'board-build-name', build.name),
    renderBoard(build.champions, { collab: collabMembers(roster, []), build: planned, exactBuild: true,
      locked: new Set(metaMatchFilter ? match.lockedIds : []), emblemHolders }));
  if (emblemHolders.length) details.append(make('p', 'emblem-plan', emblemHolders.map(({ champion, trait }) =>
    `${championsById.get(champion).name} cầm Ấn ${traitNames.get(trait)}`).join(' · ')));
  if (build.ladder) details.append(ladderProgress(build.traits, build.ladder));
  const equipment = renderEquipment(planned, planned);
  if (equipment) details.append(equipment);
  details.append(renderMetaAssessment(build));
  const provenance = make('p', 'lineup-meta meta-reference');
  if (games) provenance.append(`${games} trận ${build.level ? `của phương án cấp ${build.level}` : 'trong nhóm đội hình'} · `);
  if (build.augmentGames) provenance.append(`${build.augmentGames.toLocaleString('vi-VN')} trận ghi nhận lõi đang xem · `);
  const link = make('a', 'meta-origin-link', source.name);
  link.href = source.href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  provenance.append(link);
  details.append(provenance);
  return { card, traits, info, details };
}

function ladderProgress(traits, target) {
  const reached = new Set(traits.filter(({ reached }) => reached).map(({ id }) => id));
  const active = roster.traits.filter((trait) => reached.has(trait.id) && isNonUniqueTrait(trait)).length;
  return make('p', 'lineup-meta emblem-gains', `${active} tộc/hệ không độc nhất đang kích · Mốc đầu ${target}`);
}

function renderMetaAssessment(build) {
  const { front, back, close, defenseRating, rangedRating, damageRating, utility } = build.assessment;
  const section = make('section', 'meta-assessment');
  const details = make('dl');
  const names = (ids) => ids.map((id) => championsById.get(id).name).join(', ');
  const leads = (group) => group.slice(0, 2).map(({ id }) =>
    `${championsById.get(id).name}${build.stars.get(id) >= 3 ? ` ${build.stars.get(id)}★` : ''}`).join(', ');
  const grade = (rating) => rating >= 0.89 ? 'Mạnh' : rating >= 0.66 ? 'Khá' : 'Mỏng';
  const roleText = (group, rating) => group.length ? `${grade(rating)} · ${leads(group)}` : 'Chưa có tướng đảm nhiệm';
  const conditions = build.requiredAugments.map(({ name }) => name).join(', ');
  const requirements = conditions ? `Cần ${conditions} để chơi chủ lực như mẫu` : 'Chưa thấy dấu hiệu cần lõi tướng riêng';
  const rows = [
    ['Lõi tướng', requirements],
    ['Chống chịu', roleText(front, defenseRating)],
    ['Sát thương tầm xa', roleText(back, rangedRating)],
    ...(close.length ? [['Sát thương cận chiến', `${leads(close)}${damageRating >= 0.89 && !back.length ? ' · Nguồn sát thương chính' : ''}`]] : []),
  ];
  for (const [title, value] of rows) details.append(make('dt', '', title), make('dd', '', value));
  section.append(make('h3', '', 'Đánh giá đội hình'), details);
  section.append(renderCombatReview(build.assessment, build.gear.size ? 'Với đồ trong mẫu' : 'Với đồ tham khảo'));
  if (build.missingUnlocks.length) section.append(make('p', 'lineup-meta', `Cần mở khóa ${names(build.missingUnlocks)}.`));
  if (back[0]?.exposed) section.append(make('p', 'lineup-meta', `${names([back[0].id])} đứng cao trong mẫu, dễ bị tiếp cận.`));
  if (utility.length) section.append(make('p', 'lineup-meta', utility.join(' · ')));
  return section;
}

function renderCombatReview(combat, equipped = 'Có đồ gợi ý') {
  const section = make('section', 'combat-review');
  section.append(make('h4', '', 'Ước tính giao tranh'));
  const stats = make('dl');
  const increase = (base, next) => base && next > base ? ` (+${Math.round((next / base - 1) * 100)}%)` : '';
  for (const [label, result] of [['Chưa có đồ', combat.withoutItems], [equipped, combat.withItems]]) {
    const damage = increase(combat.withoutItems.damage, result.damage);
    const defense = increase(combat.withoutItems.protection, result.protection);
    stats.append(make('dt', '', label),
      make('dd', '', `Sát thương ${combatGrade(result.damageRating).toLowerCase()}${damage} · Chống chịu ${combatGrade(result.defenseRating).toLowerCase()}${defense}`));
  }
  section.append(stats);
  return section;
}

function renderMetaSizes(value = 0) {
  const sizes = [...new Set(meta?.comps.flatMap(({ slots, variants }) => [slots, ...variants.map((variant) => variant.slots)]) ?? [])]
    .sort((a, b) => a - b);
  const select = byId('meta-size');
  select.replaceChildren(new Option('Tất cả', '0'),
    ...sizes.map((slots) => new Option(`${slots} ô`, String(slots))));
  select.value = sizes.includes(value) ? String(value) : '0';
}

function renderMetaOrigins() {
  const select = byId('meta-origin');
  const current = select.value;
  const sources = Object.keys(metaOrigins).filter((id) => meta?.counts[id]);
  select.replaceChildren(new Option('Tất cả', 'all'), ...sources.map((id) => new Option(metaOrigins[id].name, id)),
    new Option('Tự ghép theo sức mạnh', 'generated'));
  select.value = sources.includes(current) || current === 'generated' ? current : 'all';
}

function renderAugmentEmblemFields(augments) {
  hideDetailsIn(metaEmblemChoices);
  const previous = document.activeElement;
  const focusId = metaEmblemChoices.contains(previous) ? previous.id : '';
  const groups = augments.filter(({ emblemChoices }) => emblemChoices).map((augment) => {
    const group = make('section', 'augment-emblem-group');
    const groupHeading = make('div', 'augment-emblem-heading');
    const slots = make('div', 'augment-emblem-slots');
    const choices = augmentEmblemChoices(roster, augment, match.augmentEmblems);
    const ready = choices.slice(0, augment.emblemChoices).filter(Boolean).length;
    const title = make('h4', '', `Ấn từ ${augment.name}`);
    title.id = `augment-emblem-title-${augment.id}`;
    group.setAttribute('aria-labelledby', title.id);
    groupHeading.append(title, make('span', '', `${ready}/${augment.emblemChoices} đã chọn`));
    const count = Math.max(augment.emblemChoices + 1, choices.findLastIndex(Boolean) + 2);
    choices.slice(0, count).forEach((id, index) => {
      const required = index < augment.emblemChoices;
      const button = make('button', 'augment-emblem-slot');
      button.type = 'button';
      button.id = `augment-emblem-${augment.id}-${index}`;
      button.dataset.augment = augment.id;
      button.dataset.index = index;
      button.dataset.filled = Boolean(id);
      button.setAttribute('aria-haspopup', 'dialog');
      if (id) button.dataset.detailTrait = id;
      const empty = make('span', 'emblem-slot-placeholder', '+');
      empty.setAttribute('aria-hidden', 'true');
      const text = make('span', 'emblem-slot-text');
      text.append(make('small', '', required ? `Ấn ${index + 1}` : `Ấn ${index + 1} · nếu đã nhận`),
        make('strong', '', id ? traitNames.get(id) : required ? 'Chọn Ấn' : 'Thêm Ấn'));
      button.append(id ? traitIcon(id) : empty, text);
      slots.append(button);
    });
    group.append(groupHeading, slots);
    return group;
  });
  metaEmblemChoices.replaceChildren(...groups);
  metaEmblemChoices.hidden = !groups.length;
  if (focusId) byId(focusId)?.focus({ preventScroll: true });
}

function renderAugmentBuilds({ showResults = false } = {}) {
  if (!viewedAugment) return;
  cancelGeneration();
  renderValidation();
  const size = Number(byId('meta-size').value);
  const origin = byId('meta-origin').value;
  const apply = byId('apply-meta-augment');
  const selected = match.augmentIds.includes(viewedAugment.id);
  apply.disabled = !selected && match.augmentIds.length >= maxAugments;
  apply.setAttribute('aria-pressed', metaMatchFilter);
  apply.textContent = metaMatchFilter ? 'Bỏ lọc theo trận' : 'Lọc theo trận hiện tại';
  byId('meta-size').disabled = metaMatchFilter;
  const settings = metaMatchFilter ? planSettings() : { ...starterMatch(roster), mode: 'balanced', augmentIds: [viewedAugment.id], metaReferences: [] };
  settings.augmentEmblems = match.augmentEmblems;
  const augments = resolveAugments(roster, settings.augmentIds);
  const revealed = resolveAugmentEmblems(roster, augments, settings.augmentEmblems);
  renderAugmentEmblemFields(augments);
  const status = byId('meta-status');
  if (meta) {
    const date = new Intl.DateTimeFormat('vi-VN', {
      dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
    }).format(new Date(meta.updated));
    const stale = Date.now() - Date.parse(meta.updated) > 24 * 60 * 60 * 1000;
    status.textContent = `Patch ${meta.patch} · ${Object.values(meta.counts).filter(Boolean).length} bộ dữ liệu · ${liveMeta ? 'Trực tuyến' : 'Đã lưu'} · ${date} (giờ VN)${stale ? ' · Có thể đã cũ' : ''}`;
  } else {
    status.textContent = 'Chưa có dữ liệu meta cho bộ tướng đang dùng.';
  }

  if (revealed.missing.length) {
    const detail = revealed.missing.map(({ augment, remaining }) => `${augment.name} còn thiếu ${remaining} Ấn`).join(' · ');
    setResultState('Chọn Ấn trước khi xếp đội hình', `${detail}.`);
    if (showResults) revealResults();
    return;
  }

  const builds = origin === 'generated' ? [] :
    buildsForAugment(meta, roster, viewedAugment, size, metaMatchFilter ? settings : undefined, settings.augmentEmblems, origin);

  if (origin !== 'generated' && !metaData && snapshotRequest && roster.portraitSet === 'tft-set-19') {
    setResultState('Đang nạp đội hình meta…', 'Đang mở dữ liệu mùa đi kèm.');
    return;
  }

  if (builds.length) {
    renderLineupChoices(builds, renderMetaBuild, { reset: showResults });
    const matched = builds.some(({ augmentGames }) => augmentGames);
    const compatible = builds.some(({ fit }) => fit > 0);
    const heroPlan = builds.some(({ requiredAugments }) => requiredAugments.some(({ id }) => id === viewedAugment.id));
    const method = revealed.emblems.length ? 'Xếp theo Ấn đã nhận' : matched ? 'Có thống kê dùng lõi' : heroPlan ? 'Theo điều kiện lõi tướng'
      : compatible ? 'Ghép theo tướng hoặc tộc/hệ' : 'Meta chung của patch';
    resultsCaption.textContent = `${builds.length} đội hình · ${metaMatchFilter ? `Cấp ${settings.level} · ` : ''}${method}`;
    resultsCaption.hidden = false;
    if (showResults) revealResults();
    return;
  }

  if (origin !== 'all' && origin !== 'generated') {
    setResultState('Nguồn này chưa có bài hợp lõi và bộ lọc', 'Chọn “Tất cả” ở mục Nguồn để xem thêm.');
    return;
  }

  if (size && !metaMatchFilter && origin !== 'generated') {
    setResultState('Chưa có đội hình phù hợp', 'Bỏ lọc số ô để xem thêm phương án.');
    return;
  }

  if (metaMatchFilter && generateButton.disabled) {
    setResultState('Chưa tạo được đội hình', byId('match-validation').textContent);
    return;
  }
  const unlocks = heroAugmentUnlocks(roster, augments);
  settings.unlockedIds = [...new Set([...settings.unlockedIds, ...unlocks])];
  if (origin === 'generated' && size && !metaMatchFilter) {
    settings.level = Math.max(1, Math.min(roster.maxLevel, size - bonusSlots(augments)));
  }
  settings.magicIds = [...(meta?.magic ?? [])];
  settings.meleeIds = [...(meta?.melee ?? [])];
  settings.unitGear = emblemUnitGear(meta);
  if (revealed.emblems.length) {
    if (origin !== 'generated') settings.metaReferences = emblemReferences(meta, roster, revealed.emblems, settings.level,
      [...settings.unlockedIds, ...settings.lockedIds]);
  }
  if (viewedAugment.focusChampion) {
    const form = heroAugmentForm(roster, viewedAugment.id);
    const id = viewedAugment.focusChampion;
    const required = form?.partner ? [id, form.partner] : [id];
    settings.lockedIds = [...new Set([...settings.lockedIds, ...required])];
    if (form) {
      const source = meta?.comps.find(({ requiredAugments }) => requiredAugments.some(({ id }) => id === viewedAugment.id));
      settings.hero = { id, melee: form.melee, gear: origin === 'generated' ? undefined : source?.gear.get(id) };
    }
  }
  generate({ showResults, settings, preview: true });
}

function updateMetaResults() {
  if (workflow === 'opening') {
    renderOpening();
  } else if (viewedAugment) {
    renderMetaSizes(Number(byId('meta-size').value));
    renderMetaOrigins();
    renderAugmentBuilds();
  } else if ((workflow === 'collad' && submittedCollab) || (workflow === 'emblem' && match.emblemIds.length)) {
    cancelGeneration();
    renderValidation();
    generate();
  }
}

function renderPatchStatus(detail) {
  const game = officialPatch?.gamePatch ?? bundledPatch.patch;
  const upcoming = comparePatches(game, activeSet19.patch) > 0;
  const current = imported ? 'Đang dùng dữ liệu đã nhập' : `Dữ liệu ${activeSet19.patch}`;
  const state = detail ?? (upcoming ? 'Đang chờ dữ liệu phù hợp' : '');
  byId('patch-status').textContent = [upcoming ? `Riot công bố ${game}` : `Game ${game}`, current, state].filter(Boolean).join(' · ');
  byId('patch-notes').href = officialPatch?.notes ?? bundledPatch.notes;
}

function applyPendingPatch() {
  if (!pendingPatch || document.querySelector('dialog[open]')) return;
  const previous = viewedAugment?.id;
  const filtered = metaMatchFilter;
  const generated = submittedCollab || (workflow === 'emblem' && Boolean(match.emblemIds.length));
  activeSet19 = pendingPatch;
  pendingPatch = null;
  if (!imported) {
    match = validateMatch(match, activeSet19.roster);
    renderDataset();
    matchChanged();
    if (workflow === 'augment' && roster.augments.some(({ id }) => id === previous)) openAugment(previous, { useMatch: filtered });
    else if (generated) generate();
  }
  renderPatchStatus();
}

function refreshGamePatch(force = false) {
  if (patchRequest || (!force && Date.now() - lastPatchCheck < patchCheckInterval)) return;
  lastPatchCheck = Date.now();
  const button = byId('check-patch');
  button.disabled = true;
  if (force) renderPatchStatus('Đang kiểm tra cập nhật…');
  patchRequest = checkPatch(pendingPatch ?? activeSet19)
    .then(({ manifest, dataset, retry }) => {
      const previous = officialPatch?.gamePatch ?? bundledPatch.patch;
      if (comparePatches(manifest.gamePatch, previous) < 0) return;
      officialPatch = manifest;
      if (dataset) pendingPatch = dataset;
      try { savePatchCache(localStorage, manifest, pendingPatch ?? activeSet19); } catch { /* Storage may be disabled. */ }
      applyPendingPatch();
      const message = retry ? 'Dữ liệu mới đang đồng bộ' : pendingPatch ? 'Sẽ áp dụng sau khi đóng cửa sổ' :
        force && comparePatches(manifest.gamePatch, activeSet19.patch) === 0 ? 'Đã kiểm tra' : '';
      renderPatchStatus(message || undefined);
      refreshMeta();
    })
    .catch(() => renderPatchStatus(force ? 'Chưa kết nối được nguồn cập nhật' : undefined))
    .finally(() => { patchRequest = null; button.disabled = false; });
}

function refreshMeta() {
  if (roster.portraitSet !== 'tft-set-19') return;
  snapshotRequest ??= import('./meta-snapshot.json').then(({ default: data }) => {
    if (metaData) return;
    metaData = data;
    if (roster.portraitSet !== 'tft-set-19') return;
    meta = parseMeta(metaData, roster, metaSupplement);
    updateMetaResults();
  }).catch(() => {
    snapshotRequest = null;
    if (viewedAugment) renderAugmentBuilds();
  });
  supplementRequest ??= import('./meta-supplement.json').then(({ default: data }) => {
    metaSupplement = data;
    if (!metaData || roster.portraitSet !== 'tft-set-19') return;
    meta = parseMeta(metaData, roster, metaSupplement);
    updateMetaResults();
  }).catch(() => { supplementRequest = null; });
  if (pendingMeta || Date.now() - lastMetaRequest < metaInterval) return;
  lastMetaRequest = Date.now();
  pendingMeta = fetch(metaSource, { cache: 'no-store', signal: AbortSignal.timeout(8000) })
    .then((response) => {
      if (!response.ok) throw new Error('Nguồn meta tạm thời không phản hồi.');
      return response.json();
    })
    .then((data) => {
      if (roster.portraitSet !== 'tft-set-19') return;
      const updated = parseMeta(data, roster, metaSupplement);
      const order = meta && updated ? comparePatches(updated.patch, meta.patch) : 0;
      if (updated && (!meta || order > 0 || (order !== null && order === 0 && Date.parse(updated.updated) >= Date.parse(meta.updated)))) {
        meta = updated;
        metaData = data;
        liveMeta = true;
        updateMetaResults();
      }
    })
    .catch(() => {
      liveMeta = false;
      if (viewedAugment) renderAugmentBuilds();
      if (workflow === 'opening') renderOpening();
    })
    .finally(() => { pendingMeta = null; });
}

function openAugment(id, { useMatch = false } = {}) {
  viewedAugment = roster.augments.find((augment) => augment.id === id);
  if (!viewedAugment) return;
  metaMatchFilter = useMatch;
  byId('meta-tools').hidden = false;
  byId('meta-augment').textContent = viewedAugment.name;
  byId('meta-augment-icon').replaceChildren(augmentIcon(viewedAugment));
  const tier = byId('meta-tier');
  tier.className = `augment-tier ${viewedAugment.tier}`;
  tier.textContent = augmentTiers[viewedAugment.tier];
  const english = byId('meta-augment-english');
  english.textContent = viewedAugment.englishName ?? '';
  english.hidden = !english.textContent || english.textContent === viewedAugment.name;
  const description = byId('meta-description');
  description.textContent = viewedAugment.description ?? '';
  description.hidden = !description.textContent;
  const rounds = byId('meta-rounds');
  rounds.textContent = viewedAugment.rounds?.length ? `Vòng ${viewedAugment.rounds.join(' · ')}` : 'Chưa rõ vòng xuất hiện';
  rounds.hidden = !viewedAugment.description && !viewedAugment.rounds?.length;
  byId('meta-source').href = metaProject;
  byId('meta-source').hidden = roster.portraitSet !== 'tft-set-19';
  renderMetaSizes();
  renderMetaOrigins();
  for (const option of augmentOptions.querySelectorAll('button')) option.setAttribute('aria-pressed', id === option.dataset.augment);
  refreshMeta();
  renderAugmentBuilds({ showResults: true });
}

byId('meta-size').addEventListener('change', () => renderAugmentBuilds());
byId('meta-origin').addEventListener('change', () => renderAugmentBuilds({ showResults: true }));
function focusMatchSetup() {
  let target = augmentSearch;
  if (workflow === 'emblem') {
    target = byId('add-emblem');
  } else if (byId('augment-setup').hidden) {
    matchFilters.open = true;
    target = search;
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center' });
}

boardSettings.addEventListener('click', focusMatchSetup);
byId('change-meta-augment').addEventListener('click', focusMatchSetup);
metaEmblemChoices.addEventListener('click', (event) => {
  const slot = event.target.closest('button[data-augment]');
  const augment = roster.augments.find(({ id }) => id === slot?.dataset.augment);
  if (!augment) return;
  const index = Number(slot.dataset.index);
  const choices = augmentEmblemChoices(roster, augment, match.augmentEmblems);
  chooseEmblem({ title: `${augment.name} · Ấn ${index + 1}`, options: augmentEmblemOptions(roster, augment), selected: choices[index],
    onSelect: (id) => {
      choices[index] = id;
      match.augmentEmblems[augment.id] = choices;
      save();
      renderAugmentBuilds();
      byId(slot.id)?.focus({ preventScroll: true });
    },
  });
});
byId('apply-meta-augment').addEventListener('click', () => {
  if (!viewedAugment) return;
  matchFilters.open = true;
  metaMatchFilter = !metaMatchFilter;
  if (!match.augmentIds.includes(viewedAugment.id)) {
    if (match.augmentIds.length >= maxAugments) return;
    match.augmentIds.push(viewedAugment.id);
    save();
    renderAugments();
  }
  renderAugmentBuilds({ showResults: true });
});
window.setInterval(() => {
  if ((viewedAugment || workflow !== 'augment') && document.visibilityState === 'visible') refreshMeta();
}, metaInterval);

byId('workflows').addEventListener('change', (event) => {
  workflow = event.target.value;
  matchChanged();
  renderWorkflow();
  if (workflow !== 'augment') refreshMeta();
});

byId('add-emblem').addEventListener('click', () => {
  if (match.emblemIds.length >= maxManualEmblems) return;
  chooseEmblem({ title: 'Thêm Ấn tộc/hệ', options: roster.emblemTraits, onSelect: (id) => {
    match.emblemIds.push(id);
    renderEmblems();
    if (byId('add-emblem').disabled) pickedEmblems.querySelector('.owned-emblem:last-child button')?.focus({ preventScroll: true });
    matchChanged();
    generate();
  } });
});

pickedEmblems.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-emblem-index]');
  if (!button) return;
  match.emblemIds.splice(Number(button.dataset.emblemIndex), 1);
  renderEmblems();
  byId('add-emblem').focus();
  matchChanged();
  if (match.emblemIds.length) generate();
});

matchFilters.addEventListener('toggle', () => {
  if (matchFilters.open) renderRoster();
});
document.querySelector('.switcher').addEventListener('change', (event) => {
  picker = event.target.value;
  renderRoster();
  renderSelection();
});
rosterList.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-champion]');
  if (button) toggleChampion(button.dataset.champion);
});
rosterList.addEventListener('contextmenu', (event) => {
  const button = event.target.closest('button[data-champion]');
  if (!button) return;
  event.preventDefault();
  openChampionGuide(button.dataset.champion);
});
pickedList.addEventListener('click', (event) => {
  const chip = event.target.closest('button[data-champion]');
  if (!chip) return;
  const index = [...pickedList.children].indexOf(chip);
  toggleChampion(chip.dataset.champion);
  (pickedList.querySelectorAll('button')[index] ??
   pickedList.querySelector('button:last-child') ?? search).focus();
});
search.addEventListener('input', renderRoster);
function resetAugmentResults() {
  renderAugmentOptions();
  augmentOptions.scrollTop = 0;
}

augmentSearch.addEventListener('input', resetAugmentResults);
byId('augment-tiers').addEventListener('change', (event) => {
  augmentTier = event.target.value;
  resetAugmentResults();
});
augmentOptions.addEventListener('click', (event) => {
  const option = event.target.closest('button[data-augment]');
  if (!option) return;
  openAugment(option.dataset.augment);
});
pickedAugments.addEventListener('click', (event) => {
  const chip = event.target.closest('button[data-augment]');
  if (!chip) return;
  toggleAugment(chip.dataset.augment);
  (pickedAugments.querySelector('button') ?? augmentSearch).focus();
});
levelInput.addEventListener('change', () => {
  const updateTeams = submittedCollab || (workflow === 'emblem' && match.emblemIds.length);
  match.level = Number(levelInput.value);
  matchChanged({ updateMeta: true });
  if (updateTeams) generate();
});
modeInput.addEventListener('change', () => {
  const updateTeams = submittedCollab;
  match.mode = modeInput.value;
  matchChanged();
  if (updateTeams) generate();
});
generateButton.addEventListener('click', () => {
  if (viewedAugment && (metaMatchFilter || viewedAugment.emblemChoices)) {
    renderAugmentBuilds({ showResults: true });
    return;
  }
  viewedAugment = null;
  byId('meta-tools').hidden = true;
  renderAugmentOptions();
  generate({ showResults: true });
});
byId('reset-match').addEventListener('click', () => {
  match = starterMatch(roster);
  notify('');
  renderDataset();
  matchChanged();
});

byId('import-roster').addEventListener('click', () => rosterFile.click());
rosterFile.addEventListener('change', async () => {
  const file = rosterFile.files[0];
  rosterFile.value = '';
  if (!file) return;
  try {
    if (file.size > 256 * 1024) throw new Error('Tệp JSON không được vượt quá 256 KB.');
    let data;
    try {
      data = JSON.parse(await file.text());
    } catch {
      throw new Error('Tệp không đọc được dưới dạng JSON.');
    }
    imported = parseRoster(data);
    match = starterMatch(imported);
    renderDataset();
    matchChanged();
    notify(`Đã nhập ${imported.name} với ${imported.champions.length} tướng.`);
  } catch (error) {
    notify(error.message, true);
  }
});
byId('use-set19').addEventListener('click', () => {
  imported = null;
  match = starterMatch(activeSet19.roster);
  notify('');
  renderDataset();
  matchChanged();
});
byId('download-set19').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(activeSet19.snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = make('a');
  link.href = url;
  link.download = `TFT-Nexus-v${version}-Set19-${activeSet19.patch}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

byId('app-version').textContent = `v${version}`;
byId('check-patch').addEventListener('click', () => refreshGamePatch(true));
window.addEventListener('online', () => refreshGamePatch(true));
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshGamePatch(); });
document.addEventListener('close', () => setTimeout(applyPendingPatch), true);
window.setInterval(() => { if (!document.hidden) refreshGamePatch(); }, patchCheckInterval);
renderDataset();
matchChanged();
refreshGamePatch();
if (workflow !== 'augment') refreshMeta();
const incompleteAugments = workflow === 'augment' && resolveAugmentEmblems(roster,
  resolveAugments(roster, match.augmentIds), match.augmentEmblems).missing;
if (incompleteAugments?.length) {
  openAugment(incompleteAugments[0].augment.id, { useMatch: true });
} else if ((workflow === 'augment' && (match.augmentIds.length || match.lockedIds.length || match.unlockedIds.length)) ||
    (workflow === 'emblem' && match.emblemIds.length) ||
    (workflow === 'collad' && match.colladIds.length)) generate();
