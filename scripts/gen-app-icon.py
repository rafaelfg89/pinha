# Recorta o ícone do app a partir da arte original e salva build/icon.png (1024×1024, com margem)
# e o ícone da barra lateral do app (144×144, sem margem), os dois com fundo transparente.
#   python scripts/gen-app-icon.py   e depois   npm run store:assets
# O recorte segue o contorno do papel verde, um pouco para dentro, sem levar o creme e a sombra da arte.
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "brand/ilustracoes/v3-recorte-papel/17-icone-app.png"
TARGET = ROOT / "build/icon.png"
SIDEBAR = ROOT / "src/renderer/src/assets/app-icon.png"

SIZE = 1024
MARGIN = 41
# Medidas na arte de 1024 px: o papel vai de 205 a 819, com cantos de raio 131.
INSET = 3
LEFT, RIGHT, RADIUS = 205 + INSET, 819 - INSET, 131 - INSET

side = SIZE - 2 * MARGIN
art = Image.open(SOURCE).convert("RGB").crop((LEFT, LEFT, RIGHT, RIGHT)).resize((side, side), Image.LANCZOS)

OVERSAMPLE = 4
mask = Image.new("L", (side * OVERSAMPLE, side * OVERSAMPLE), 0)
radius = RADIUS * side / (RIGHT - LEFT) * OVERSAMPLE
ImageDraw.Draw(mask).rounded_rectangle((0, 0, mask.width - 1, mask.height - 1), radius, fill=255)

tile = Image.new("RGBA", (side, side), (0, 0, 0, 0))
tile.paste(art, (0, 0), mask.resize((side, side), Image.LANCZOS))

icon = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
icon.paste(tile, (MARGIN, MARGIN))
icon.save(TARGET, optimize=True)
tile.resize((144, 144), Image.LANCZOS).save(SIDEBAR, optimize=True)
print(TARGET, SIDEBAR, sep="\n")
