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
    "blind-box-ii": "DA_VIPAccessII",
}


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
                    image.save(encoded, format="WEBP", quality=90, method=4)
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
