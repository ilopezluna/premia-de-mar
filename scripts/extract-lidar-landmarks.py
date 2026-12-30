#!/usr/bin/env python3
"""
Extract 50cm-resolution real 3D building surfaces for Premià de Mar's iconic landmarks
directly from official ICGC 3rd-coverage Territorial LiDAR (.laz) point clouds.
Zero synthetic geometry: every roof slope, dome, bell tower, and chimney comes straight
from classified ICGC laser points clipped to real Catastro building footprints.
"""

import json
import math
import sys
from pathlib import Path

import laspy
import numpy as np

CENTER_LAT = 41.4912
CENTER_LON = 2.3578
COS_LAT = math.cos(math.radians(CENTER_LAT))
M_PER_DEG = 111320.0


def lat_lon_to_utm31n(lat_deg: float, lon_deg: float):
    a = 6378137.0
    f = 1.0 / 298.257222101
    k0 = 0.9996
    e2 = 2 * f - f * f
    ep2 = e2 / (1 - e2)
    lat = math.radians(lat_deg)
    lon = math.radians(lon_deg)
    lon0 = math.radians(3.0)
    sin_l = math.sin(lat)
    cos_l = math.cos(lat)
    tan_l = math.tan(lat)
    N = a / math.sqrt(1 - e2 * sin_l * sin_l)
    T = tan_l * tan_l
    C = ep2 * cos_l * cos_l
    A = (lon - lon0) * cos_l
    M = a * (
        (1 - e2 / 4 - 3 * e2**2 / 64 - 5 * e2**3 / 256) * lat
        - (3 * e2 / 8 + 3 * e2**2 / 32 + 45 * e2**3 / 1024) * math.sin(2 * lat)
        + (15 * e2**2 / 256 + 45 * e2**3 / 1024) * math.sin(4 * lat)
        - (35 * e2**3 / 3072) * math.sin(6 * lat)
    )
    x = 500000.0 + k0 * N * (
        A
        + (1 - T + C) * A**3 / 6
        + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A**5 / 120
    )
    y = k0 * (
        M
        + N
        * tan_l
        * (
            A * A / 2
            + (5 - T + 9 * C + 4 * C * C) * A**4 / 24
            + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A**6 / 720
        )
    )
    return x, y


def local_to_utm31n(lx: float, lz: float):
    lat = CENTER_LAT - lz / M_PER_DEG
    lon = CENTER_LON + lx / (M_PER_DEG * COS_LAT)
    return lat_lon_to_utm31n(lat, lon)


def point_in_poly(px: np.ndarray, py: np.ndarray, ring):
    inside = np.zeros(px.shape, dtype=bool)
    n = len(ring)
    j = n - 1
    for i in range(n):
        xi, yi = ring[i]
        xj, yj = ring[j]
        cond = ((yi > py) != (yj > py)) & (px < (xj - xi) * (py - yi) / (yj - yi + 1e-12) + xi)
        inside ^= cond
        j = i
    return inside


def dilate_mask(mask: np.ndarray, radius_cells: int) -> np.ndarray:
    out = mask.copy()
    rows, cols = mask.shape
    for dr in range(-radius_cells, radius_cells + 1):
        for dc in range(-radius_cells, radius_cells + 1):
            if dr * dr + dc * dc > radius_cells * radius_cells:
                continue
            r0 = max(0, dr)
            r1 = min(rows, rows + dr)
            c0 = max(0, dc)
            c1 = min(cols, cols + dc)
            out[r0:r1, c0:c1] |= mask[r0 - dr : r1 - dr, c0 - dc : c1 - dc]
    return out


def extract_landmark_grid(las, buildings, indices, cell_size=0.5, pad_m=1.5):
    rings_local = [buildings[i]["p"] for i in indices]
    all_lx = [p[0] for r in rings_local for p in r]
    all_lz = [p[1] for r in rings_local for p in r]

    min_lx = math.floor((min(all_lx) - pad_m) / cell_size) * cell_size
    max_lx = math.ceil((max(all_lx) + pad_m) / cell_size) * cell_size
    min_lz = math.floor((min(all_lz) - pad_m) / cell_size) * cell_size
    max_lz = math.ceil((max(all_lz) + pad_m) / cell_size) * cell_size

    cols = int(round((max_lx - min_lx) / cell_size))
    rows = int(round((max_lz - min_lz) / cell_size))

    # Build grid cell centers in local coords -> UTM 31N
    cx_local = min_lx + (np.arange(cols) + 0.5) * cell_size
    cz_local = min_lz + (np.arange(rows) + 0.5) * cell_size
    gx, gz = np.meshgrid(cx_local, cz_local)

    # Footprint mask = union of real Catastro polygons dilated slightly for eaves/spires
    footprint = np.zeros((rows, cols), dtype=bool)
    for r in rings_local:
        footprint |= point_in_poly(gx, gz, r)
    footprint = dilate_mask(footprint, int(round(1.0 / cell_size)))

    # Compute UTM bounding box with margin for ground sampling
    corners_utm = [
        local_to_utm31n(min_lx - 10, min_lz - 10),
        local_to_utm31n(max_lx + 10, max_lz + 10),
        local_to_utm31n(min_lx - 10, max_lz + 10),
        local_to_utm31n(max_lx + 10, min_lz - 10),
    ]
    ux0 = min(c[0] for c in corners_utm)
    ux1 = max(c[0] for c in corners_utm)
    uy0 = min(c[1] for c in corners_utm)
    uy1 = max(c[1] for c in corners_utm)

    mask = (las.x >= ux0) & (las.x <= ux1) & (las.y >= uy0) & (las.y <= uy1)
    x = np.array(las.x[mask])
    y = np.array(las.y[mask])
    z = np.array(las.z[mask])
    cls = np.array(las.classification[mask])

    gnd_pts = z[cls == 2]
    gnd_z = float(np.median(gnd_pts)) if len(gnd_pts) > 0 else float(np.percentile(z, 5))

    # Keep building/structure classes (6=Building, 12=Overlap, 76/77=ICGC high structures, 1=Unassigned)
    # Exclude vegetation (3,4,5) and noise (7,18)
    struct_mask = np.isin(cls, [1, 6, 12, 76, 77]) & (z > gnd_z + 1.8)
    sx = x[struct_mask]
    sy = y[struct_mask]
    sh = z[struct_mask] - gnd_z
    sr = np.array(las.red[mask])[struct_mask]
    sg = np.array(las.green[mask])[struct_mask]
    sb = np.array(las.blue[mask])[struct_mask]

    # Fast local projection via affine fit from the 4 corners
    u_origin = local_to_utm31n(min_lx, min_lz)
    u_dx = local_to_utm31n(min_lx + 10.0, min_lz)
    u_dz = local_to_utm31n(min_lx, min_lz + 10.0)
    # Solve [dx_u, dy_u] -> [dlx, dlz]
    M = np.array(
        [
            [(u_dx[0] - u_origin[0]) / 10.0, (u_dz[0] - u_origin[0]) / 10.0],
            [(u_dx[1] - u_origin[1]) / 10.0, (u_dz[1] - u_origin[1]) / 10.0],
        ]
    )
    Minv = np.linalg.inv(M)
    du = np.vstack([sx - u_origin[0], sy - u_origin[1]])
    dlocal = Minv @ du
    col_idx = np.floor(dlocal[0] / cell_size).astype(int)
    row_idx = np.floor(dlocal[1] / cell_size).astype(int)

    valid = (col_idx >= 0) & (col_idx < cols) & (row_idx >= 0) & (row_idx < rows)
    col_idx = col_idx[valid]
    row_idx = row_idx[valid]
    sh = sh[valid]
    sr = sr[valid]
    sg = sg[valid]
    sb = sb[valid]

    buckets = {}
    rgb_buckets = {}
    for r, c, h, rv, gv, bv in zip(row_idx, col_idx, sh, sr, sg, sb):
        if not footprint[r, c]:
            continue
        key = (int(r), int(c))
        buckets.setdefault(key, []).append(float(h))
        rgb_buckets.setdefault(key, []).append((int(rv >> 8), int(gv >> 8), int(bv >> 8)))

    grid = np.zeros((rows, cols), dtype=np.float32)
    rgb_grid = np.zeros((rows, cols), dtype=np.int32)
    for (r, c), vals in buckets.items():
        grid[r, c] = float(np.percentile(vals, 88))
        arr = np.array(rgb_buckets[(r, c)])
        rm, gm, bm = np.median(arr, axis=0).astype(int)
        rgb_grid[r, c] = (int(rm) << 16) | (int(gm) << 8) | int(bm)

    # 1-pass hole fill ONLY inside footprint for 1-cell laser shadows surrounded by >= 4 filled neighbors
    filled = grid.copy()
    filled_rgb = rgb_grid.copy()
    for r in range(1, rows - 1):
        for c in range(1, cols - 1):
            if grid[r, c] > 0 or not footprint[r, c]:
                continue
            nb = grid[r - 1 : r + 2, c - 1 : c + 2]
            pos = nb[nb > 0]
            if len(pos) >= 4:
                filled[r, c] = float(np.median(pos))
                nb_rgb = rgb_grid[r - 1 : r + 2, c - 1 : c + 2][nb > 0]
                rs = (nb_rgb >> 16) & 255
                gs = (nb_rgb >> 8) & 255
                bs = nb_rgb & 255
                filled_rgb[r, c] = (int(np.median(rs)) << 16) | (int(np.median(gs)) << 8) | int(np.median(bs))

    # Quantize to decimeters (integer tenths of a meter) for compact JSON
    q = np.round(filled * 10.0).astype(int)
    pos_vals = filled[filled > 0]
    return {
        "x0": round(min_lx, 2),
        "z0": round(min_lz, 2),
        "cell": cell_size,
        "cols": cols,
        "rows": rows,
        "h": q.flatten().tolist(),
        "c": filled_rgb.flatten().tolist(),
        "exclude": indices,
        "_stats": {
            "cells": int(len(pos_vals)),
            "maxH": round(float(pos_vals.max()), 1) if len(pos_vals) else 0.0,
            "gndZ": round(gnd_z, 2),
        },
    }


def main():
    scratch = Path(sys.argv[1])
    world_json = Path(sys.argv[2])
    out_json = Path(sys.argv[3])

    world = json.loads(world_json.read_text("utf-8"))
    buildings = world["buildings"]

    # Find Ajuntament civic parts near (-80, 152)
    ajunt_indices = [
        i
        for i, b in enumerate(buildings)
        if b.get("k") == "civic"
        and math.hypot(
            sum(p[0] for p in b["p"]) / len(b["p"]) - (-80.5),
            sum(p[1] for p in b["p"]) / len(b["p"]) - 152.0,
        )
        < 12
    ]

    # Tile 446593: Sant Cristòfol, Ajuntament, Can Manent, Masia Ribas
    las_446 = laspy.read(scratch / "lidar-446593.laz")
    landmarks = []

    specs_446 = [
        ("sant-cristofol", [4161, 4162, 4163, 4164, 4165]),
        ("ajuntament", ajunt_indices),
        ("can-manent", [4046, 4047, 4049]),
        ("masia-ribas", [5677, 5678, 5680, 5681, 5682, 5685, 5686]),
    ]
    for name, idxs in specs_446:
        if not idxs:
            continue
        item = extract_landmark_grid(las_446, buildings, idxs, cell_size=0.5)
        stats = item.pop("_stats")
        item["id"] = name
        landmarks.append(item)
        print(f"Extracted {name}: {item['cols']}x{item['rows']} grid, {stats}")

    # Tile 445593: Fàbrica del Gas (Museu de l'Estampació) buildings near (-416, 295)
    las_445 = laspy.read(scratch / "lidar-445593.laz")
    gas_indices = [
        i
        for i, b in enumerate(buildings)
        if math.hypot(
            sum(p[0] for p in b["p"]) / len(b["p"]) - (-414.0),
            sum(p[1] for p in b["p"]) / len(b["p"]) - 295.0,
        )
        < 28
    ]
    if gas_indices:
        item = extract_landmark_grid(las_445, buildings, gas_indices, cell_size=0.5)
        stats = item.pop("_stats")
        item["id"] = "fabrica-gas"
        landmarks.append(item)
        print(f"Extracted fabrica-gas: {item['cols']}x{item['rows']} grid, {stats}")

    out_json.write_text(json.dumps({"landmarks": landmarks}, separators=(",", ":")))
    print(f"Wrote {out_json} ({out_json.stat().st_size / 1024:.1f} KB)")


if __name__ == "__main__":
    main()
