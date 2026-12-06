"""Snapshot Set 19 trait artwork and breakpoint styles for offline builds."""

import base64
import io
import json
import re
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from PIL import Image, UnidentifiedImageError


LOOKUP = "https://data.metatft.com/lookups/TFTSet19_latest_en_us.json"
CDRAGON = "https://raw.communitydragon.org/latest"
CDN = "https://cdn.metatft.com/file/metatft"
NUMERIC_STYLES = {1: "bronze", 2: "silver", 3: "gold", 4: "chromatic"}
STYLE_NAMES = set(NUMERIC_STYLES.values()) | {"unique"}


def download(url, optional=False):
    result = subprocess.run(["curl", "-fsSL", "--max-time", "25", url], capture_output=True)
    if not result.returncode:
        return result.stdout
    if not optional:
        raise ValueError(f"{url}: {result.stderr.decode().strip()}")


def name_key(name):
    return re.sub(r"[^a-z0-9]", "", name.lower())


def icon_urls(icon):
    if not isinstance(icon, str):
        return
    path = icon.strip("/").lower()
    if re.fullmatch(r"assets/[a-z0-9_./-]+\.(dds|png|tex)", path) and ".." not in path:
        path = re.sub(r"\.(dds|tex)$", ".png", path)
        yield f"{CDRAGON}/game/{path}"
    alias = Path(path).stem
    if re.fullmatch(r"[a-z0-9_-]+", alias):
        for extension in ("png", "webp"):
            yield f"{CDN}/traits/{alias}.{extension}"


def trait_styles(*records):
    result = {}
    for record in records:
        for effect in record.get("effects") or record.get("levels") or []:
            units = effect.get("minUnits", effect.get("min"))
            style = effect.get("style", effect.get("styleName"))
            style = str(style).lower().removeprefix("k")
            style = NUMERIC_STYLES.get(int(style)) if style.isdecimal() else style
            if isinstance(units, int) and style in STYLE_NAMES:
                result.setdefault(units, style)
    return result


def collect(lookup_trait, client_trait, thresholds):
    urls = dict.fromkeys(url for record in (lookup_trait, client_trait)
                         for field in ("iconPath", "icon", "apiName") for url in icon_urls(record.get(field)))
    styles = {units: style for units, style in trait_styles(lookup_trait, client_trait).items() if units in thresholds}
    for url in urls:
        payload = download(url, optional=True)
        if not payload:
            continue
        try:
            with Image.open(io.BytesIO(payload)) as source:
                icon = source.convert("RGBA")
                icon = icon.crop(icon.getbbox())
                icon.thumbnail((64, 64), Image.Resampling.LANCZOS)
                output = io.BytesIO()
                icon.save(output, format="WEBP", lossless=True)
        except UnidentifiedImageError:
            continue
        return {"apiName": lookup_trait["apiName"], "source": url, "styles": styles,
                "icon": "data:image/webp;base64," + base64.b64encode(output.getvalue()).decode("ascii")}
    print(f"No icon for {lookup_trait['apiName']}: {list(urls)}", flush=True)
    return {"apiName": lookup_trait["apiName"], "styles": styles}


def main():
    roster = json.loads(Path(sys.argv[1]).read_text())["traits"]
    lookup = json.loads(download(LOOKUP))
    patch = json.loads(download(f"{CDRAGON}/cdragon/tft/en_us.json"))
    client = {trait["apiName"]: trait for season in patch["setData"] for trait in season["traits"]}
    client.update({trait["apiName"]: trait for season in patch["setData"] if season["number"] == 19
                   for trait in season["traits"]})
    names = {name_key(trait["name"]): trait for trait in lookup["traits"] if trait.get("name")}

    def snapshot(trait):
        match = names.get(name_key(trait.get("englishName", trait["name"])))
        if not match:
            print(f"No Set 19 lookup for {trait['id']}", flush=True)
            return trait["id"], {}
        return trait["id"], collect(match, client.get(match["apiName"], {}), trait["thresholds"])

    with ThreadPoolExecutor(max_workers=10) as executor:
        traits = dict(executor.map(snapshot, roster))
    missing = [id for id, art in traits.items() if "icon" not in art]
    without_style = [id for id, art in traits.items() if not art.get("styles")]
    print(f"Matched {len(traits) - len(missing)}/{len(traits)} icons; missing: {missing}")
    print(f"Traits without breakpoint styles: {without_style}")
    for id in ("collad", "arcanist", "synthwave", "k-da"):
        lookup_record = next(record for record in lookup["traits"] if record["apiName"] == traits[id]["apiName"])
        client_record = client.get(lookup_record["apiName"], {})
        raw = [[{k: e[k] for k in ("minUnits", "min", "style", "styleName") if k in e}
                for e in record.get("effects") or record.get("levels") or []]
               for record in (lookup_record, client_record)]
        print(f"{id} raw styles (lookup, client): {raw}")
    if len(missing) > 5:
        raise ValueError("Set 19 artwork coverage is too low")
    Path(sys.argv[2]).write_text(json.dumps({"lookup": LOOKUP, "traits": traits}, indent=2) + "\n")


if __name__ == "__main__":
    main()
