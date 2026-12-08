import abilityData from './set19-abilities.json' with { type: 'json' };
import { roles } from './roster.js';

export function championAbility(roster, id) {
  if (roster.portraitSet === 'tft-set-19' && Object.hasOwn(abilityData.champions, id)) return abilityData.champions[id];
}

export function abilityText(profile, stars) {
  return profile.description.replace(/\{(\d+)\}/g, (_, index) => {
    const values = profile.numbers[Number(index)];
    return values?.[stars - 1] ?? values?.at(-1) ?? '‹giá trị trong trận›';
  });
}

export function createChampionGuide({ dialog, getRoster, artwork, traitIcon, normalized, make }) {
  const input = dialog.querySelector('input[type="search"]');
  const list = dialog.querySelector('#champion-guide-list');
  const info = dialog.querySelector('#champion-guide-info');
  let selected;
  let stars = 2;
  let activeAugment;

  function nameOf(champion, traits) {
    const variant = ['akali', 'akali-td'].includes(champion.id) ? traits.get(champion.traits[0]) : '';
    return variant ? `${champion.name} · ${variant}` : champion.name;
  }

  function renderList() {
    const roster = getRoster();
    const traits = new Map(roster.traits.map(({ id, name }) => [id, name]));
    const aliases = new Map(roster.traits.map(({ id, englishName }) => [id, englishName ?? '']));
    const query = normalized(input.value);
    const units = roster.champions.filter((unit) => normalized([nameOf(unit, traits),
      ...unit.traits.flatMap((id) => [traits.get(id), aliases.get(id)])].join(' ')).includes(query));
    list.replaceChildren(...units.map((unit) => {
      const button = make('button', 'champion-guide-option');
      button.type = 'button';
      button.dataset.guideChampion = unit.id;
      button.setAttribute('aria-pressed', unit.id === selected);
      button.append(artwork(unit), make('span', '', nameOf(unit, traits)));
      return button;
    }));
    if (!units.length) list.append(make('p', 'empty-roster', 'Không tìm thấy tướng phù hợp.'));
  }

  function paintText(container, profile) {
    container.replaceChildren(...abilityText(profile, stars).split(/\n{2,}/).map((text) => {
      const paragraph = make('p');
      const label = text.match(/^(Nội tại[^:\n]*|Kích hoạt|Nhiệm vụ):\s*/i);
      if (label) paragraph.append(make('strong', '', label[1]), text.slice(label[0].length));
      else paragraph.textContent = text;
      return paragraph;
    }));
  }

  function select(champion) {
    selected = champion.id;
    const roster = getRoster();
    const traits = new Map(roster.traits.map(({ id, name }) => [id, name]));
    for (const option of list.querySelectorAll('button')) {
      option.setAttribute('aria-pressed', option.dataset.guideChampion === selected);
    }
    const profile = championAbility(roster, selected);
    const title = make('div', 'champion-profile-heading');
    const identity = make('div');
    identity.append(make('h3', '', nameOf(champion, traits)), make('p', '', `${champion.cost} vàng · ${roles[champion.role]}`));
    title.append(artwork(champion), identity);
    const tags = make('ul', 'champion-profile-traits');
    for (const id of champion.traits) {
      const tag = make('li');
      tag.append(traitIcon(id), make('span', '', traits.get(id)));
      tags.append(tag);
    }
    info.replaceChildren(title, tags);
    if (!profile) {
      info.append(make('p', 'tray-empty', 'Bộ dữ liệu hiện tại chưa có mô tả kỹ năng cho tướng này.'));
      return;
    }
    const ability = make('section', 'champion-profile-ability');
    const header = make('div', 'champion-ability-heading');
    const changedAbility = activeAugment?.focusChampion === selected;
    header.append(make('h4', '', profile.name));
    const text = make('div', 'champion-ability-text');
    if (profile.numbers.length) {
      const label = make('label', 'champion-ability-stars');
      label.append(make('span', '', 'Cấp sao'));
      const choices = make('select');
      for (let star = 1; star <= 4; star++) choices.add(new Option(`${star} ★`, String(star)));
      choices.value = stars;
      choices.addEventListener('change', () => {
        stars = Number(choices.value);
        paintText(text, profile);
      });
      label.append(choices);
      header.append(label);
    }
    paintText(text, profile);
    if (changedAbility) ability.append(make('p', 'champion-ability-base', 'Kỹ năng gốc'));
    ability.append(header, text);
    info.append(ability);
    if (changedAbility) {
      const effect = make('div', 'champion-ability-unlock');
      effect.append(make('strong', '', activeAugment.name), make('p', '', activeAugment.description));
      info.append(effect);
    }
    if (profile.unlock) {
      const unlock = make('div', 'champion-ability-unlock');
      unlock.append(make('strong', '', 'Mở khóa'), make('p', '', profile.unlock));
      info.append(unlock);
    }
    info.scrollTop = 0;
  }

  input.addEventListener('input', () => {
    renderList();
    list.scrollTop = 0;
  });
  list.addEventListener('click', (event) => {
    const option = event.target.closest('[data-guide-champion]');
    if (!option) return;
    const champion = getRoster().champions.find(({ id }) => id === option.dataset.guideChampion);
    if (champion) select(champion);
  });

  return function open(id, augment, initialStars = 2) {
    const champions = getRoster().champions;
    const champion = champions.find((unit) => unit.id === (id ?? selected)) ?? champions[0];
    activeAugment = augment;
    stars = initialStars;
    input.value = '';
    renderList();
    select(champion);
    dialog.showModal();
    list.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest' });
    (id ? dialog.querySelector('button[type="submit"]') : input).focus({ preventScroll: true });
  };
}
