"""Publish a verified Set 19 data snapshot and Riot patch notice."""

import copy
import hashlib
import html
import json
import re
import runpy
import subprocess
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RIOT = 'https://teamfighttactics.leagueoflegends.com'
NEWS = RIOT + '/en-us/news/game-updates/'
META = 'https://raw.githubusercontent.com/clutch-ai1/claudeTFTmeloo/HEAD/docs/data.json'
LOOKUP = 'https://data.metatft.com/lookups/TFTSet19_latest_{}.json'


def download(url):
    return subprocess.check_output(['curl', '-fsSL', '--compressed', '--retry', '2', '--max-time', '35', url]).decode()


def read(file):
    return json.loads(file.read_text(encoding='utf-8'))


def digest(data):
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def patch_key(patch):
    match = re.fullmatch(r'(\d{1,2})\.(\d{1,2})([a-z]?)', patch)
    if not match:
        raise ValueError(f'Invalid patch: {patch}')
    return int(match[1]), int(match[2]), match[3]


def latest_patch(news, bundled):
    links = re.findall(r'href=["\'](/en-us/news/game-updates/teamfight-tactics-patch-(\d+)-(\d+)([a-z]?)/*)["\']', news, re.I)
    if not links:
        raise ValueError('Riot patch list is temporarily unavailable')
    link, season, number, letter = max(links, key=lambda row: (int(row[1]), int(row[2]), row[3]))
    tag, url = f'{season}.{number}{letter.lower()}', RIOT + link.rstrip('/') + '/'
    article = download(url)
    page = re.sub(r'<(?:script|style)\b[^>]*>.*?</(?:script|style)>', '', article, flags=re.I | re.S)
    headings = [html.unescape(re.sub(r'<[^>]*>', ' ', label)).strip()
                for label in re.findall(r'<(?:h[1-5]|strong|b)\b[^>]*>(.*?)</(?:h[1-5]|strong|b)>', page, re.I | re.S)]
    heading_tags = [tag]
    for heading in headings:
        match = re.fullmatch(r'(?:patch\s+|tft\s+|hotfix\s+)*' + re.escape(f'{season}.{number}') +
                             r'([a-z])(?:\s+(?:patch|update|hotfix|notes))*', heading, re.I)
        if match:
            heading_tags.append(f'{season}.{number}{match[1].lower()}')
    # Riot put this confirmed balance pass under a date heading in the 19.1 notes.
    if tag == '19.1' and re.search(r'\bDECEMBER\s+8TH\b', re.sub(r'<[^>]*>', ' ', page), re.I):
        heading_tags.append('19.1c')
    patch = max(heading_tags, key=patch_key)
    published = re.search(r'<time\b[^>]*\bdatetime=["\'](\d{4}-\d\d-\d\d)|<time\b[^>]*>\s*(\d{4}-\d\d-\d\d)', page, re.I)
    return max(patch, bundled['patch'], key=patch_key), url, (published[1] or published[2]) if published else None


def source_hash(lookup):
    fields = {
        'units': ('apiName', 'cost', 'traitApiNames', 'ability', 'curveTable', 'attributeValues', 'unlock'),
        'traits': ('apiName', 'desc', 'effects', 'curveValues'),
        'augments': ('apiName', 'rarity', 'desc', 'rounds', 'curveValues'),
    }
    return digest({name: [{key: row.get(key) for key in keys} for row in lookup[name]]
                   for name, keys in fields.items()})


def bundled_dataset(baseline, art):
    roster = read(ROOT / 'desktop/release-data/TFT-Nexus-Set19-19.1.json')
    abilities = read(ROOT / 'src/set19-abilities.json')['champions']
    traits = read(ROOT / 'src/set19-trait-details.json')['traits']
    for id, detail in traits.items():
        detail['styles'] = art[id]['styles']
    return {**{key: baseline[key] for key in ('patch', 'updated', 'revision', 'sourceRevision')},
            'schema': 1, 'set': 19, 'roster': roster, 'abilities': abilities, 'traits': traits}


def combat_stats(unit, profile):
    raw = unit.get('stats') or {}
    fields = {'health': 'hp', 'armor': 'armor', 'magicResist': 'magicResist', 'attackDamage': 'damage',
              'attackSpeed': 'attackSpeed', 'mana': 'mana', 'startMana': 'initialMana'}
    defaults = {'hp': 580 + unit['cost'] * 110, 'armor': 40, 'magicResist': 40, 'damage': 30,
                'attackSpeed': 0.65, 'mana': 80, 'initialMana': 0}
    desc = re.split(r'\bNâng Cấp Heartsteel:', profile['description'], flags=re.I)[0]
    for index, row in enumerate(profile['numbers']):
        desc = desc.replace('{' + str(index) + '}', row[0])
    packets = [float(value.replace(',', '.')) for value in
               re.findall(r'<(?:magic|physical)>(\d+(?:,\d+)?)</(?:magic|physical)>', desc)]
    hit_row = {'DA_Viego19': 'NumBaseSwords', 'DA_Kaisa19': 'NumMissiles'}.get(unit['apiName'])
    hits = (unit.get('curveTable') or {}).get(hit_row, [[1, 1]])[0][1]
    return {**{name: raw.get(key, defaults[key]) for name, key in fields.items()}, 'spell': min(2000, max(packets, default=0) * hits)}


def refreshed(patch, previous, english, localized, revision, art):
    base = copy.deepcopy(previous['roster'])
    ability = runpy.run_path(str(ROOT / 'scripts/collect-abilities.py'))
    trait = runpy.run_path(str(ROOT / 'scripts/collect-trait-details.py'))
    styles_for = runpy.run_path(str(ROOT / 'scripts/collect-trait-icons.py'))['trait_styles']
    en_units = ability['match_units'](english['units'], base['champions'])
    vi_units = {unit['apiName']: unit for unit in localized['units']}
    en_traits = {entry['apiName']: entry for entry in english['traits']}
    vi_traits = {entry['apiName']: entry for entry in localized['traits']}
    trait_ids = {entry['apiName']: id for id, entry in art.items()}
    for unit in base['champions']:
        row = en_units[unit['id']]
        unit['cost'] = row['cost']
        ids = [trait_ids[name] for name in row.get('traitApiNames', []) if name in trait_ids]
        if ids:
            unit['traits'] = ids

    styles = {}
    for entry in base['traits']:
        row = en_traits[art[entry['id']]['apiName']]
        thresholds = sorted({level['minUnits'] for level in row.get('effects', [])
                             if level['minUnits'] > 0 and level['maxUnits'] >= level['minUnits']})
        if thresholds:
            entry['thresholds'] = thresholds
        styles[entry['id']] = styles_for(entry['thresholds'], row)
        entry['name'] = vi_traits[row['apiName']]['name']

    vi_augment = {row['apiName']: row for row in localized['augments']}
    for augment in base['augments']:
        source = [row for row in english['augments']
                  if row.get('name') == augment.get('englishName', augment['name']) and row.get('rarity', '').lower() == augment['tier']]
        current = [row for row in source if row.get('rounds') == augment.get('rounds')]
        if len(source) != 1 and len(current) != 1:
            continue
        row = vi_augment[(current or source)[0]['apiName']]
        description = trait['expand'](row['desc'], row.get('curveValues') or {}) if row.get('desc') else ''
        if description and '‹theo trận›' not in description and len(description) <= 1800:
            augment['description'] = description
        if row.get('rounds') and all(round in ('2-1', '3-2', '4-2') for round in row['rounds']):
            augment['rounds'] = row['rounds']

    base['name'] = f'ĐTCL Mùa 19 · Nhạc Hội Muôn Màu · {patch}'
    base['patch'] = patch
    abilities = {id: ability['description_for'](vi_units[row['apiName']]) for id, row in en_units.items()}
    for unit in base['champions']:
        id = unit['id']
        unit['combat'] = combat_stats(en_units[id], abilities[id])
    details = trait['profiles_for'](base['traits'], english['traits'], localized['traits'], localized['units'])
    for id in details:
        details[id]['styles'] = styles[id]
    content = {'roster': base, 'abilities': abilities, 'traits': details}
    return {'schema': 1, 'set': 19, 'patch': patch, 'updated': datetime.now(timezone.utc).isoformat(timespec='seconds'),
            'revision': digest(content), 'sourceRevision': revision, **content}


def main(output, previous):
    baseline = read(ROOT / 'src/set19-patch.json')
    art = read(ROOT / 'src/game-trait-icons.json')['traits']
    dataset = bundled_dataset(baseline, art)
    if (previous / 'data.json').is_file():
        archived = read(previous / 'data.json')
        if archived['set'] == 19 and patch_key(archived['patch']) >= patch_key(dataset['patch']):
            dataset = archived
    try:
        game, notes, published = latest_patch(download(NEWS), baseline)
    except (ValueError, subprocess.CalledProcessError) as error:
        print(f'Riot check unavailable: {error}')
        if (previous / 'manifest.json').is_file():
            raise SystemExit('Keeping the already published feed.')
        game, notes, published = baseline['patch'], baseline['notes'], None
    if patch_key(game) < patch_key(dataset['patch']):
        raise SystemExit('Riot returned an older patch. Keeping the published feed.')
    if game.startswith('19.') and patch_key(game) > patch_key(dataset['patch']):
        try:
            meta = json.loads(download(META))
            meta_time = datetime.fromisoformat(meta['updated'])
            current = datetime.now(timezone.utc)
            if (meta['euw']['season'] == 'set19' and meta['euw']['patch'] == game and
                    meta_time >= current - timedelta(days=2) and published and meta_time.date().isoformat() >= published):
                en, vi = (json.loads(download(LOOKUP.format(locale))) for locale in ('en_us', 'vi_vn'))
                revision = source_hash(vi)
                if revision != dataset['sourceRevision']:
                    dataset = refreshed(game, dataset, en, vi, revision, art)
        except (KeyError, TypeError, ValueError, subprocess.CalledProcessError) as error:
            print(f'Keeping {dataset["patch"]} until matching data is available: {error}')
    manifest = {'schema': 1, 'gamePatch': game, 'notes': notes,
                'dataset': {key: dataset[key] for key in ('patch', 'updated', 'revision')}}
    output.mkdir(parents=True, exist_ok=True)
    for filename, value in [('manifest.json', manifest), ('data.json', dataset)]:
        (output / filename).write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')
    print(f'Riot {game} · verified game data {dataset["patch"]}')


if __name__ == '__main__':
    main(*map(Path, sys.argv[1:]))
