const assets = import.meta.glob('./generated/augment-icons/*.webp', {
  eager: true,
  import: 'default',
  query: '?url',
});

export function gameAugmentIcon(id) {
  return assets[`./generated/augment-icons/${id}.webp`];
}
