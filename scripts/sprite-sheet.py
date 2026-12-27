"""Joins the sprites in .sprites/ into public/sprites.webp and writes shared/sprites.json,
the ids in sheet order. Does the same for the item icons: public/items.webp and shared/items.json. Needs Pillow. Run through `pnpm sprites`."""
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).parent.parent
CELL, COLS = 96, 20

names = json.loads((ROOT / ".sprites/names.json").read_text())
ids = sorted(names)
sheet = Image.new("RGBA", (CELL * COLS, CELL * -(-len(ids) // COLS)))
for i, name in enumerate(ids):
    # A Pokémon without a sprite of its own shows its base form, or nothing when that is missing too.
    path = next((p for p in (ROOT / f".sprites/{n}.png" for n in (name, names[name])) if p.exists()), None)
    if not path:
        continue
    sprite = Image.open(path).convert("RGBA")
    sprite.thumbnail((CELL, CELL))
    sheet.paste(sprite, ((i % COLS) * CELL + (CELL - sprite.width) // 2, (i // COLS) * CELL + (CELL - sprite.height) // 2))
sheet.save(ROOT / "public/sprites.webp", lossless=True)
(ROOT / "shared/sprites.json").write_text(json.dumps(ids) + "\n")
print(f"{len(ids)} sprites, {sheet.width}x{sheet.height}")

# Showdown's item sheet: 24 px icons, 16 a row, each at its `spritenum`. Only the Champions items are kept.
ICON, PER_ROW = 24, 16
nums = json.loads((ROOT / ".sprites/items.json").read_text())
source = Image.open(ROOT / ".sprites/items.png").convert("RGBA")
items = sorted(nums)
icons = Image.new("RGBA", (ICON * COLS, ICON * -(-len(items) // COLS)))
for i, name in enumerate(items):
    x, y = nums[name] % PER_ROW * ICON, nums[name] // PER_ROW * ICON
    icons.paste(source.crop((x, y, x + ICON, y + ICON)), ((i % COLS) * ICON, (i // COLS) * ICON))
icons.save(ROOT / "public/items.webp", lossless=True)
(ROOT / "shared/items.json").write_text(json.dumps(items) + "\n")
print(f"{len(items)} items, {icons.width}x{icons.height}")
