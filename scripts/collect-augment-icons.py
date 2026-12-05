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
    if status == b"404" and optional:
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
    set_ids = {
        api_name
        for set_data in patch["setData"] if set_data["number"] == 19
        for api_name in set_data["augments"]
    }
    if not set_ids:
        raise ValueError("CommunityDragon has no Set 19 augment data at this path")
    by_name = defaultdict(list)
    for item in patch["items"]:
        icon = item.get("icon")
        if (item.get("isAugment") and item.get("apiName") in set_ids and
                isinstance(item.get("name"), str) and isinstance(icon, str) and identifier_path(icon)):
            by_name[normalized(item["name"])].append(item)

    def collect(entry):
        matches = by_name.get(normalized(entry.get("englishName", entry["name"])), [])
        icons = Counter(identifier_path(candidate["icon"]) for candidate in matches)
        if len(icons) != 1:
            return entry["id"], None
        url = next(iter(icons))
        data = download(url, optional=True)
        if data is None:
            return entry["id"], None
        with Image.open(io.BytesIO(data)) as image:
            image = image.convert("RGBA")
            image.thumbnail((64, 64), Image.Resampling.LANCZOS)
            encoded = io.BytesIO()
            image.save(encoded, format="WEBP", quality=90, method=4)
        return entry["id"], "data:image/webp;base64," + base64.b64encode(encoded.getvalue()).decode("ascii")

    with ThreadPoolExecutor(max_workers=8) as executor:
        icons = {key: image for key, image in executor.map(collect, roster["augments"]) if image}
    missing = [entry.get("englishName", entry["name"]) for entry in roster["augments"] if entry["id"] not in icons]
    print(f"Matched {len(icons)}/{len(roster['augments'])}; no unambiguous icon: {missing}")
    if len(icons) < 250:
        raise ValueError("Icon coverage unexpectedly low")
    output.write_text(json.dumps({"source": CDRAGON, "icons": icons}, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
