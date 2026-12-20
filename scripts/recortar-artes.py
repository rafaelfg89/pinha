"""Recorta as artes aprovadas (grupo "Marca e sistema") em PNGs com fundo transparente.

Uso: python scripts/recortar-artes.py
Entrada: brand/ilustracoes/v3-recorte-papel/{16,17,18,19}-*.png
Saída:   brand/ilustracoes/recortes/*.png

O fundo creme de cada folha vira transparente com borda suave (a sombra de papel
fica como uma sombra leve). Os rótulos escritos sob os ícones (18) são descartados.
"""
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "brand" / "ilustracoes" / "v3-recorte-papel"
OUT = ROOT / "brand" / "ilustracoes" / "recortes"
OUT.mkdir(parents=True, exist_ok=True)


def keyed(path: Path, t0: float = 10, t1: float = 34) -> np.ndarray:
    """RGBA com o fundo (cor média da borda) transparente; transição suave entre t0 e t1."""
    rgb = np.asarray(Image.open(path).convert("RGB")).astype(np.float32)
    border = np.concatenate([rgb[:6].reshape(-1, 3), rgb[-6:].reshape(-1, 3), rgb[:, :6].reshape(-1, 3), rgb[:, -6:].reshape(-1, 3)])
    bg = np.median(border, axis=0)
    dist = np.sqrt(((rgb - bg) ** 2).sum(axis=2))
    alpha = np.clip((dist - t0) / (t1 - t0), 0, 1)
    # Desfaz a mistura com o fundo nas bordas, para não ficar halo creme.
    a = alpha[..., None]
    fg = np.where(a > 0.02, (rgb - (1 - a) * bg) / np.maximum(a, 0.02), rgb)
    rgba = np.concatenate([np.clip(fg, 0, 255), alpha[..., None] * 255], axis=2)
    return rgba.astype(np.uint8)


def bands(mask_1d: np.ndarray, min_gap: int, min_len: int) -> list[tuple[int, int]]:
    """Faixas contíguas onde há conteúdo, unindo buracos menores que min_gap."""
    idx = np.where(mask_1d)[0]
    if idx.size == 0:
        return []
    out, start, prev = [], idx[0], idx[0]
    for i in idx[1:]:
        if i - prev > min_gap:
            out.append((start, prev + 1))
            start = i
        prev = i
    out.append((start, prev + 1))
    return [b for b in out if b[1] - b[0] >= min_len]


def bbox(rgba: np.ndarray, thr: int = 40) -> tuple[int, int, int, int]:
    ys, xs = np.where(rgba[..., 3] > thr)
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def save(rgba: np.ndarray, box: tuple[int, int, int, int], name: str, pad: int = 16) -> None:
    x0, y0, x1, y1 = box
    h, w = rgba.shape[:2]
    x0, y0, x1, y1 = max(0, x0 - pad), max(0, y0 - pad), min(w, x1 + pad), min(h, y1 + pad)
    Image.fromarray(rgba[y0:y1, x0:x1]).save(OUT / f"{name}.png")
    print(f"{name}.png  {x1 - x0}x{y1 - y0}")


# 16 · símbolo da logo, 17 · ícone do app: um objeto cada.
for src, name in [("16-simbolo-logo-papel.png", "logo-simbolo-papel"), ("17-icone-app.png", "icone-app")]:
    img = keyed(SRC / src)
    save(img, bbox(img), name)

# 18 · ícones: grade 4×3; em cada célula fica a faixa maior (o ícone), o rótulo abaixo é descartado.
ICONS = ["inicio", "biblioteca", "leitor", "salvos", "estatisticas", "ajustes", "dicionario", "ouvir", "buscar", "sincronizar", "destacar", "pinhao"]
img = keyed(SRC / "18-icones-interface.png")
h, w = img.shape[:2]
alpha = img[..., 3] > 60
rows = bands(alpha.any(axis=1), min_gap=14, min_len=8)
# As faixas alternam ícone (alta) e rótulo (baixa); fica com as 3 mais altas, em ordem.
icon_rows = sorted(sorted(rows, key=lambda b: b[1] - b[0], reverse=True)[:3])
for r, (ry0, ry1) in enumerate(icon_rows):
    for c in range(4):
        cx0, cx1 = c * w // 4, (c + 1) * w // 4
        cell = img[ry0:ry1, cx0:cx1]
        x0, y0, x1, y1 = bbox(cell)
        save(img, (cx0 + x0, ry0 + y0, cx0 + x1, ry0 + y1), f"icone-{ICONS[r * 4 + c]}", pad=10)

# 19 · serelepe: 3 poses em cima, 2 embaixo (cada uma com seu morrinho de papel).
POSES = [["serelepe-acenando", "serelepe-lendo", "serelepe-pinhao"], ["serelepe-dormindo", "serelepe-lanterna"]]
img = keyed(SRC / "19-serelepe-mascote.png")
alpha = img[..., 3] > 60
rows = bands(alpha.any(axis=1), min_gap=8, min_len=60)
def valley_cuts(profile: np.ndarray, n: int) -> list[tuple[int, int]]:
    """Divide em n partes pelos pontos de menor conteúdo perto de cada divisão ideal."""
    w = profile.size
    cuts = [0]
    for k in range(1, n):
        center = k * w // n
        lo, hi = center - w // (3 * n), center + w // (3 * n)
        cuts.append(lo + int(np.argmin(profile[lo:hi])))
    cuts.append(w)
    return list(zip(cuts[:-1], cuts[1:]))


for r, (ry0, ry1) in enumerate(rows[:2]):
    band = alpha[ry0:ry1]
    used = bands(band.any(axis=0), min_gap=40, min_len=60)
    ux0, ux1 = used[0][0], used[-1][1]
    cols = [(ux0 + a, ux0 + b) for a, b in valley_cuts(band[:, ux0:ux1].sum(axis=0), len(POSES[r]))]
    for c, (cx0, cx1) in enumerate(cols):
        part = img[ry0:ry1, cx0:cx1].copy()
        # Descarta pedaços da pose vizinha que entraram pela borda (ex.: ponta de cauda):
        # mantém só a faixa contínua de colunas mais larga.
        # O morrinho (25% de baixo) liga as poses, então a análise ignora essa faixa.
        top = int(part.shape[0] * 0.75)
        segs = bands(part[:top, :, 3].max(axis=0) > 60, min_gap=3, min_len=1)
        keep = max(segs, key=lambda s: s[1] - s[0])
        part[:top, : keep[0], 3] = 0
        part[:top, keep[1] :, 3] = 0
        x0, y0, x1, y1 = bbox(part)
        # Bordas laterais: colunas finas com pouco conteúdo são sobra da pose vizinha.
        # Só nas bordas que encostam em outra pose (a da ponta da folha não tem vizinha).
        sides = []
        if c > 0:
            sides.append(range(x0, min(x0 + 24, x1)))
        if c < len(cols) - 1:
            sides.append(range(max(x1 - 24, x0), x1))
        for xs in sides:
            for x in xs:
                if (part[:top, x, 3] > 60).sum() < 0.35 * top:
                    part[:top, x, 3] = 0
        img[ry0:ry1, cx0:cx1] = part
        x0, y0, x1, y1 = bbox(part)
        save(img, (cx0 + x0, ry0 + y0, cx0 + x1, ry0 + y1), POSES[r][c])
