import { parseRoster } from './roster.js';

const traits = [
  { id: 'collad', name: 'Collad', thresholds: [2, 3, 5] },
  { id: 'thien-van', name: 'Thiên Vân', thresholds: [2, 4, 6] },
  { id: 'nhat-hoa', name: 'Nhật Hỏa', thresholds: [2, 4, 6] },
  { id: 'nguyet-anh', name: 'Nguyệt Ảnh', thresholds: [2, 4, 6] },
  { id: 'thuy-trieu', name: 'Thủy Triều', thresholds: [2, 4, 6] },
  { id: 'ho-ve', name: 'Hộ Vệ', thresholds: [2, 4] },
  { id: 'xa-thu', name: 'Xạ Thủ', thresholds: [2, 4] },
  { id: 'phap-su', name: 'Pháp Sư', thresholds: [2, 4] },
  { id: 'dau-si', name: 'Đấu Sĩ', thresholds: [2, 4] },
  { id: 'su-gia', name: 'Sứ Giả', thresholds: [2, 4] },
];

const champions = [
  ['aira', 'Aira', 1, 'carry', 'thien-van', 'xa-thu'],
  ['borin', 'Borin', 1, 'tank', 'nhat-hoa', 'ho-ve'],
  ['ciel', 'Ciel', 1, 'support', 'nguyet-anh', 'su-gia'],
  ['darya', 'Darya', 1, 'carry', 'thuy-trieu', 'phap-su'],
  ['eran', 'Eran', 1, 'tank', 'thuy-trieu', 'dau-si'],
  ['fenn', 'Fenn', 1, 'tank', 'thien-van', 'dau-si'],
  ['gala', 'Gala', 2, 'support', 'thien-van', 'su-gia'],
  ['hestra', 'Hestra', 2, 'tank', 'nguyet-anh', 'ho-ve'],
  ['iona', 'Iona', 2, 'carry', 'nhat-hoa', 'xa-thu'],
  ['jarek', 'Jarek', 2, 'tank', 'thuy-trieu', 'ho-ve'],
  ['kaia', 'Kaia', 2, 'carry', 'nguyet-anh', 'phap-su'],
  ['lume', 'Lume', 2, 'support', 'nhat-hoa', 'su-gia'],
  ['maris', 'Maris', 3, 'carry', 'thuy-trieu', 'xa-thu'],
  ['nyra', 'Nyra', 3, 'carry', 'thien-van', 'phap-su'],
  ['orin', 'Orin', 3, 'tank', 'nhat-hoa', 'dau-si'],
  ['petra', 'Petra', 3, 'tank', 'nguyet-anh', 'dau-si'],
  ['quill', 'Quill', 3, 'support', 'thuy-trieu', 'su-gia'],
  ['ruan', 'Ruan', 3, 'carry', 'nguyet-anh', 'xa-thu'],
  ['sena', 'Sena', 4, 'tank', 'thien-van', 'ho-ve'],
  ['tovin', 'Tovin', 4, 'carry', 'nhat-hoa', 'phap-su'],
  ['ulma', 'Ulma', 4, 'tank', 'thuy-trieu', 'dau-si'],
  ['vesa', 'Vesa', 4, 'support', 'nguyet-anh', 'su-gia'],
  ['wren', 'Wren', 4, 'carry', 'thien-van', 'xa-thu'],
  ['xarin', 'Xarin', 4, 'tank', 'nguyet-anh', 'ho-ve'],
  ['yuna', 'Yuna', 5, 'support', 'thuy-trieu', 'su-gia', 'phap-su'],
  ['zarek', 'Zarek', 5, 'tank', 'nhat-hoa', 'ho-ve', 'dau-si'],
  ['astra', 'Astra', 5, 'carry', 'thien-van', 'phap-su', 'xa-thu'],
  ['meren', 'Meren', 5, 'carry', 'nguyet-anh', 'xa-thu', 'su-gia'],
].map(([id, name, cost, role, ...traits]) => ({ id, name, cost, role, traits }));

export const demoRoster = parseRoster({ name: 'Dữ liệu minh họa', maxLevel: 10, traits, champions });

export const demoCollad = ['aira', 'hestra', 'maris', 'sena', 'tovin'];
