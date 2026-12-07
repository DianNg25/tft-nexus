import { set19Roster } from './set19-roster.js';

const images = import.meta.glob(['./portraits/set19/*.webp', './portraits/set19/*.png'], {
  eager: true,
  import: 'default',
  query: '?url',
});

const portraits = new Map(set19Roster.champions.map(({ id, name }) => [
  id, { name, url: images[`./portraits/set19/${id}.webp`] ?? images[`./portraits/set19/${id}.png`] },
]));

export function portraitFor(roster, { id, name }) {
  if (roster.portraitSet !== 'tft-set-19') return undefined;
  const portrait = portraits.get(id);
  return portrait?.name === name ? portrait.url : undefined;
}
