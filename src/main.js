import './styles.css';
import { augmentIcons, augmentTiers, bonusSlots, maxAugments, resolveAugments } from './augments.js';
import { set19Roster, set19Snapshot } from './set19-roster.js';
import { championSlot, modes } from './planner.js';
import { portraitFor } from './portraits.js';
import PlannerWorker from './planner.worker.js?worker&inline';
import { collabMembers, colladId, parseRoster, roles } from './roster.js';

const storageKey = 'tft-nexus-v1';
const augmentPageSize = 12;
const byId = (id) => document.getElementById(id);
const selectionFields = { collad: 'colladIds', locked: 'lockedIds', unlocked: 'unlockedIds' };
const selectionDescriptions = {
  locked: 'Tướng được chọn sẽ có mặt trong mọi đội hình đề xuất.',
  unlocked: 'Đánh dấu tướng bạn đã mở khóa trong trận để đưa họ vào các gợi ý.',
};

function make(tag, className, content) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function starterMatch(roster) {
  return { level: Math.min(7, roster.maxLevel), colladIds: [], lockedIds: [], unlockedIds: [], augmentIds: [], mode: 'balanced' };
}

function restore() {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey));
    if (stored?.match) {
      const imported = stored.imported ? parseRoster(stored.imported) : null;
      const roster = imported ?? set19Roster;
      const match = starterMatch(roster);
      const saved = stored.match;
      if (Number.isInteger(saved.level) && saved.level >= 1 && saved.level <= roster.maxLevel) {
        match.level = saved.level;
      }
      if (typeof saved.mode === 'string' && Object.hasOwn(modes, saved.mode)) match.mode = saved.mode;
      const ids = new Set(roster.champions.map(({ id }) => id));
      const eligible = new Set(roster.champions.filter(({ colladEligible }) => colladEligible).map(({ id }) => id));
      const restoreIds = (values, allowed) =>
        Array.isArray(values) ? [...new Set(values.filter((id) => allowed.has(id)))] : [];
      match.colladIds = restoreIds(saved.colladIds, eligible);
      match.lockedIds = restoreIds(saved.lockedIds, ids);
      const unlockable = new Set(roster.champions.filter(({ unlockRequired }) => unlockRequired).map(({ id }) => id));
      match.unlockedIds = restoreIds(saved.unlockedIds, unlockable);
      match.augmentIds = restoreIds(saved.augmentIds, new Set(roster.augments.map(({ id }) => id)))
        .slice(0, maxAugments);
      return { imported, match };
    }
  } catch {
    // Storage may be unavailable or contain data from an unsupported format.
  }
  return { imported: null, match: starterMatch(set19Roster) };
}

let { imported, match } = restore();
let picker = 'collad';
let augmentTier = 'all';
let augmentLimit = augmentPageSize;
let roster;
let championsById;
let traitNames;
let traitSearchNames;
let worker;

const levelInput = byId('level');
const modeInput = byId('mode');
const search = byId('champion-search');
const rosterList = byId('roster');
const pickedList = byId('picked');
const suggestions = byId('suggestions');
const generateButton = byId('generate');
const rosterFile = byId('roster-file');
const augmentSearch = byId('augment-search');
const augmentOptions = byId('augment-options');
const pickedAugments = byId('picked-augments');

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ imported, match }));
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
    image.src = url;
    image.addEventListener('error', () => image.remove(), { once: true });
    mark.append(image);
  }
  return mark;
}

function normalized(text) {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replaceAll('đ', 'd').trim();
}

function modeLabel(mode) {
  return mode === 'collad' ? `Ưu tiên ${traitNames.get(colladId)}` : modes[mode];
}

function augmentEffects(augment) {
  const effects = [];
  if (augment.emblem) effects.push(`Ấn ${traitNames.get(augment.emblem)}`);
  if (augment.bonusSlots) effects.push(`+${augment.bonusSlots} ô đội hình`);
  if (augment.focusChampion) effects.push(`Ưu tiên ${championsById.get(augment.focusChampion).name}`);
  if (augment.focusTrait) effects.push(`Ưu tiên ${traitNames.get(augment.focusTrait)}`);
  if (augment.focusCost) effects.push(`Ưu tiên tướng ${augment.focusCost} vàng`);
  return effects;
}

function augmentIcon(augment) {
  const champion = championsById.get(augment.portraitChampion ?? augment.focusChampion);
  const kind = augment.iconKind ?? (augment.emblem || augment.focusTrait ? 'trait' : 'utility');
  const mark = make('span', `augment-icon ${augment.tier}`);
  mark.setAttribute('aria-hidden', 'true');
  mark.append(champion ? championMark(champion) : augmentIcons[kind]);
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

  augmentOptions.replaceChildren(...matches.slice(0, augmentLimit).map(({ augment, effects }) => {
    const button = make('button', 'augment-option');
    button.type = 'button';
    button.dataset.augment = augment.id;
    button.setAttribute('aria-pressed', selected.has(augment.id));
    button.disabled = selected.size === maxAugments && !selected.has(augment.id);
    const info = make('span', 'augment-option-info');
    info.append(make('strong', '', augment.name));
    if (augment.englishName && augment.englishName !== augment.name) {
      info.append(make('small', 'augment-english', augment.englishName));
    }
    info.append(make('small', 'augment-effect', effects.join(' · ') || 'Chưa có quy tắc xếp đội'));
    const tier = make('span', `augment-tier ${augment.tier}`, augmentTiers[augment.tier]);
    button.append(augmentIcon(augment), info, tier);
    return button;
  }));

  byId('more-augments').hidden = matches.length <= augmentLimit;
  byId('augment-search-status').textContent = matches.length
    ? `${Math.min(augmentLimit, matches.length)}/${matches.length} lõi`
    : 'Không tìm thấy lõi phù hợp.';
}

function renderAugments() {
  const selected = resolveAugments(roster, match.augmentIds);
  byId('augment-count').textContent = `${selected.length}/${maxAugments}`;
  pickedAugments.replaceChildren(...selected.map((augment) => {
    const button = make('button', 'pick augment-pick');
    button.append(augmentIcon(augment), make('span', '', `${augment.name} ×`));
    button.type = 'button';
    button.dataset.augment = augment.id;
    button.setAttribute('aria-label', `Bỏ lõi ${augment.name}`);
    button.title = augmentEffects(augment).join(' · ') || 'Chưa có quy tắc tính đội hình';
    return button;
  }));
  if (!selected.length) pickedAugments.append(make('span', 'none-selected', 'Chưa chọn lõi'));
  renderAugmentOptions();
}

function toggleAugment(id) {
  if (match.augmentIds.includes(id)) {
    match.augmentIds = match.augmentIds.filter((selected) => selected !== id);
  } else if (match.augmentIds.length < maxAugments) {
    match.augmentIds.push(id);
  }
  renderAugments();
  matchChanged();
}

function renderRoster() {
  const query = normalized(search.value);
  const selected = new Set(selectionIds());
  const matchesPicker = {
    collad: (champion) => champion.colladEligible,
    locked: () => true,
    unlocked: (champion) => champion.unlockRequired,
  };
  const available = roster.champions.filter((champion) => {
    const labels = champion.traits.flatMap((id) => traitSearchNames.get(id));
    return matchesPicker[picker](champion) &&
      normalized([champion.name, ...labels].join(' ')).includes(query);
  });

  rosterList.replaceChildren(...available.map((champion) => {
    const button = make('button', 'champion-option');
    button.type = 'button';
    button.dataset.champion = champion.id;
    button.setAttribute('aria-pressed', selected.has(champion.id));
    button.title = [roles[champion.role], ...champion.traits.map((id) => traitNames.get(id))].join(' · ');
    const text = make('span', 'champion-text');
    const role = champion.unlockRequired ? `${roles[champion.role]} · Mở khóa` : roles[champion.role];
    text.append(make('strong', '', champion.name), make('small', '', role));
    button.append(championMark(champion), text, make('span', 'cost', `${champion.cost}g`));
    return button;
  }));

  if (available.length === 0) rosterList.append(make('p', 'empty-roster', 'Không tìm thấy tướng phù hợp.'));
}

function renderSelection() {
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
    remove.setAttribute('aria-label', `Bỏ chọn ${name}`);
    return remove;
  }));
  if (ids.length === 0) pickedList.append(make('span', 'none-selected', 'Chưa chọn tướng'));
  const selected = new Set(ids);
  for (const button of rosterList.querySelectorAll('button[data-champion]')) {
    button.setAttribute('aria-pressed', selected.has(button.dataset.champion));
  }
}

function renderValidation() {
  const message = byId('match-validation');
  const slots = new Set(match.lockedIds.map((id) => championSlot(championsById.get(id))));
  let error = '';
  const size = match.level + bonusSlots(resolveAugments(roster, match.augmentIds));
  if (match.lockedIds.length > size) {
    error = 'Số tướng muốn giữ vượt quá số ô đội hình hiện tại.';
  } else if (slots.size < match.lockedIds.length) {
    error = 'Các biến thể loại trừ nhau không thể được giữ cùng lúc.';
  }
  message.textContent = error;
  message.hidden = !error;
  generateButton.disabled = Boolean(error || worker);
}

function setResultState(title, detail) {
  const box = make('div', 'empty-results');
  const ornament = make('span', 'empty-mark', '◇');
  ornament.setAttribute('aria-hidden', 'true');
  box.append(ornament, make('h3', '', title), make('p', '', detail));
  suggestions.replaceChildren(box);
  byId('result-status').textContent = title;
  byId('results-caption').textContent = 'Các phương án cho trận hiện tại.';
}

function cancelGeneration() {
  if (worker) worker.terminate();
  worker = null;
  suggestions.removeAttribute('aria-busy');
  generateButton.firstChild.textContent = 'Gợi ý đội hình ';
}

function matchChanged() {
  cancelGeneration();
  save();
  renderValidation();
  setResultState('Tính lại đội hình', 'Bấm “Gợi ý đội hình” để dùng thiết lập hiện tại.');
}

function toggleChampion(id) {
  const key = selectionFields[picker];
  const ids = match[key];
  match[key] = ids.includes(id) ? ids.filter((saved) => saved !== id) : [...ids, id];
  renderSelection();
  matchChanged();
}

function renderDataset() {
  roster = imported ?? set19Roster;
  championsById = new Map(roster.champions.map((champion) => [champion.id, champion]));
  traitNames = new Map(roster.traits.map(({ id, name }) => [id, name]));
  traitSearchNames = new Map(roster.traits.map(({ id, name, englishName }) => [id, [name, englishName ?? '']]));
  byId('collad-picker-name').textContent = `${traitNames.get(colladId)} trong trận`;
  modeInput.querySelector('option[value="collad"]').textContent = modeLabel('collad');
  byId('dataset').textContent = roster.name;
  byId('use-set19').hidden = !imported;
  byId('augment-setup').hidden = !roster.augments.length;
  byId('augment-picker').open = false;
  augmentSearch.value = '';
  augmentTier = 'all';
  augmentLimit = augmentPageSize;
  byId('augment-tiers').querySelector('input[value="all"]').checked = true;
  search.value = '';
  levelInput.replaceChildren(...Array.from({ length: roster.maxLevel }, (_, index) => {
    const level = index + 1;
    return new Option(`Cấp ${level}`, String(level));
  }));
  levelInput.value = match.level;
  modeInput.value = match.mode;
  renderRoster();
  renderSelection();
  renderAugments();
  renderValidation();
}

function renderTeam(team, index) {
  const card = make('article', 'panel lineup');
  const header = make('div', 'lineup-heading');
  const title = index === 0 ? 'Phù hợp nhất' : `Phương án ${index + 1}`;
  const titleNode = make('h3', '', title);
  const extra = team.champions.length - match.level;
  const slots = extra ? ` · ${team.champions.length} ô` : '';
  const meta = make('span', 'lineup-meta', `Cấp ${match.level}${slots} · ${team.cost} vàng`);
  header.append(titleNode, meta);

  const units = make('ul', 'lineup-units');
  const collad = collabMembers(roster, match.colladIds);
  const locked = new Set(match.lockedIds);
  const tankFirst = (id) => Number(championsById.get(id).role === 'tank');
  const sorted = [...team.champions].sort((a, b) =>
    tankFirst(b) - tankFirst(a) || Number(collad.has(b)) - Number(collad.has(a)),
  );
  for (const id of sorted) {
    const champion = championsById.get(id);
    const unit = make('li', 'lineup-unit');
    const notes = [roles[champion.role]];
    if (collad.has(id)) {
      unit.classList.add('is-collad');
      notes.push(traitNames.get(colladId));
    }
    const emblems = team.emblemHolders.filter(({ champion }) => champion === id)
      .map(({ trait }) => traitNames.get(trait));
    if (emblems.length) {
      unit.classList.add('has-emblem');
      notes.push(`Cầm Ấn ${emblems.join(', ')}`);
    }
    if (locked.has(id)) {
      unit.classList.add('is-locked');
      notes.push('Đã giữ');
    }
    const name = make('span', '', champion.name);
    name.append(make('span', 'sr-only', ` (${notes.join(', ')})`));
    unit.title = notes.join(' · ');
    unit.append(championMark(champion), name);
    units.append(unit);
  }

  const traits = make('ul', 'trait-list');
  const colladTrait = team.traits.find(({ id }) => id === colladId);
  const visibleTraits = team.traits.filter(({ id, reached, countBy, count }) =>
    id === colladId || reached || (countBy === 'stars' && count));
  for (const trait of visibleTraits) {
    const current = trait.id === colladId ? trait.count : trait.reached;
    const label = trait.id === colladId
      ? `${current} ${trait.name}${trait.reached ? ` · mốc ${trait.reached}` : ' · chưa kích'}`
      : trait.countBy === 'stars'
        ? `${trait.name} · ${trait.count} sao ước tính`
        : `${current} ${trait.name}`;
    const chip = make('li', trait.id === colladId ? 'trait collad-trait' : 'trait', label);
    if (trait.id === colladId && !trait.reached) chip.classList.add('inactive-trait');
    traits.append(chip);
  }
  const unlocked = new Set([...match.unlockedIds, ...match.lockedIds]);
  const availableCollabSlots = new Set([...collad].map((id) => championsById.get(id))
    .filter(({ id, unlockRequired }) => !unlockRequired || unlocked.has(id)).map(championSlot));
  if (colladTrait.next && availableCollabSlots.size >= colladTrait.next) {
    traits.append(make('li', 'next-trait', `Cần thêm ${colladTrait.next - colladTrait.count} cho mốc ${colladTrait.next} ${colladTrait.name}`));
  }

  card.append(header, units, traits);
  if (team.emblemHolders.length) {
    const items = team.emblemHolders.map(({ champion, trait }) =>
      `${championsById.get(champion).name} cầm Ấn ${traitNames.get(trait)}`);
    card.append(make('p', 'emblem-plan', items.join(' · ')));
  }
  if (team.upgrade) {
    const upgrade = make('div', 'upgrade');
    const champion = championsById.get(team.upgrade.champion);
    const description = make('p', '', `Thêm ${champion.name}`);
    if (team.upgrade.traits.length) {
      const activated = team.upgrade.traits.map(({ reached, name, countBy }) =>
        countBy === 'stars' ? `${name} (mốc ${reached} sao ước tính)` : `${reached} ${name}`,
      ).join(' · ');
      description.append(make('span', '', ` · Kích ${activated}`));
    }
    const newEmblems = team.upgrade.emblemHolders.filter((next) =>
      !team.emblemHolders.some(({ champion, trait }) => champion === next.champion && trait === next.trait));
    if (newEmblems.length) {
      const items = newEmblems.map(({ champion, trait }) =>
        `${championsById.get(champion).name} cầm Ấn ${traitNames.get(trait)}`);
      description.append(make('span', '', ` · ${items.join(' · ')}`));
    }
    upgrade.append(make('strong', '', `Cấp ${match.level + 1}`), description);
    card.append(upgrade);
  }
  return card;
}

function renderTeams(teams) {
  suggestions.replaceChildren(...teams.map(renderTeam));
  const augments = resolveAugments(roster, match.augmentIds);
  const applied = augments.filter((augment) => augmentEffects(augment).length);
  const detail = applied.length ? ` · Theo ${applied.length} lõi có quy tắc xếp đội` : '';
  byId('results-caption').textContent = `${teams.length} phương án · ${modeLabel(match.mode)}${detail}`;
  byId('result-status').textContent = `Đã tìm thấy ${teams.length} đội hình.`;
}

function generate({ showResults = false } = {}) {
  if (generateButton.disabled) return;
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
      renderTeams(data.teams);
      if (showResults && window.matchMedia('(max-width: 700px)').matches) {
        const heading = byId('results-title');
        heading.focus({ preventScroll: true });
        heading.scrollIntoView({ block: 'start' });
      }
    });
    worker.addEventListener('error', () => failed('Hãy thử tải lại trang rồi tính lại.'));
    worker.postMessage({ roster, match });
  } catch {
    failed('Trình duyệt chưa khởi động được bộ tính đội hình.');
  }
}

document.querySelector('.switcher').addEventListener('change', (event) => {
  picker = event.target.value;
  renderRoster();
  renderSelection();
});
rosterList.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-champion]');
  if (button) toggleChampion(button.dataset.champion);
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
  augmentLimit = augmentPageSize;
  renderAugmentOptions();
  augmentOptions.scrollTop = 0;
}

augmentSearch.addEventListener('input', resetAugmentResults);
byId('augment-tiers').addEventListener('change', (event) => {
  augmentTier = event.target.value;
  resetAugmentResults();
});
byId('more-augments').addEventListener('click', () => {
  const oldLimit = augmentLimit;
  augmentLimit += augmentPageSize;
  renderAugmentOptions();
  const options = [...augmentOptions.querySelectorAll('button')].slice(oldLimit);
  (options.find((option) => !option.disabled) ?? augmentSearch).focus();
});
augmentOptions.addEventListener('click', (event) => {
  const option = event.target.closest('button[data-augment]');
  if (!option) return;
  toggleAugment(option.dataset.augment);
  (augmentOptions.querySelector(`button[data-augment="${option.dataset.augment}"]:enabled`) ?? augmentSearch).focus();
});
pickedAugments.addEventListener('click', (event) => {
  const chip = event.target.closest('button[data-augment]');
  if (!chip) return;
  toggleAugment(chip.dataset.augment);
  (pickedAugments.querySelector('button') ?? byId('augment-picker').querySelector('summary')).focus();
});
levelInput.addEventListener('change', () => {
  match.level = Number(levelInput.value);
  matchChanged();
});
modeInput.addEventListener('change', () => {
  match.mode = modeInput.value;
  matchChanged();
});
generateButton.addEventListener('click', () => generate({ showResults: true }));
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
  match = starterMatch(set19Roster);
  notify('');
  renderDataset();
  matchChanged();
});
byId('download-set19').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(set19Snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = make('a');
  link.href = url;
  link.download = 'TFT-Nexus-Set19-19.1.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

renderDataset();
setResultState('Chọn tướng cho trận này', `Chọn ${traitNames.get(colladId)}, đặt cấp hiện tại rồi bấm “Gợi ý đội hình”.`);
if (match.colladIds.length || match.lockedIds.length || match.unlockedIds.length || match.augmentIds.length) generate();
