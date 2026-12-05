"""Collect Riot's TFT augment icons from CommunityDragon for the offline catalog."""
import base64
import io
import json
import re
import sys
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import urlopen

from PIL import Image

CDRAGON = "https://raw.communitydragon.org/latest"


def normalized(name):
    return re.sub(r"[^a-z0-9+]", "", name.casefold())


def identifier_path(icon):
    icon = icon.strip("/").lower()
    if re.fullmatch(r"assets/[a-z0-9_./-]+\.(?:dds|png|tex)", icon) and ".." not in icon:
        return f"{CDRAGON}/game/{re.sub(r'\.(?:dds|tex)$', '.png', icon)}"
    return None


def load_json(url):
    with urlopen(url, timeout=40) as response:
        return json.load(response)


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
        try:
            with urlopen(url, timeout=20) as response:
                data = response.read(1_000_000)
            with Image.open(io.BytesIO(data)) as image:
                image = image.convert("RGBA")
                image.thumbnail((64, 64), Image.Resampling.LANCZOS)
                encoded = io.BytesIO()
                image.save(encoded, format="WEBP", quality=90, method=4)
            return entry["id"], "data:image/webp;base64," + base64.b64encode(encoded.getvalue()).decode("ascii")
        except HTTPError as error:
            if error.code == 404:
                return entry["id"], None
            raise

    with ThreadPoolExecutor(max_workers=8) as executor:
        icons = {key: image for key, image in executor.map(collect, roster["augments"]) if image}
    missing = [entry.get("englishName", entry["name"]) for entry in roster["augments"] if entry["id"] not in icons]
    print(f"Matched {len(icons)}/{len(roster['augments'])}; no unambiguous icon: {missing}")
    if len(icons) < 250:
        raise ValueError("Icon coverage unexpectedly low")
    output.write_text(json.dumps({"source": CDRAGON, "icons": icons}, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
