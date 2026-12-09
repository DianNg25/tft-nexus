export function createEmblemPicker({ dialog, make, traitName, traitIcon, searchLabel, normalized }) {
  const search = dialog.querySelector('input');
  const grid = dialog.querySelector('.emblem-picker-grid');
  const clear = dialog.querySelector('#clear-emblem-choice');
  const title = dialog.querySelector('h2');
  let config;

  function render() {
    const query = normalized(search.value);
    const matches = config.options.filter((id) => normalized(searchLabel(id)).includes(query));
    grid.replaceChildren(...matches.map((id) => {
      const button = make('button', 'emblem-picker-option');
      button.type = 'button';
      button.dataset.emblemChoice = id;
      button.dataset.detailTrait = id;
      button.setAttribute('aria-pressed', String(id === config.selected));
      button.append(traitIcon(id), make('span', '', traitName(id)));
      return button;
    }));
    if (!matches.length) grid.append(make('p', 'emblem-picker-empty', 'Không tìm thấy Ấn phù hợp.'));
  }

  function select(id) {
    dialog.close();
    config.onSelect(id);
  }

  grid.addEventListener('click', (event) => {
    const button = event.target.closest('[data-emblem-choice]');
    if (button) select(button.dataset.emblemChoice);
  });
  clear.addEventListener('click', () => select(''));
  search.addEventListener('input', render);

  return function open(options) {
    config = { ...options, options: [...options.options].sort((a, b) => traitName(a).localeCompare(traitName(b), 'vi')) };
    title.textContent = config.title;
    clear.hidden = !config.selected;
    search.value = '';
    render();
    dialog.showModal();
    grid.scrollTop = 0;
    search.focus();
  };
}
