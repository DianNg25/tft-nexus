"""Snapshot authentic TFT Set 19 square portraits for the offline app."""

import io
import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image, ImageOps, UnidentifiedImageError


LOOKUP = "https://data.metatft.com/lookups/TFTSet19_latest_en_us.json"
CDRAGON = "https://raw.communitydragon.org/latest"
CLIENT = f"{CDRAGON}/plugins/rcp-be-lol-game-data/global/default"
CDN = "https://cdn.metatft.com/file/metatft/units"
ART_FIELDS = ("squareSplashIconPath", "squareIconPath", "squareIcon", "squareSplashIcon", "iconPath", "icon", "iconSmall")
VARIANTS = {"akali-td": "DA_Akali_TrueDamage19", "seraphine": "DA_Seraphine19_Indie"}


def download(url, optional=False):
    result = subprocess.run(["curl", "-fsSL", "--max-time", "18", url], capture_output=True)
    if result.returncode and not optional:
        raise ValueError(f"{url}: {result.stderr.decode().strip()}")
    return result.stdout if not result.returncode else None


def key(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def portrait_urls(*records):
    assets = []
    for record in records:
        aliases = [record.get("apiName"), record.get("characterName"), record.get("character_id")]
        for field in ART_FIELDS:
            path = record.get(field)
            if not isinstance(path, str):
                continue
            path = path.strip("/").lower()
            if not re.fullmatch(r"[a-z0-9_./-]+", path) or ".." in path:
                continue
            if path.startswith("lol-game-data/assets/"):
                assets.append(f"{CLIENT}/{path.removeprefix('lol-game-data/assets/')}")
            if path.startswith("assets/"):
                path = re.sub(r"\.(dds|tex)$", ".png", path)
                assets.append(f"{CDRAGON}/game/{path}")
            aliases.append(Path(path).stem)
        for alias in aliases:
            if isinstance(alias, str) and re.fullmatch(r"[a-zA-Z0-9_-]+", alias):
                assets.extend(f"{CDN}/{alias.lower()}.{extension}" for extension in ("png", "webp"))
    return list(dict.fromkeys(assets))


def main():
    roster = json.loads(Path(sys.argv[1]).read_text())["champions"]
    output = Path(sys.argv[2])
    output.mkdir(parents=True, exist_ok=True)
    lookup = json.loads(download(LOOKUP))
    planner = json.loads(download(f"{CLIENT}/v1/tftchampions-teamplanner.json", optional=True) or b"{}")
    patch = json.loads(download(f"{CDRAGON}/cdragon/tft/en_us.json", optional=True) or b"{}")
    client = {unit["apiName"].lower(): unit for season in patch.get("setData", []) if season.get("number") == 19
              for unit in season.get("champions", [])}
    planner = {unit["character_id"].lower(): unit for unit in planner.get("TFTSet19", [])}
    units = [unit for unit in lookup["units"] if unit.get("name") and unit.get("cost")]

    def collect(champion):
        id = champion["id"]
        name = key(champion["name"])
        variant = VARIANTS.get(id)
        matches = [unit for unit in units if unit["apiName"] == variant] if variant else [
            unit for unit in units if key(unit["name"]) == name and unit["cost"] == champion["cost"]
            and unit["apiName"] not in VARIANTS.values()
        ]
        if len(matches) != 1:
            return id, f"Matches: {[unit['apiName'] for unit in matches]}"
        unit = matches[0]
        api = unit["apiName"].lower()
        urls = portrait_urls(planner.get(api, {}), client.get(api, {}), unit)
        for url in urls:
            data = download(url, optional=True)
            if not data:
                continue
            try:
                with Image.open(io.BytesIO(data)) as source:
                    width, height = source.size
                    if min(width, height) < 96 or max(width, height) / min(width, height) > 1.2:
                        continue
                    size = min(width, height, 160)
                    image = ImageOps.fit(source.convert("RGB"), (size, size), Image.Resampling.LANCZOS)
                    image.save(output / f"{id}.webp", format="WEBP", quality=93, method=5)
            except UnidentifiedImageError:
                continue
            return id, {"apiName": unit["apiName"], "source": url, "size": size}
        return id, f"No square portrait: {api} {urls[:2]}"

    with ThreadPoolExecutor(max_workers=10) as executor:
        matches = dict(executor.map(collect, roster))
    print(f"Set 19 sources: lookup {len(units)}, client {len(client)}, planner {len(planner)}")
    samples = {unit['apiName']: {k: unit[k] for k in (*ART_FIELDS, 'characterName', 'assetNames') if k in unit}
               for unit in units if unit['name'] in ('Ekko', 'Akali')}
    print(f"Portrait fields: {samples}")
    for augment in lookup['augments']:
        if augment.get('name') in ('Pain into Passion', 'The Immortal Journey', 'Band of Thieves II', 'Blind Box'):
            print(f"Augment: {[augment.get(k) for k in ('apiName', 'rarity', 'icon', 'iconPath')]}")
    portraits = {id: value for id, value in matches.items() if isinstance(value, dict)}
    missing = {id: value for id, value in matches.items() if isinstance(value, str)}
    print(f"Matched {len(portraits)}/{len(roster)} portraits; missing: {missing}")
    if len(portraits) < 10:
        raise ValueError("Too few verified Set 19 portraits")
    manifest = {"lookup": LOOKUP, "portraits": portraits}
    (output / 'sources.json').write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    main()
