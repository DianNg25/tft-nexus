"""Snapshot authentic TFT Set 19 square portraits for the offline app."""

import io
import base64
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
CDN = "https://cdn.metatft.com/file/metatft"
ART_FIELDS = ("squareSplashIconPath", "squareIconPath", "squareIcon", "squareSplashIcon", "tileIcon", "iconPath", "icon", "iconSmall")
VARIANTS = {"akali-td": "DA_Akali_TrueDamage19", "seraphine": "DA_Seraphine19_Indie"}
META = "https://raw.githubusercontent.com/clutch-ai1/claudeTFTmeloo/c35e5dc49d9506284d141a4cdc6d3b1ed806a78d/docs/data.json"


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
        aliases = [record.get("apiName"), record.get("characterName"), record.get("character_id"), record.get("skin"),
                   *(record.get("assetNames") or [])]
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
                assets.extend(f"{CDN}/champions/{alias.lower()}.{extension}" for extension in ("png", "webp", "jpg"))
    return list(dict.fromkeys(assets))


def match_unit(champion, units):
    variant = VARIANTS.get(champion["id"])
    matches = [unit for unit in units if unit["apiName"] == variant] if variant else [
        unit for unit in units if key(unit["name"]) == key(champion["name"]) and unit["cost"] == champion["cost"]
        and unit["apiName"] not in VARIANTS.values()
    ]
    return matches[0] if len(matches) == 1 else None


def planner_data(lookup, units, output):
    vi = json.loads(download(LOOKUP.replace("en_us", "vi_vn")))
    meta = json.loads(download(META))
    localized = {item["apiName"]: item.get("name") for item in vi["items"]}
    wanted = {key(name) for name in meta["items"]}
    wanted_names = {name for comp in meta["comps"] for build in comp.get("items", {}).values() for name in build["i"]}
    wanted.update(key(name) for name in wanted_names)
    recommended = {item for unit in units.values() for item in (unit.get("recommendedItems") or []) if isinstance(item, str)}
    records = [item for item in lookup["items"] if item.get("name") and
               (key(item["name"]) in wanted or item["apiName"] in recommended)]

    def collect_item(item):
        id = item["apiName"]
        entry = {"en": item["name"], "name": localized.get(id) or item["name"]}
        icon = item.get("icon")
        if isinstance(icon, str) and re.fullmatch(r"[a-zA-Z0-9_-]+", icon):
            data = download(f"{CDN}/items/{icon.lower()}.png", optional=True)
            if data:
                try:
                    with Image.open(io.BytesIO(data)) as source:
                        image = source.convert("RGBA")
                        image.thumbnail((48, 48), Image.Resampling.LANCZOS)
                        encoded = io.BytesIO()
                        image.save(encoded, format="WEBP", quality=87, method=4)
                        entry["icon"] = "data:image/webp;base64," + base64.b64encode(encoded.getvalue()).decode("ascii")
                except UnidentifiedImageError:
                    pass
        return id, entry

    with ThreadPoolExecutor(max_workers=10) as executor:
        items = dict(executor.map(collect_item, records))
    champions = {id: {"code": unit.get("code"), "codeValue": unit.get("codeValue"),
                      "recommendedItems": [item for item in (unit.get("recommendedItems") or []) if isinstance(item, str) and item in items]}
                 for id, unit in units.items()}
    samples = {id: {"code": unit.get("code"), "codeValue": unit.get("codeValue"),
                    "recommendedItems": unit.get("recommendedItems")}
               for id, unit in units.items() if id in ("ahri", "ekko", "akali", "akali-td", "sona")}
    print(f"Set 19 planner data: {samples}")
    print(f"Items: {len(items)}, with icons: {sum('icon' in item for item in items.values())}; "
          f"recommended: {len(recommended)}; Meta item coverage: {len(wanted & {key(item['en']) for item in items.values()})}/{len(wanted)}")
    data = {"source": LOOKUP, "champions": champions, "items": items}
    (output / "planner-data.json").write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")) + "\n")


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
    units = [unit for unit in lookup["units"] if unit.get("name") and unit.get("cost") and unit["apiName"].startswith("DA_")]
    matched = {champion["id"]: unit for champion in roster if (unit := match_unit(champion, units))}
    def collect(champion):
        id = champion["id"]
        if id not in matched:
            return id, "No unique Set 19 unit match"
        unit = matched[id]
        api = unit["apiName"].lower()
        urls = portrait_urls(planner.get(api, {}), client.get(api, {}), unit)
        if id == "baron-nashor":
            aliases = (api, unit['icon'].lower(), unit['squareIcon'].lower(), unit['skin'].lower())
            urls.extend(f"{CDN}/{folder}/{alias}.{extension}" for folder in ("splash", "splashes")
                        for alias in aliases for extension in ("png", "webp", "jpg"))
            for channel in ("pbe", "latest"):
                urls.extend(f"https://raw.communitydragon.org/{channel}/game/assets/characters/{api}/{directory}/{api}_{kind}.png"
                            for directory in ("hud", "skins/base/images") for kind in ("square", "portrait"))
        for url in urls:
            data = download(url, optional=True)
            if not data:
                continue
            try:
                with Image.open(io.BytesIO(data)) as source:
                    width, height = source.size
                    if min(width, height) < 96 or (id != "baron-nashor" and max(width, height) / min(width, height) > 1.2):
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
    portraits = {id: value for id, value in matches.items() if isinstance(value, dict)}
    missing = {id: value for id, value in matches.items() if isinstance(value, str)}
    print(f"Matched {len(portraits)}/{len(roster)} portraits; missing: {', '.join(missing)}")
    for id in list(missing)[:5]:
        print(f"{id}: {missing[id]}")
    if len(portraits) < 10:
        raise ValueError("Too few verified Set 19 portraits")
    manifest = {"lookup": LOOKUP, "portraits": portraits}
    (output / 'sources.json').write_text(json.dumps(manifest, indent=2) + "\n")
    planner_data(lookup, matched, output)


if __name__ == "__main__":
    main()
