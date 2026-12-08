"""Collect Riot's TFT augment icons from CommunityDragon for the offline catalog."""
import base64
import io
import json
import re
import sys
import subprocess
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from PIL import Image

CDRAGON = "https://raw.communitydragon.org/latest"
BASE_VARIANTS = {
    "blind-box": "DA_VIPAccess",
    "blind-box-3-2": "DA_VIPAccessPlus",
    "blind-box-4-2": "DA_VIPAccessPlusPlus",
    "blind-box-ii": "DA_VIPAccessII",
    "blind-box-ii-3-2": "DA_VIPAccessIIPlus",
    "tons-of-stats": "DA_TonsOfStatsII",
    "tons-of-stats-gold": "DA_TonsOfStatsI",
}
PALETTES = {
    "silver": ((34, 47, 62), (105, 136, 151), (211, 232, 237), (249, 253, 255)),
    "gold": ((77, 43, 11), (169, 110, 28), (248, 202, 68), (255, 245, 166)),
    "prismatic": ((38, 75, 102), (79, 181, 190), (153, 240, 224), (239, 255, 249)),
}
PRISM_HIGHLIGHT = ((77, 47, 95), (174, 101, 183), (245, 171, 230), (255, 231, 250))


def gradient(palette, strength):
    position = strength * (len(palette) - 1)
    index = min(int(position), len(palette) - 2)
    blend = position - index
    return tuple(round(a + (b - a) * blend) for a, b in zip(palette[index], palette[index + 1]))


def augment_palette(image, tier):
    """Apply tier colors to the shared neon art, retaining art already colored by tier."""
    pixels = image.get_flattened_data()
    visible = [(r, g, b) for r, g, b, a in pixels if a >= 100 and max(r, g, b) > 95]
    neon = sum(b > 146 and b > g * 1.55 and (r > g * 1.45 or b > r * 1.65) for r, g, b in visible)
    if not visible or neon < len(visible) * .55:
        return image

    toned = []
    for red, green, blue, alpha in pixels:
        strength = min(1, max(0, (max(red * .94, green, blue * .39) - 16) / 220))
        rgb = gradient(PALETTES[tier], strength)
        if tier == "prismatic":
            # The cyan edge and pale rose core follow the blue and red channels of the source art.
            highlight = gradient(PRISM_HIGHLIGHT, strength)
            blend = min(1, red / (blue * .92 + 1))
            rgb = tuple(round(a + (b - a) * blend) for a, b in zip(rgb, highlight))
        toned.append((*rgb, round(alpha * min(1, strength * 2.7))))

    result = Image.new("RGBA", image.size)
    result.putdata(toned)
    return result


def normalized(name):
    return re.sub(r"[^a-z0-9+]", "", name.casefold())


def identifier_path(icon):
    icon = icon.strip("/").lower()
    if re.fullmatch(r"assets/[a-z0-9_./-]+\.(?:dds|png|tex)", icon) and ".." not in icon:
        path = re.sub(r"\.(?:dds|tex)$", ".png", icon)
        return f"{CDRAGON}/game/{path}"
    return None


def download(url, optional=False):
    result = subprocess.run(
        ["curl", "-sSL", "--max-time", "40", "--write-out", "%{http_code}", url],
        capture_output=True, check=True,
    )
    payload, status = result.stdout[:-3], result.stdout[-3:]
    if status in (b"403", b"404") and optional:
        return None
    if status != b"200":
        raise ValueError(f"Icon source returned HTTP {status.decode()} for {url}")
    return payload


def load_json(url):
    return json.loads(download(url))


def main():
    roster = json.loads(Path(sys.argv[1]).read_text())
    output = Path(sys.argv[2])
    patch = load_json(f"{CDRAGON}/cdragon/tft/en_us.json")
    set_data = load_json("https://data.metatft.com/lookups/TFTSet19_latest_en_us.json")
    set_augments = set_data["augments"]
    set_ids = {item["apiName"] for item in set_augments}
    icons_by_id = {
        item["apiName"]: item["icon"]
        for item in patch["items"]
        if item.get("apiName") in set_ids and isinstance(item.get("icon"), str)
    }
    known_paths = defaultdict(set)
    for item in patch["items"]:
        path = item.get("icon")
        if isinstance(path, str) and identifier_path(path):
            basename = Path(path.lower()).stem
            known_paths[basename].add(identifier_path(path))
    by_name = defaultdict(list)
    for item in set_augments:
        icon = icons_by_id.get(item["apiName"])
        url = identifier_path(icon) if icon else None
        alias = item.get("icon")
        urls = [url] if url else []
        if isinstance(alias, str) and re.fullmatch(r"[a-zA-Z0-9_-]+", alias):
            key = alias.lower()
            paths = known_paths[key]
            if len(paths) == 1:
                urls.extend(paths)
            urls.extend(f"https://cdn.metatft.com/file/metatft/{folder}/{key}.{extension}"
                        for folder in ("augments", "items") for extension in ("png", "webp"))
        if isinstance(item.get("name"), str) and urls:
            by_name[normalized(item["name"])].append((item["apiName"], tuple(dict.fromkeys(urls))))

    def collect(entry):
        matches = by_name.get(normalized(entry.get("englishName", entry["name"])), [])
        variant = BASE_VARIANTS.get(entry["id"])
        images = set()
        for urls in Counter(urls for api_name, urls in matches if not variant or api_name == variant):
            data = None
            for url in urls:
                data = download(url, optional=True)
                if data:
                    break
            if data:
                with Image.open(io.BytesIO(data)) as image:
                    image = image.convert("RGBA")
                    image.thumbnail((64, 64), Image.Resampling.LANCZOS)
                    encoded = io.BytesIO()
                    augment_palette(image, entry["tier"]).save(encoded, format="WEBP", quality=90, method=4)
                images.add(encoded.getvalue())
        if len(images) != 1:
            return entry["id"], None
        return entry["id"], "data:image/webp;base64," + base64.b64encode(next(iter(images))).decode("ascii")

    with ThreadPoolExecutor(max_workers=8) as executor:
        icons = {key: image for key, image in executor.map(collect, roster["augments"]) if image}
    missing = [entry.get("englishName", entry["name"]) for entry in roster["augments"] if entry["id"] not in icons]
    print(f"Matched {len(icons)}/{len(roster['augments'])}; no unambiguous icon: {missing}")
    if len(icons) < 200:
        raise ValueError(f"Low coverage. CDragon icon matches: {len(icons_by_id)}; "
                         f"MetaTFT sample: {[(a.get('name'), a.get('icon'), a.get('iconPath')) for a in set_augments[:3]]}; "
                         f"Names with recognized asset paths: {len(by_name)}; fetched: {len(icons)}")
    output.write_text(json.dumps({"source": CDRAGON, "icons": icons}, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
