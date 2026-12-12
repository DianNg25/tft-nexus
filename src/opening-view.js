import { augmentTiers } from './augments.js';
import { openingComponents } from './opening-data.js';
import { adviseOpening, openingLimits, restoreOpening, roundTwoAugments, starsFor } from './opening.js';
import { boardColumns, boardRows } from './positioning.js';
import { metaOrigins } from './meta.js';

export function createOpeningView({ byId, make, normalized, championMark, augmentIcon, traitChip, traitIcon,
  hideDetailsIn, renderCombatReview, active, getContext, saveOpening }) {
  const results = byId('opening-results');
  const owned = byId('opening-owned');
  const offered = byId('opening-offered');
  const drops = byId('opening-drops');
  const components = byId('opening-components');
  const dialog = byId('opening-picker');
  const list = byId('opening-picker-list');
  const search = byId('opening-search');
  const addUnit = byId('opening-add-unit');
  const addAugment = byId('opening-add-augment');
  const level = byId('opening-level');

  let mode;
  let scenarioId;
  let state;
  let roster;

  function button(className, text) {
    const control = make('button', className, text);
    control.type = 'button';
    return control;
  }

  function icon(item) {
    if (!item.icon) return make('span', 'opening-item-placeholder', '◆');
    const image = make('img', 'opening-item-icon');
    image.src = item.icon;
    image.alt = '';
    image.decoding = 'async';
    return image;
  }

  function update(patch, focus) {
    const focused = document.activeElement?.id;
    state = { ...state, ...patch };
    saveOpening(state);
    render();
    if (focus || focused) byId(focus ?? focused)?.focus({ preventScroll: true });
  }

  function removable(text, mark, label, id, remove) {
    const row = make('div', 'opening-entry');
    row.append(mark, make('strong', '', text));
    const close = button('owned-emblem-remove', '×');
    close.id = id;
    close.setAttribute('aria-label', label);
    close.addEventListener('click', remove);
    row.append(close);
    return row;
  }

  for (const [id, item] of Object.entries(openingComponents)) {
    const control = button('opening-component');
    control.id = `opening-add-${id}`;
    control.title = item.name;
    control.setAttribute('aria-label', `Thêm ${item.name}`);
    control.append(icon(item), make('span', '', item.name));
    control.addEventListener('click', () => {
      if (state.components.length < openingLimits.components) update({ components: [...state.components, id] });
    });
    components.append(control);
  }

  function renderInputs(supported) {
    const counts = new Map();
    for (const id of state.components) counts.set(id, (counts.get(id) ?? 0) + 1);
    byId('opening-drop-count').textContent = `${state.components.length} mảnh`;
    byId('opening-offer-count').textContent = `${state.offered.length}/3`;
    for (const control of components.children) control.disabled = !supported || state.components.length >= openingLimits.components;
    addUnit.disabled = !supported || state.owned.length >= openingLimits.owned;
    addAugment.disabled = !supported || state.offered.length >= openingLimits.offered;
    level.disabled = !supported;
    level.value = state.level;

    drops.replaceChildren(...[...counts].map(([id, count]) => {
      const item = openingComponents[id];
      const mark = icon(item);
      const chip = removable(count > 1 ? `${item.name} ×${count}` : item.name, mark, `Bớt một ${item.name}`,
        `opening-drop-${id}`, () => {
          const index = state.components.indexOf(id);
          update({ components: state.components.filter((_, i) => i !== index) }, count > 1 ? `opening-drop-${id}` : `opening-add-${id}`);
        });
      return chip;
    }));

    hideDetailsIn(owned);
    owned.replaceChildren(...state.owned.map(({ id, copies }) => {
      const champion = roster.champions.find((unit) => unit.id === id);
      const art = championMark(champion);
      art.dataset.detailChampion = id;
      art.dataset.detailStars = starsFor(copies);
      const row = removable(champion.name, art, `Bỏ ${champion.name}`, `opening-remove-${id}`,
        () => update({ owned: state.owned.filter((unit) => unit.id !== id) }, addUnit.id));
      const control = make('select', 'opening-copies');
      control.id = `opening-copies-${id}`;
      control.setAttribute('aria-label', `Số bản sao của ${champion.name}`);
      for (let count = 1; count <= 9; count++) {
        control.append(new Option(`${starsFor(count)}★ · ${count} bản`, count, false, count === copies));
      }
      control.addEventListener('change', () => update({ owned: state.owned.map((unit) =>
        unit.id === id ? { id, copies: Number(control.value) } : unit) }));
      row.insertBefore(control, row.lastElementChild);
      return row;
    }));

    offered.replaceChildren(...state.offered.map((id) => {
      const augment = roster.augments.find((entry) => entry.id === id);
      return removable(augment.name, augmentIcon(augment), `Bỏ lõi ${augment.name}`, `opening-remove-${id}`, () => {
        if (scenarioId === id) scenarioId = undefined;
        update({ offered: state.offered.filter((entry) => entry !== id) }, addAugment.id);
      });
    }));
  }

  function paintPicker() {
    const query = normalized(search.value);
    const augment = mode === 'augment';
    const tier = roster.augments.find(({ id }) => id === state.offered[0])?.tier;
    const candidates = (augment
      ? roundTwoAugments(roster).filter(({ id, tier: kind }) => !state.offered.includes(id) && (!tier || tier === kind))
      : roster.champions.filter(({ id }) => !state.owned.some((unit) => unit.id === id)))
      .filter((item) => normalized([item.name, item.englishName ?? '', augment ? augmentTiers[item.tier] : ''].join(' ')).includes(query))
      .sort((a, b) => augment ? a.name.localeCompare(b.name, 'vi') : a.cost - b.cost || a.name.localeCompare(b.name, 'vi'));
    list.replaceChildren(...candidates.map((item) => {
      const control = button('opening-picker-option');
      control.dataset.option = item.id;
      if (!augment) control.dataset.detailChampion = item.id;
      const note = augment ? `${augmentTiers[item.tier]}${item.rounds?.length ? '' : ' · Chưa rõ vòng'}` :
        `${item.cost} vàng${item.unlockRequired ? ' · Cần mở khóa' : ''}`;
      const caption = make('span', 'opening-option-title');
      caption.append(make('strong', '', item.name), make('small', '', note));
      control.append(augment ? augmentIcon(item, true) : championMark(item), caption);
      return control;
    }));
    if (!candidates.length) list.append(make('p', 'emblem-picker-empty', 'Không tìm thấy kết quả.'));
  }

  function pick(type) {
    mode = type;
    const augment = mode === 'augment';
    byId('opening-picker-title').textContent = augment ? 'Chọn lõi xuất hiện ở 2-1' : 'Chọn tướng đang có';
    search.placeholder = augment ? 'Tìm tên lõi hoặc bậc lõi…' : 'Tìm tên tướng…';
    search.value = '';
    paintPicker();
    dialog.showModal();
    list.scrollTop = 0;
    search.focus();
  }

  addUnit.addEventListener('click', () => pick('unit'));
  addAugment.addEventListener('click', () => pick('augment'));
  search.addEventListener('input', paintPicker);
  list.addEventListener('click', (event) => {
    const choice = event.target.closest('[data-option]')?.dataset.option;
    if (!choice) return;
    dialog.close();
    if (mode === 'augment') {
      scenarioId = undefined;
      update({ offered: [...state.offered, choice] }, state.offered.length + 1 === openingLimits.offered ?
        `opening-remove-${choice}` : addAugment.id);
    } else {
      update({ owned: [...state.owned, { id: choice, copies: 1 }] }, `opening-copies-${choice}`);
    }
  });
  level.addEventListener('change', () => update({ level: Number(level.value) }));
  byId('opening-reset').addEventListener('click', () => {
    scenarioId = undefined;
    update(restoreOpening(roster));
  });

  function paintBoard(plan) {
    const field = make('div', 'battlefield opening-battlefield');
    const hex = make('div', 'hex-board');
    hex.setAttribute('role', 'group');
    hex.setAttribute('aria-label', 'Bàn cờ mở trận');
    const units = new Map(plan.units.map((unit) => [unit.id, unit]));
    for (let row = 0; row < boardRows; row++) {
      const line = make('div', 'hex-row');
      for (let column = 0; column < boardColumns; column++) {
        const unit = units.get(plan.cells[row * boardColumns + column]);
        const tile = make('div', unit ? 'hex-cell lineup-unit' : 'hex-cell');
        if (unit) {
          tile.dataset.cost = unit.cost;
          tile.dataset.detailChampion = unit.id;
          tile.dataset.detailStars = unit.stars;
          tile.tabIndex = 0;
          tile.setAttribute('aria-label', `${unit.name} ${unit.stars} sao, hàng ${row + 1}, ô ${column + 1}`);
          const art = make('span', 'unit-portrait');
          art.append(championMark(unit), make('span', 'unit-name', `${unit.name} ${unit.stars}★`));
          if (plan.emblem?.impact.gain && plan.emblem.holder.id === unit.id) {
            const badge = make('span', 'unit-badges');
            badge.append(traitIcon(plan.emblem.trait));
            art.append(badge);
          }
          tile.append(art);
        }
        line.append(tile);
      }
      hex.append(line);
    }
    field.append(make('p', 'formation-edge', 'Hàng trước'), hex);
    return field;
  }

  function stackedItems(plan) {
    const block = make('section', 'opening-plan-details');
    block.append(make('h4', '', 'Ghép đồ và giữ mảnh'));
    const list = make('ul', 'opening-item-list');
    for (const item of plan.items) {
      const row = make('li');
      const line = make('div');
      const name = item.holder ? `${item.gear.name} cho ${item.holder.name}` : item.gear.name;
      const detail = item.source === 'augment'
        ? item.holder ? 'Trang bị nhận từ lõi' : 'Đồ từ lõi, giữ chờ tướng phù hợp'
        : `Ghép ${item.pair.map((id) => openingComponents[id].name).join(' + ')}`;
      line.append(make('strong', '', name), make('small', '', detail));
      row.append(icon(item.gear), line);
      list.append(row);
    }
    if (plan.emblem?.impact.gain && !plan.craftedEmblem) {
      const line = make('li');
      const detail = make('div');
      detail.append(make('strong', '', `Ấn ${plan.emblem.name} cho ${plan.emblem.holder.name}`),
        make('small', '', `Mở mốc ${plan.emblem.impact.reached}`));
      line.append(traitIcon(plan.emblem.trait), detail);
      list.append(line);
    }
    if (list.children.length) block.append(list);
    if (plan.drops.length) block.append(make('p', 'opening-note',
      `Giữ lại ${plan.drops.map((id) => openingComponents[id].name).join(', ')}.`));
    if (!list.children.length && !plan.drops.length) block.append(make('p', 'opening-note', 'Thêm mảnh đồ rơi để xem món có thể ghép.'));
    return block;
  }

  function directions(plan, patch, liveMeta) {
    const block = make('section', 'panel opening-panel opening-directions');
    const heading = make('div', 'opening-heading');
    heading.append(make('h3', '', 'Hướng chuyển theo meta'));
    if (patch) heading.append(make('span', '', `Patch ${patch} · ${liveMeta ? 'Trực tuyến' : 'Dữ liệu đi kèm'}`));
    block.append(heading);
    if (!plan.directions.length) {
      block.append(make('p', 'opening-note', 'Thêm tướng hoặc trang bị phù hợp để tìm đội hình chuyển tiếp.'));
      return block;
    }
    const grid = make('div', 'opening-pivots');
    for (const { build, lead, shared, gear, nextItem } of plan.directions) {
      const card = make('article', 'opening-pivot');
      const unit = roster.champions.find(({ id }) => id === lead);
      const head = make('div', 'equipment-holder');
      const mark = championMark(unit);
      mark.dataset.detailChampion = lead;
      head.append(mark, make('strong', '', build.name));
      card.append(head);
      const source = metaOrigins[build.origin];
      const provenance = make('p', 'opening-note');
      const link = make('a', 'meta-origin-link', source.name);
      link.href = source.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      provenance.append(link);
      if (build.tier) provenance.append(` · Tier ${build.tier}`);
      card.append(provenance);
      if (gear.length) card.append(make('p', 'opening-note',
        `Chuyển đồ được ${[...new Set(gear.map((item) => item.gear.name))].join(', ')}.`));
      if (nextItem) card.append(make('p', 'opening-note', `Còn thiếu ${nextItem.component} để ghép ${nextItem.item}.`));
      if (shared.length) card.append(make('p', 'opening-note', `${shared.length} tướng đang có trong đội hình mẫu.`));
      const next = build.champions.filter((id) => !shared.includes(id)).slice(0, 3)
        .map((id) => roster.champions.find((unit) => unit.id === id)?.name);
      if (next.length) card.append(make('p', 'opening-note', `Tìm thêm ${next.join(', ')}.`));
      const details = make('details', 'opening-meta-team');
      const lineup = make('div', 'opening-meta-champions');
      for (const id of build.champions) {
        const champion = roster.champions.find((entry) => entry.id === id);
        const entry = make('span', 'opening-meta-champion');
        entry.dataset.detailChampion = id;
        entry.append(championMark(champion), make('span', '', champion.name));
        lineup.append(entry);
      }
      details.append(make('summary', '', `Xem đội hình · ${build.slots ?? build.champions.length} ô`), lineup);
      card.append(details);
      grid.append(card);
    }
    block.append(grid);
    return block;
  }

  function renderResults(meta, liveMeta, supported) {
    hideDetailsIn(results);
    results.removeAttribute('aria-busy');
    if (!supported) {
      results.replaceChildren(make('p', 'panel opening-loading', 'Mở trận 2-1 dùng công thức đồ và lõi Mùa 19. Bấm “Dùng dữ liệu mùa 19” để bắt đầu.'));
      return;
    }
    const { base, options } = adviseOpening(roster, state, meta);
    const rank = make('section', 'panel opening-panel');
    const rankHeading = make('div', 'opening-heading');
    const heading = make('h3', '', 'So sánh lõi ở 2-1');
    rankHeading.append(heading);
    rank.append(rankHeading);
    if (state.offered.length < 3 || !state.owned.length) {
      const note = !state.offered.length ? 'Lõi xuất hiện trong game sẽ được so sánh ở đây.' : state.offered.length < 3 ?
        `Đang so sánh ${state.offered.length}/3 lõi. Thêm các lựa chọn còn lại để xếp hạng đủ.` :
        'Điểm tạm tính. Thêm tướng đang có để so độ phù hợp với bàn hiện tại.';
      rank.append(make('p', 'opening-note', note));
    }

    const board = make('section', 'panel opening-panel');
    const pivot = make('div');
    const tabs = [];
    function show(plan) {
      scenarioId = plan.augment?.id ?? null;
      for (const control of tabs) control.setAttribute('aria-pressed', String(control.dataset.scenario === (scenarioId ?? 'base')));
      hideDetailsIn(board);
      hideDetailsIn(pivot);
      const boardHeading = make('div', 'opening-heading');
      boardHeading.append(make('h3', '', 'Bàn đánh ở 2-1'), make('span', '', `${plan.slots}/${plan.size} ô`));
      board.replaceChildren(boardHeading);
      const layout = make('div', 'opening-board-layout');
      const formation = make('div', 'opening-formation');
      const assessment = make('div', 'opening-team-details');
      layout.append(formation, assessment);
      board.append(layout);
      if (plan.units.length) {
        formation.append(paintBoard(plan));
        const traits = make('div', 'trait-list opening-traits');
        for (const trait of plan.traits.filter(({ reached }) => reached)) {
          traits.append(traitChip(trait, Number(plan.emblem?.trait === trait.id && Boolean(plan.emblem.impact.gain))));
        }
        if (traits.children.length) formation.append(traits);
        if (!plan.protection || !plan.offense) {
          const needs = [!plan.protection && 'tướng chống chịu', !plan.offense && 'tướng gây sát thương'].filter(Boolean);
          assessment.append(make('p', 'opening-note', `Cần thêm ${needs.join(' và ')}.`));
        } else if (plan.protection < plan.offense * 0.65) {
          assessment.append(make('p', 'opening-note', 'Tuyến trước đang mỏng so với sát thương hiện có.'));
        } else if (plan.offense < plan.protection * 0.57) {
          assessment.append(make('p', 'opening-note', 'Tuyến trước ổn hơn tuyến sát thương. Ưu tiên thêm chủ lực hoặc đồ sát thương.'));
        }
        assessment.append(renderCombatReview(plan.combat, 'Với đồ xếp ở 2-1'));
      } else {
        formation.append(make('p', 'opening-note', 'Thêm tướng đã mua hoặc đang trên hàng chờ để xem cách xếp bàn.'));
      }
      assessment.append(stackedItems(plan));
      pivot.replaceChildren(directions(plan, meta?.patch, liveMeta));
    }

    const cards = make('div', 'opening-augments');
    for (const [index, option] of options.entries()) {
      const { augment, reasons } = option;
      const card = make('article', 'opening-augment');
      const control = button('opening-choice');
      control.id = `opening-scenario-${augment.id}`;
      control.dataset.scenario = augment.id;
      const names = make('span', 'opening-option-title');
      names.append(make('strong', '', augment.name),
        make('small', `augment-tier ${augment.tier}`, augmentTiers[augment.tier]));
      control.append(augmentIcon(augment), names);
      if (index === 0 && options.length > 1) control.append(make('span', 'opening-recommended', 'Ưu tiên'));
      control.addEventListener('click', () => show(option));
      tabs.push(control);
      card.append(control);
      const notes = make('ul', 'opening-reasons');
      notes.append(...reasons.map((reason) => make('li', '', reason)));
      card.append(notes);
      if (augment.description) {
        const details = make('details', 'opening-effect');
        details.append(make('summary', '', 'Hiệu ứng lõi'), make('p', '', augment.description));
        card.append(details);
      }
      cards.append(card);
    }
    if (options.length) {
      const preview = button('button quiet opening-base', 'Xem bàn trước khi lấy lõi');
      preview.id = 'opening-base';
      preview.dataset.scenario = 'base';
      preview.addEventListener('click', () => show(base));
      tabs.push(preview);
      rank.append(cards, preview, make('p', 'opening-note', 'Chọn một thẻ lõi để đổi bàn và hướng chuyển bên dưới.'));
    }
    results.replaceChildren(rank, board, pivot);
    show((scenarioId !== null && (options.find(({ augment }) => augment.id === scenarioId) ?? options[0])) || base);
  }

  function render() {
    if (!active()) return;
    const { roster: current, state: saved, meta, liveMeta } = getContext();
    if (roster !== current) scenarioId = undefined;
    roster = current;
    state = restoreOpening(roster, saved);
    const supported = roster.portraitSet === 'tft-set-19';
    renderInputs(supported);
    renderResults(meta, liveMeta, supported);
  }

  return render;
}
