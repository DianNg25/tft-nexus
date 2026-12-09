"""Generate the Vietnamese Set 19 champion guide from the public client lookups."""

import html
import json
import re
import subprocess
import sys
from pathlib import Path


LOOKUP = 'https://data.metatft.com/lookups/TFTSet19_latest_{}.json'
ROOT = Path(__file__).resolve().parents[1]
VARIANTS = {'akali-td': 'DA_Akali_TrueDamage19', 'seraphine': 'DA_Seraphine19_Indie'}
COMBAT_STYLES = {'colormagic': 'magic', 'colorphysical': 'physical', 'colorhealth': 'health'}


def unit_key(name):
    return re.sub(r'[^a-z0-9]', '', name.lower())


def attributes(tag):
    return {key.lower(): value.strip() for key, value in re.findall(r'(\w+)="([^"]+)"', tag)}


def description_for(unit):
    ability = unit['ability']
    curves = {**(unit.get('curveTable') or {}), **(unit.get('curveValues') or {})}
    values = {**(unit.get('attributeValues') or {}), **(ability.get('attributeValues') or {})}
    numbers = []

    def curve_values(row):
        rows = curves.get(row)
        return [next((value for level, value in reversed(rows) if level <= star), rows[0][1])
                for star in range(1, 5)] if rows else []

    def mark(display):
        if len(set(display)) == 1:
            return display[0]
        numbers.append(display)
        return '{' + str(len(numbers) - 1) + '}'

    def expand(props):
        attribute = props.get('attributeid')
        if attribute:
            amounts = values.get(attribute)
        else:
            amounts = curve_values(props.get('row'))
        if not amounts or not all(isinstance(value, (float, int)) for value in amounts):
            base_rows = {
                ('DA_Jinx19', 'AttackSpeedCalc1'): 'BaseMissiles',
                ('DA_Nunu19', 'MagicDamageCalc1'): 'Damage',
                ('DA_Shyvana19', 'ShieldCalc1'): 'ShieldAP',
                ('DA_Sona19', 'ManaCalc1'): 'ManaPerPassiveTick',
                ('DA_Viego19', 'GenericCalc1'): 'NumBaseSwords',
            }
            row = base_rows.get((unit['apiName'], (attribute or '').split('.')[-1]))
            if row and (base := curve_values(row)):
                if row == 'ShieldAP':
                    return mark([f'{value:g} + {health * 100:g}% Máu tối đa' for value, health in zip(base, curve_values('ShieldHPPercent'))])
                return mark([f'{value:g}' for value in base]) + ' cơ bản'
            return '‹giá trị trong trận›'
        form = props.get('format', '').lower()
        precision = int(props.get('precision', '2'))
        percent = form in ('percent', 'p', 'percentminusone', 'invertedpercent')
        if form == 'percentminusone':
            amounts = [value - 1 for value in amounts]
        elif form == 'invertedpercent':
            amounts = [1 - value for value in amounts]
        display = [f'{round(value * (100 if percent else 1), precision):g}'.replace('.', ',') + ('%' if percent else '')
                   for value in amounts]
        return mark(display)

    # Remove the in-game counters and mutually exclusive hidden copies of a value.
    tokens = re.split(r'(<[^>]+>)', ability['desc'].replace('\\r\\n', '\n').replace('\r\n', '\n'))
    output = []
    hidden = []
    for token in tokens:
        if token.startswith('</'):
            if hidden:
                hidden.pop()
        elif re.match(r'<TFT(?:Attribute|CurveTable)\b', token, re.I):
            if not any(hidden):
                props = attributes(token)
                value = expand(props)
                color = COMBAT_STYLES.get(props.get('style', '').lower())
                output.append(f'<{color}>{value}</{color}>' if color else value)
        elif token.startswith('<'):
            if not token.endswith('/>'):
                props = attributes(token)
                hidden.append(props.get('activestyle', '').lower() == 'hide' or
                              props.get('tag') == 'Set19.Unit.Illaoi.BlingedOut')
        elif not any(hidden):
            output.append(token)

    text = html.unescape(''.join(output))
    text = re.sub(r'\([^()\n]*‹giá trị trong trận›[^()\n]*\)', '', text)
    text = re.sub(r'^.*(?:Thưởng Hiện Tại|Tổng Tăng):.*‹giá trị trong trận›.*$', '', text, flags=re.M | re.I)
    text = re.sub(r'[\t ]+', ' ', text)
    text = re.sub(r'\n(?:[ ]*\n){2,}', '\n\n', text).strip()
    text = re.sub(r'(\{\d+\}|\d+(?:,\d+)?) cơ bản(</(?:magic|physical|health)>)? (tên lửa|thanh kiếm|sát thương phép|Năng Lượng)',
                  r'\1\2 \3 cơ bản', text)
    return {'name': ability['name'], 'description': text, 'numbers': numbers,
            **({'unlock': unit['unlock']['manual_conditions']} if unit.get('unlock', {}).get('manual_conditions') else {})}


def match_units(english, roster):
    english = [unit for unit in english if unit.get('cost') and unit['apiName'].startswith('DA_') and unit.get('shopUnit', True)]
    matches_by_id = {}
    for champion in roster:
        variant = VARIANTS.get(champion['id'])
        matches = [unit for unit in english if unit['apiName'] == variant or
                   (not variant and unit['apiName'] not in VARIANTS.values() and
                    unit_key(unit['name']) == unit_key(champion['name']))]
        if len(matches) > 1:
            matches = [unit for unit in matches if unit['cost'] == champion['cost']]
        if len(matches) != 1:
            raise ValueError(f"No unique Set 19 ability for {champion['id']}")
        matches_by_id[champion['id']] = matches[0]
    return matches_by_id


def main():
    if len(sys.argv) == 2:
        english, vietnamese = json.loads(Path(sys.argv[1]).read_text())
    else:
        english, vietnamese = [json.loads(subprocess.check_output(['curl', '-fsSL', '--max-time', '35', LOOKUP.format(locale)]))['units']
                               for locale in ('en_us', 'vi_vn')]
    localized = {unit['apiName']: unit for unit in vietnamese}
    roster = json.loads((ROOT / 'desktop/release-data/TFT-Nexus-Set19-19.1.json').read_text())['champions']
    output = {'source': LOOKUP.format('vi_vn'), 'champions': {
        id: description_for(localized[unit['apiName']]) for id, unit in match_units(english, roster).items()
    }}
    (ROOT / 'src/set19-abilities.json').write_text(json.dumps(output, ensure_ascii=False, indent=2) + '\n')


if __name__ == '__main__':
    main()
