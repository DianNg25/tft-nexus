"""Snapshot the Set 19 trait descriptions and breakpoint effects in Vietnamese."""

import html
import json
import re
import subprocess
import sys
from collections import defaultdict
from pathlib import Path


LOOKUP = 'https://data.metatft.com/lookups/TFTSet19_latest_{}.json'
ROOT = Path(__file__).resolve().parents[1]
STATS = {
    'ad': 'Sức Mạnh Công Kích', 'ap': 'Sức Mạnh Phép Thuật', 'armor': 'Giáp', 'mr': 'Kháng Phép',
    'as': 'Tốc Độ Đánh', 'critic': 'Tỉ Lệ Chí Mạng', 'critchance': 'Tỉ Lệ Chí Mạng',
    'critdmg': 'Sát Thương Chí Mạng', 'damageamp': 'Khuếch Đại Sát Thương', 'dura': 'Chống Chịu',
    'health': 'Máu', 'manaregen': 'Hồi Năng Lượng', 'omnivamp': 'Hút Máu Toàn Phần', 'star': '★',
}


def stats(icons):
    return ' và '.join(STATS.get(icon.strip().lower().removeprefix('icon.'), '') for icon in icons.split(',') if icon.strip())


def curve_value(rows, column):
    if column <= rows[0][0]:
        return rows[0][1]
    for (left, previous), (right, following) in zip(rows, rows[1:]):
        if column <= right:
            return previous + (following - previous) * (column - left) / (right - left)
    return rows[-1][1]


def expand(text, curves, attributes=None):
    def value(tag):
        props = {key.lower(): value.strip() for key, value in re.findall(r'(\w+)="([^"]+)"', tag.group())}
        rows = curves.get(props.get('row'))
        if not rows:
            return '‹theo trận›'
        column = int(props.get('column', '1'))
        number = curve_value(rows, column)
        form = props.get('format', '').lower()
        if form in ('percentminusone', 'minus1'):
            number -= 1
        percent = form in ('p', 'percent', 'percentminusone', 'minus1')
        precision = int(props.get('precision', '2'))
        scaled = round(number * (100 if percent else 1), precision)
        result = f'{int(scaled):,}'.replace(',', '.') if scaled == int(scaled) else str(scaled).replace('.', ',')
        stat = stats(props.get('icon', ''))
        return result + ('%' if percent else '') + (f' {stat}' if stat else '')

    text = text.replace('\\r\\n', '\n').replace('\r\n', '\n')
    text = re.sub(r'(?<=[^\W\d_])(?=<TFTCurveTable)', ' ', text, flags=re.I)
    text = re.sub(r'<TFTCurveTable[^>]*>', value, text, flags=re.I)

    def attribute(tag):
        name = re.search(r'attributeID="([^"]+)"', tag.group(), re.I)
        return (attributes or {}).get(name[1], '‹theo trận›') if name else '‹theo trận›'

    text = re.sub(r'<TFTAttribute[^>]*>', attribute, text, flags=re.I)
    text = re.sub(r'(<img\s+id="[^"]+"[^>]*>)(?=<img)', r'\1 và ', text, flags=re.I)
    text = re.sub(r'<img\s+id="([^"]+)"[^>]*>', lambda tag: stats(tag[1]), text, flags=re.I)
    text = re.sub(r'<(?:br|li)\s*/?>', '\n', text, flags=re.I)
    text = html.unescape(re.sub(r'<[^>]+>|\{[^{}]+\}', '', text))
    text = re.sub(r'\([^()\n]*‹theo trận›[^()\n]*\)', '', text)
    text = re.sub(r'^[^:\n]{1,80}:.*‹theo trận›.*$', '', text, flags=re.M)
    text = re.sub(r'^ *(?:\(\d+\s*★?\)|\d+\))[ \t]*', '', text.strip(), flags=re.M)
    text = re.sub(r';\s*(\w)', lambda match: '. ' + match[1].upper(), text)
    text = text.replace('Sức Mạnh Công KíchSức Mạnh Phép Thuật', 'Sức Mạnh Công Kích và Sức Mạnh Phép Thuật')
    text = '\n'.join(re.sub(r'[\t ]+', ' ', line).strip() for line in text.split('\n')).strip()
    return re.sub(r'\n{3,}', '\n\n', text)


def breakpoint_effects(record, trait, curves):
    groups = defaultdict(list)
    for effect in record.get('effects', []):
        step, raw = effect.get('minUnits'), effect.get('desc')
        if step not in trait['thresholds'] or not raw:
            continue
        text = expand(raw, curves)
        if trait['id'] == 'true-damage' and step == 5:
            side = 'Mặt B' if 'SideA_HealEachRound' in raw else 'Mặt A'
            kind = ' · Kim Cương' if effect['style'] == 5 else ''
            text = f'{side}{kind}\n{text}'
        elif groups[step] and effect['style'] == 5:
            before, tag, after = text.partition('\nKim Cương:')
            if tag and before == groups[step][0]:
                text = tag.strip() + after
            elif not tag:
                text = f'Kim Cương\n{text}'
        groups[step].append(text)
    return {step: '\n\n'.join(parts) for step, parts in groups.items()}


def profiles_for(roster, english, vietnamese, units):
    english_ids = {entry['name']: entry['apiName'] for entry in english}
    localized = {entry['apiName']: entry for entry in vietnamese}
    profiles = {}
    for trait in roster:
        record = localized[english_ids[trait.get('englishName', trait['name'])]]
        curves = record.get('curveValues') or {}
        attributes = {}
        if trait['id'] == 'beat-master':
            rell = next((unit for unit in units if unit['apiName'] == 'DA_Rell19'), {})
            for index in (1, 2):
                row = (rell.get('curveTable') or {}).get(f'Trait_LineDamagePercentArmorMR_Level{index}')
                if row:
                    attributes[f'TFTCalculationAttributes.GenericCalc{index}'] = f'{row[0][1] * 100:g}%'
        description = expand(record.get('desc') or '', curves, attributes)
        levels = breakpoint_effects(record, trait, curves)
        if not description and not levels:
            raise ValueError(f"Missing tooltip for {trait['id']}")
        profiles[trait['id']] = {'description': description, 'levels': levels}
    return profiles


def main():
    if len(sys.argv) > 1:
        english, vietnamese = json.loads(Path(sys.argv[1]).read_text())
        units = json.loads(Path(sys.argv[2]).read_text())[1] if len(sys.argv) > 2 else []
    else:
        en, vi = [json.loads(subprocess.check_output(['curl', '-fsSL', '--max-time', '35', LOOKUP.format(locale)]))
                  for locale in ('en_us', 'vi_vn')]
        english, vietnamese, units = en['traits'], vi['traits'], vi['units']
    roster = json.loads((ROOT / 'desktop/release-data/TFT-Nexus-Set19-19.1.json').read_text())['traits']
    output = {'source': LOOKUP.format('vi_vn'), 'traits': profiles_for(roster, english, vietnamese, units)}
    (ROOT / 'src/set19-trait-details.json').write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
