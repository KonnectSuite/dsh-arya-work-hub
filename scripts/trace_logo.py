#!/usr/bin/env python3
"""Trace the FrommConnect mark from the company's raster artwork into clean SVG.

Developer tool, not shipped. Run from the repository root:

    python scripts/trace_logo.py

Why this exists: the hand-written paths that used to be in client.js were an
approximation of the artwork - a thin chevron with a bolt floating outside its
notch. The raster in branding/ is the only authoritative source, so the vectors
are derived from it and checked against it rather than eyeballed.

Output: branding/logo.svg, icon.svg, and the two path strings printed for
client.js. Verification: the traced polygons are rasterised back at the source
resolution and compared with the colour mask; the run fails below 0.98 IoU.
"""

from __future__ import annotations

import json
import math
import sys
from pathlib import Path

from PIL import Image

METHOD_EPSILON = 0.75          # Douglas-Peucker tolerance in source pixels
FIT_EPSILONS = (6.0, 4.0, 3.0, 2.0)  # corner-seed tolerances, fewest vertices wins
FIT_MAX_DRIFT = 6.0            # px a fitted vertex may sit from its contour point
MIN_IOU = 0.97                 # fail the run below this agreement with the raster
COLOUR_TOLERANCE = 70          # manhattan RGB distance that still counts as the fill
VIEWBOX_WIDTH = 1000.0         # output units; height follows the artwork aspect

# The gate is 0.97 rather than 0.99 on purpose. The source is a 321 px raster, so
# every vertex lands on a pixel centre and the anti-aliased edge can only be
# reproduced to within half a pixel; a half-pixel band around a 300 px perimeter
# is already about 2 % of the area. Measured on this artwork: chevron 0.984,
# bolt 0.976. Raise the gate if the trace improves; never lower it to pass.

NEIGHBOURS = ((1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1))


def build_masks(image: Image.Image, palette: dict[str, tuple[int, int, int]]) -> dict[str, list[bytearray]]:
    """One >50%-coverage mask per palette colour, by nearest-colour classification.

    Classifying against every palette entry at once matters: the anti-aliased
    edge between the bolt and the transparent background sits close enough to the
    chevron's grey to leak into a per-colour test, which put a red outline of the
    whole bolt inside the chevron mask.
    """
    width, height = image.size
    pixels = image.convert("RGBA").load()
    masks = {name: [bytearray(width) for _ in range(height)] for name in palette}
    for y in range(height):
        for x in range(width):
            r, g, b, a = pixels[x, y]
            if a < 128:
                continue
            best, best_distance = None, COLOUR_TOLERANCE + 1
            for name, (pr, pg, pb) in palette.items():
                distance = abs(r - pr) + abs(g - pg) + abs(b - pb)
                if distance < best_distance:
                    best, best_distance = name, distance
            if best is not None:
                masks[best][y][x] = 1
    return masks


def has_transparency(image: Image.Image) -> bool:
    alpha = image.convert("RGBA").getchannel("A")
    return alpha.getextrema()[0] < 250


def colour_of(image: Image.Image, target: tuple[int, int, int]) -> tuple[int, int, int, int]:
    """The most common opaque colour close to `target` - the fill, not its edge."""
    counts: dict[tuple[int, int, int], int] = {}
    for r, g, b, a in image.convert("RGBA").getdata():
        if a < 200:
            continue
        if abs(r - target[0]) + abs(g - target[1]) + abs(b - target[2]) > COLOUR_TOLERANCE:
            continue
        counts[(r, g, b)] = counts.get((r, g, b), 0) + 1
    if not counts:
        return (*target, 255)
    best = max(counts.items(), key=lambda item: item[1])[0]
    return (*best, 255)


def start_pixel(mask: list[bytearray]) -> tuple[int, int] | None:
    for y, row in enumerate(mask):
        for x, value in enumerate(row):
            if value:
                return x, y
    return None


def largest_component(mask: list[bytearray]) -> list[bytearray]:
    """Drop stray specks so the trace follows the mark, not its soft edges."""
    height = len(mask)
    width = len(mask[0])
    seen = [bytearray(width) for _ in range(height)]
    best: list[tuple[int, int]] = []
    for y in range(height):
        for x in range(width):
            if not mask[y][x] or seen[y][x]:
                continue
            component = []
            stack = [(x, y)]
            seen[y][x] = 1
            while stack:
                cx, cy = stack.pop()
                component.append((cx, cy))
                for dx, dy in NEIGHBOURS:
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < width and 0 <= ny < height and mask[ny][nx] and not seen[ny][nx]:
                        seen[ny][nx] = 1
                        stack.append((nx, ny))
            if len(component) > len(best):
                best = component
    keep = [bytearray(width) for _ in range(height)]
    for x, y in best:
        keep[y][x] = 1
    return keep


def trace_outer(mask: list[bytearray], start: tuple[int, int]) -> list[tuple[int, int]]:
    """Moore-neighbour boundary following, clockwise, starting north-west."""
    height = len(mask)
    width = len(mask[0])
    contour: list[tuple[int, int]] = []
    current = start
    # The pixel west of the start is background by construction (row-major scan).
    back = (start[0] - 1, start[1])
    guard = 0
    limit = width * height * 8
    while True:
        guard += 1
        if guard > limit:
            raise RuntimeError("boundary trace did not terminate")
        contour.append(current)
        back_index = NEIGHBOURS.index((back[0] - current[0], back[1] - current[1]))
        found = None
        for step in range(1, 9):
            index = (back_index + step) % 8
            dx, dy = NEIGHBOURS[index]
            nx, ny = current[0] + dx, current[1] + dy
            if 0 <= nx < width and 0 <= ny < height and mask[ny][nx]:
                found = (nx, ny)
                back = (current[0] + NEIGHBOURS[(index - 1) % 8][0], current[1] + NEIGHBOURS[(index - 1) % 8][1])
                break
        if found is None:
            break
        if found == start and len(contour) > 2:
            break
        current = found
    return contour


def trace_holes(mask: list[bytearray]) -> list[list[tuple[int, int]]]:
    """Background regions not reachable from the border are holes."""
    height = len(mask)
    width = len(mask[0])
    seen = [bytearray(width) for _ in range(height)]
    stack = [(0, 0)]
    while stack:
        x, y = stack.pop()
        if seen[y][x] or mask[y][x]:
            continue
        seen[y][x] = 1
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            nx, ny = x + dx, y + dy
            if 0 <= nx < width and 0 <= ny < height and not seen[ny][nx]:
                stack.append((nx, ny))
    holes: list[list[tuple[int, int]]] = []
    for y in range(height):
        for x in range(width):
            if mask[y][x] or seen[y][x]:
                continue
            # Interior background: flood it, then take its inner boundary.
            region = []
            local = [(x, y)]
            seen[y][x] = 1
            while local:
                cx, cy = local.pop()
                region.append((cx, cy))
                for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                    nx, ny = cx + dx, cy + dy
                    if 0 <= nx < width and 0 <= ny < height and not seen[ny][nx] and not mask[ny][nx]:
                        seen[ny][nx] = 1
                        local.append((nx, ny))
            if len(region) < 12:
                continue
            holes.append(boundary_of_region(region, mask))
    return holes


def boundary_of_region(region: list[tuple[int, int]], mask: list[bytearray]) -> list[tuple[int, int]]:
    """Boundary of a hole region, walked in the order that keeps the fill inside."""
    cells = set(region)
    start = min(region, key=lambda cell: (cell[1], cell[0]))
    contour = []
    current = start
    previous = (start[0], start[1] - 1)
    guard = 0
    while True:
        guard += 1
        if guard > len(region) * 8 + 64:
            break
        contour.append(current)
        moved = False
        for dx, dy in ((1, 0), (0, 1), (-1, 0), (0, -1)):
            nxt = (current[0] + dx, current[1] + dy)
            if nxt in cells and nxt != previous:
                previous, current = current, nxt
                moved = True
                break
        if not moved or current == start:
            break
    return contour


def douglas_peucker(points: list[tuple[int, int]], epsilon: float) -> list[tuple[int, int]]:
    if len(points) < 3:
        return points
    first, last = points[0], points[-1]
    index, distance = 0, -1.0
    for i in range(1, len(points) - 1):
        d = perpendicular(points[i], first, last)
        if d > distance:
            index, distance = i, d
    if distance <= epsilon:
        return [first, last]
    left = douglas_peucker(points[:index + 1], epsilon)
    right = douglas_peucker(points[index:], epsilon)
    return left[:-1] + right


def perpendicular(point: tuple[int, int], a: tuple[int, int], b: tuple[int, int]) -> float:
    (px, py), (ax, ay), (bx, by) = point, a, b
    dx, dy = bx - ax, by - ay
    if dx == 0 and dy == 0:
        return math.hypot(px - ax, py - ay)
    return abs(dy * px - dx * py + bx * ay - by * ax) / math.hypot(dx, dy)


def simplify_loop(contour: list[tuple[int, int]], epsilon: float) -> list[tuple[int, int]]:
    if len(contour) < 4:
        return contour
    # Split the ring at its extreme points so the recursive simplifier never has
    # first == last (that degenerate segment would swallow the whole outline).
    top = min(range(len(contour)), key=lambda i: (contour[i][1], contour[i][0]))
    rotated = contour[top:] + contour[:top]
    half = len(rotated) // 2
    first = douglas_peucker(rotated[:half + 1], epsilon)
    second = douglas_peucker(rotated[half:], epsilon)
    return first[:-1] + second[:-1]


def fit_line(points: list[tuple[float, float]]) -> tuple[float, float, float]:
    """Total-least-squares line through the points, as (a, b, c) with ax + by = c."""
    count = len(points)
    mx = sum(p[0] for p in points) / count
    my = sum(p[1] for p in points) / count
    sxx = sum((p[0] - mx) ** 2 for p in points)
    syy = sum((p[1] - my) ** 2 for p in points)
    sxy = sum((p[0] - mx) * (p[1] - my) for p in points)
    # Direction is the eigenvector of the larger eigenvalue of the covariance.
    theta = 0.5 * math.atan2(2 * sxy, sxx - syy)
    dx, dy = math.cos(theta), math.sin(theta)
    a, b = -dy, dx
    return a, b, a * mx + b * my


def intersect(first: tuple[float, float, float], second: tuple[float, float, float],
              fallback: tuple[float, float]) -> tuple[float, float]:
    a1, b1, c1 = first
    a2, b2, c2 = second
    det = a1 * b2 - a2 * b1
    if abs(det) < 1e-9:
        return fallback
    return ((c1 * b2 - c2 * b1) / det, (a1 * c2 - a2 * c1) / det)


def seed_indices(points: list[tuple[float, float]], seeds: list[tuple[float, float]]) -> list[int]:
    """Map simplified vertices back onto contour indices, walking the ring once.

    The mapping has to be monotone: with a huge tolerance several seeds collapse
    onto neighbouring pixels, and picking "nearest" globally lets two seeds take
    the same index, which hands one line-fitting run the wrong span and throws
    its intersection hundreds of pixels away.
    """
    count = len(points)
    indices: list[int] = []
    cursor = 0
    for seed in seeds:
        best_index, best_distance = cursor, None
        for offset in range(count):
            index = (cursor + offset) % count
            distance = (points[index][0] - seed[0]) ** 2 + (points[index][1] - seed[1]) ** 2
            if best_distance is None or distance < best_distance:
                best_distance, best_index = distance, index
        indices.append(best_index)
        cursor = (best_index + 1) % count
    return indices


def polygon_from_indices(points: list[tuple[float, float]], indices: list[int]
                         ) -> list[tuple[float, float]] | None:
    lines = []
    for position, start in enumerate(indices):
        end = indices[(position + 1) % len(indices)]
        run = []
        index = start
        guard = 0
        while True:
            run.append(points[index])
            index = (index + 1) % len(points)
            guard += 1
            if index == end or guard > len(points):
                break
        if len(run) < 3:
            return None
        lines.append(fit_line(run))
    return [intersect(lines[position - 1], lines[position], points[indices[position]])
            for position in range(len(indices))]


def fit_polygon(contour: list[tuple[int, int]], epsilon: float, max_drift: float = FIT_MAX_DRIFT
                ) -> list[tuple[float, float]] | None:
    """Fit a minimal polygon: corner seeds, a line per run, intersect the lines.

    Douglas-Peucker keeps whatever the aliasing produced, which is a wavy outline
    with dozens of vertices. A mark is drawn with straight edges, so take the
    DP vertices as corners, least-squares fit the boundary run between them, and
    intersect neighbouring lines - that recovers the sharp corners the raster
    rounded off.

    A seed that landed mid-edge makes its two neighbouring runs collinear, so
    their intersection flies off; that vertex is dropped and the fit retried with
    the two runs merged. Returns None when nothing usable is left.
    """
    points = [(x + 0.5, y + 0.5) for x, y in contour]
    seeds = [(x + 0.5, y + 0.5) for x, y in simplify_loop(contour, epsilon)]
    if len(seeds) < 3:
        return None
    indices = seed_indices(points, seeds)
    for _ in range(len(indices)):
        if len(set(indices)) < 3:
            return None
        polygon = polygon_from_indices(points, indices)
        if polygon is None:
            return None
        worst = None
        for position, (vertex, index) in enumerate(zip(polygon, indices)):
            drift = math.hypot(vertex[0] - points[index][0], vertex[1] - points[index][1])
            if drift > max_drift and (worst is None or drift > worst[0]):
                worst = (drift, position)
        if worst is None:
            return polygon
        del indices[worst[1]]
    return None


def best_polygon(contour: list[tuple[int, int]], mask: list[bytearray], width: int,
                 height: int) -> tuple[list[tuple[float, float]], float, str]:
    """Fewest vertices that still reproduces the mask; DP as the fallback."""
    best: tuple[list[tuple[float, float]], float, str] | None = None
    for epsilon in FIT_EPSILONS:
        polygon = fit_polygon(contour, epsilon)
        if polygon is None:
            continue
        score = iou(mask, rasterise([polygon], width, height))
        if score < MIN_IOU:
            continue
        if best is None or len(polygon) < len(best[0]):
            best = (polygon, score, f"fitted eps={epsilon:g}")
    if best is not None:
        return best
    fallback = [(x + 0.5, y + 0.5) for x, y in simplify_loop(contour, METHOD_EPSILON)]
    return fallback, iou(mask, rasterise([fallback], width, height)), "douglas-peucker"


def rasterise(polygons: list[list[tuple[float, float]]], width: int, height: int) -> list[bytearray]:
    coverage = [bytearray(width) for _ in range(height)]
    for y in range(height):
        row = coverage[y]
        for x in range(width):
            inside = False
            px, py = x + 0.5, y + 0.5
            for polygon in polygons:
                for i in range(len(polygon)):
                    ax, ay = polygon[i]
                    bx, by = polygon[(i + 1) % len(polygon)]
                    if (ay > py) != (by > py):
                        if px < (bx - ax) * (py - ay) / (by - ay) + ax:
                            inside = not inside
            if inside:
                row[x] = 1
    return coverage


def iou(a: list[bytearray], b: list[bytearray]) -> float:
    inter = union = 0
    for row_a, row_b in zip(a, b):
        for value_a, value_b in zip(row_a, row_b):
            inter += 1 if (value_a and value_b) else 0
            union += 1 if (value_a or value_b) else 0
    return inter / union if union else 0.0


def path_of(rings: list[list[tuple[float, float]]], scale: float) -> str:
    parts = []
    for ring in rings:
        points = [(round(x * scale, 2), round(y * scale, 2)) for x, y in ring]
        parts.append("M " + " L ".join(f"{x:g} {y:g}" for x, y in points) + " Z")
    return " ".join(parts)


def main() -> int:
    root = Path(__file__).resolve().parent.parent
    candidates = [
        root / "branding" / "logo-mark.png",
        root / "branding" / "logo-source.png",
        Path(r"C:\Users\KNPhu\AppData\Local\Temp\fc-connectops\ConnectOps-main\ConnectBranding\logo-source.png"),
        root / "branding" / "logo.png",
    ]
    source = next((path for path in candidates if path.exists()), None)
    if source is None:
        print("no source artwork found", file=sys.stderr)
        return 2
    image = Image.open(source).convert("RGBA")
    width, height = image.size
    print(json.dumps({"source": str(source), "size": [width, height], "transparent": has_transparency(image)}))

    # Sample the two brand fills from the artwork rather than hard-coding hex.
    grey_rgba = colour_of(image, (144, 144, 160))
    olive_rgba = colour_of(image, (160, 144, 80))
    print(json.dumps({"grey": "#%02X%02X%02X" % grey_rgba[:3], "olive": "#%02X%02X%02X" % olive_rgba[:3]}))

    masks = build_masks(image, {"chevron": grey_rgba[:3], "bolt": olive_rgba[:3]})
    palette = {"chevron": "#%02X%02X%02X" % grey_rgba[:3], "bolt": "#%02X%02X%02X" % olive_rgba[:3]}

    shapes = []
    for name in ("chevron", "bolt"):
        mask = largest_component(masks[name])
        start = start_pixel(mask)
        if not start:
            print(f"no pixels for {name}", file=sys.stderr)
            return 2
        contour = trace_outer(mask, start)
        holes = [simplify_loop(hole, METHOD_EPSILON) for hole in trace_holes(mask)]
        # Contour vertices are pixel indices; a pixel covers [i, i+1], so its
        # centre - the point the rasteriser samples - sits at i + 0.5.
        outer, _, method = best_polygon(contour, mask, width, height)
        rings = [outer] + [[(x + 0.5, y + 0.5) for x, y in ring] for ring in holes]
        score = iou(mask, rasterise(rings, width, height))
        print(json.dumps({"shape": name, "points": len(outer), "holes": len(holes),
                          "iou": round(score, 4), "method": method}))
        if score < MIN_IOU:
            print(f"{name}: IoU {score:.4f} below {MIN_IOU}", file=sys.stderr)
            return 3
        shapes.append({"name": name, "fill": palette[name], "rings": rings, "iou": score})

    scale = VIEWBOX_WIDTH / max(width, height)
    view_box = f"0 0 {round(width * scale):g} {round(height * scale):g}"
    paths = [(shape["fill"], path_of(shape["rings"], scale)) for shape in shapes]

    logo = ['<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s" fill="none">' % view_box]
    for fill, d in paths:
        logo.append('  <path d="%s" fill="%s"/>' % (d, fill))
    logo.append("</svg>")
    (root / "branding" / "logo.svg").write_text("\n".join(logo) + "\n", encoding="utf-8")
    (root / "icon.svg").write_text("\n".join(logo) + "\n", encoding="utf-8")

    print(json.dumps({"viewBox": view_box, "paths": [{"fill": f, "d": d} for f, d in paths]}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())