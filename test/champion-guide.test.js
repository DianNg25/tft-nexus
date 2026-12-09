import assert from 'node:assert/strict';
import test from 'node:test';
import { abilityText, championAbility, combatValues } from '../src/champion-guide.js';
import { set19Roster } from '../src/set19-roster.js';

test('every playable Set 19 unit has a readable Vietnamese ability profile', () => {
  for (const { id } of set19Roster.champions) {
    const profile = championAbility(set19Roster, id);
    assert.ok(profile?.name && profile?.description, id);
    for (let star = 1; star <= 4; star++) assert.doesNotMatch(abilityText(profile, star), /<TFT|\{\d+\}|‹giá trị/);
  }
  assert.equal(championAbility({}, 'annie'), undefined);
});

test('show passive effects, star-scaled active values and the correct champion variants', () => {
  const kennen = championAbility(set19Roster, 'kennen');
  assert.match(abilityText(kennen, 1), /Nội Tại: Giảm tất cả sát thương nhận vào đi 13/);
  assert.match(abilityText(kennen, 3), /Giảm tất cả sát thương nhận vào đi 21/);
  const tibbers = championAbility(set19Roster, 'tibbers');
  assert.match(abilityText(tibbers, 2), /Nội Tại: Khi còn 30% Máu[\s\S]*Kích Hoạt: Nhận 650 Lá Chắn/);
  assert.match(tibbers.unlock, /Annie 2 sao mang 1 trang bị/);
  assert.notEqual(championAbility(set19Roster, 'akali-td').name, championAbility(set19Roster, 'akali').name);
});

test('preserve client colors on individual damage and health values', () => {
  const kayn = championAbility(set19Roster, 'kayn');
  const elise = championAbility(set19Roster, 'elise');
  const colors = (profile) => new Set(combatValues(profile.description).map(({ color }) => color).filter(Boolean));
  assert.deepEqual(colors(kayn), new Set(['physical', 'health', 'magic']));
  assert.deepEqual(colors(elise), new Set(['health', 'magic']));
  assert.deepEqual(combatValues('Hút Máu Toàn Phần và gây sát thương chuẩn.'), [{ text: 'Hút Máu Toàn Phần và gây sát thương chuẩn.' }]);
  assert.deepEqual(combatValues('Nhận 30% Máu tối đa.').find(({ color }) => color), { text: '30% Máu tối đa', color: 'health' });
  assert.doesNotMatch(abilityText(elise, 2), /<\/?(?:magic|physical|health)>/);
});
