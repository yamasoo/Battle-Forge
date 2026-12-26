#!/usr/bin/env python3
"""Local-only LOGH3 SP (v.1.4.0) -> Battle-Forge normalized JSON importer.

Reads a user's local LOGH3 directory (data/*.json, art/interface-themes.json,
original/ADMIRAL.DTX) and writes normalized JSON to `local/logh3/pack.json`
(gitignored, never committed or included in public releases).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import struct
import sys
from pathlib import Path
from typing import Any

SHIP_KIND_META = [
    ("B", "戰艦"),
    ("H", "高速戰艦"),
    ("C", "巡航艦"),
    ("A", "航空母艦"),
    ("D", "驅逐艦"),
    ("T", "運補艦"),
    ("E", "修護艦"),
    ("P", "偵察艦"),
]


def load_json(path: Path) -> Any:
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def decode_cmp_map(raw: bytes, expected_len: int = 128 * 102) -> bytes:
    """Decode a LOGH3 original/MAP<nn>.CMP tactical terrain file.

    Format (verified 32/32 against battle-terrain.json rally_points):
      - byte >= 0x80: literal tile id (byte & 0x7F), length 1
      - byte <  0x80: RLE run of tile id `byte`, repeated `next_byte` times
    """
    out = bytearray()
    i = 0
    n = len(raw)
    while i < n:
        b = raw[i]
        i += 1
        if b & 0x80:
            out.append(b & 0x7F)
        else:
            if i >= n:
                raise ValueError("Truncated RLE pair in CMP stream")
            cnt = raw[i]
            i += 1
            out.extend([b] * cnt)
    if len(out) != expected_len:
        raise ValueError(f"Expected {expected_len} decoded tiles, got {len(out)}")
    return bytes(out)


def encode_rle_pairs(tiles: bytes) -> list[int]:
    """Encode a flat tile buffer into compact [tileId, count, ...] pairs."""
    if not tiles:
        return []
    rle: list[int] = []
    cur = tiles[0]
    run = 1
    for b in tiles[1:]:
        if b == cur:
            run += 1
        else:
            rle.extend((cur, run))
            cur = b
            run = 1
    rle.extend((cur, run))
    return rle


def parse_tactical_maps(orig_dir: Path, data_dir: Path) -> dict[str, Any]:
    terrain_raw = load_json(data_dir / "battle-terrain.json")
    block_mask = [int(x) for x in terrain_raw.get("block_mask", [0] * 128)]
    if len(block_mask) < 256:
        block_mask.extend([0] * (256 - len(block_mask)))
    rally_tile = int(terrain_raw.get("rally_tile", 1))

    regions: list[dict[str, Any]] = []
    for rid in range(32):
        cmp_path = orig_dir / f"MAP{rid:02d}.CMP"
        if not cmp_path.exists():
            continue
        decoded = decode_cmp_map(cmp_path.read_bytes())
        rally_pts = [
            [(idx % 128) * 16, (idx // 128) * 20]
            for idx, v in enumerate(decoded)
            if v == rally_tile
        ]
        regions.append(
            {
                "regionId": rid,
                "cols": 128,
                "rows": 102,
                "rle": encode_rle_pairs(decoded),
                "rallyPoints": rally_pts,
            }
        )
    return {
        "blockMask": block_mask,
        "regions": regions,
    }


def parse_admirals(orig_dir: Path, data_dir: Path, filename: str = "ADMIRAL.DTX") -> list[dict[str, Any]]:
    keireki = load_json(data_dir / "keireki.json")
    flagships_raw = load_json(data_dir / "flagships.json")
    adm_bytes = (orig_dir / filename).read_bytes()

    if len(adm_bytes) != 82 * 28:
        raise ValueError(f"Expected {filename} to be 2296 bytes, got {len(adm_bytes)}")

    flagship_map: dict[tuple[int, int], str] = {}
    for faction_idx, table in enumerate(flagships_raw.get("tables", [])):
        for entry in table:
            flagship_map[(faction_idx, int(entry["slot"]))] = entry["text"]

    records = keireki.get("records", [])
    admirals: list[dict[str, Any]] = []
    for i in range(82):
        rec = adm_bytes[i * 28 : (i + 1) * 28]
        faction = 0 if i < 40 else 1
        local_slot = i if faction == 0 else i - 40
        bio_rec = records[i] if i < len(records) else {}
        bio_lines = bio_rec.get("lines") or bio_rec.get("text") or ""
        if isinstance(bio_lines, list):
            bio_text = "\n".join(str(x) for x in bio_lines)
        else:
            bio_text = str(bio_lines)

        admirals.append(
            {
                "id": i,
                "faction": faction,
                "name": bio_rec.get("name", f"Admiral {i}"),
                "bio": bio_text,
                "flagship": flagship_map.get((faction, local_slot)),
                "alive": rec[0] != 0,
                "fleetSlot": rec[7],
                "statusFlags": rec[9],
                "regionId": rec[10],
                "stats": {
                    "leadership": rec[11],
                    "movement": rec[12],
                    "turning": rec[13],
                    "administration": rec[14],
                    "beam": rec[15],
                    "missile": rec[16],
                    "fighter": rec[17],
                    "defense": rec[18],
                    "occupation": rec[19],
                    "operation": rec[23],
                },
            }
        )
    return admirals


def parse_planets(orig_dir: Path, filename: str = "PLADAT.DAT") -> list[dict[str, Any]]:
    pladat = (orig_dir / "PLADAT.DAT").read_bytes()
    counts = struct.unpack_from("<32H", pladat, 0)
    raw = (orig_dir / filename).read_bytes()
    body = raw[64:] if filename == "PLADAT.DAT" else raw

    planets: list[dict[str, Any]] = []
    idx = 0
    for region_id, count in enumerate(counts):
        for _ in range(count):
            rec = body[idx * 82 : (idx + 1) * 82]
            name = rec[:16].split(b"\x00")[0].decode("cp950", errors="replace").strip()
            owner = int(rec[0x11]) if rec[0x11] in (0, 1, 2) else 2
            is_fortress = rec[0x12] != 0
            defence, max_defence, growth_rate = struct.unpack_from("<3H", rec, 0x14)
            economy = struct.unpack_from("<I", rec, 0x1A)[0]
            recovery_rate = struct.unpack_from("<H", rec, 0x1E)[0]
            missiles, fighters = struct.unpack_from("<2I", rec, 0x3C)
            px, py = struct.unpack_from("<2H", rec, 0x46)
            planets.append(
                {
                    "id": idx,
                    "regionId": region_id,
                    "name": name or f"Planet {idx}",
                    "owner": owner,
                    "isFortress": is_fortress,
                    "defence": int(defence),
                    "maxDefence": int(max_defence),
                    "economy": int(economy),
                    "growthRate": int(growth_rate),
                    "recoveryRate": int(recovery_rate),
                    "missiles": int(missiles),
                    "fighters": int(fighters),
                    "x": int(px) if px > 0 else 1024,
                    "y": int(py) if py > 0 else 1020,
                }
            )
            idx += 1
    return planets


def parse_scenario_fleets(
    orig_dir: Path, ext: str, admirals: list[dict[str, Any]]
) -> list[dict[str, Any]]:
    """Parse initial strategic fleet deployments from original/FLEET.<ext> & SHIP.<ext>.

    Verified binary layout:
      FLEET.<ext> = 32 x 122 bytes (slots 0..15 Empire, 16..31 Alliance)
        +0x04 admiralId (u8, >=82 or 0xFF = empty slot)
        +0x05 adjutantId (u8, 0xFF = none)
        +0x06 regionId (u8, 0..31)
        +0x07 destinationRegionId (u8, active march when +0x08 in (0, 1) and <32)
        +0x08 status/order byte (0/1 = moving, 5 = stationed)
        +0x0E squadronCount (u8, 0..10)
        +0x10..+0x37 10 x 4B entries: [shipIndex: u16, shipKind: u8, slotIndex: u8]
        +0x3C morale (u8, 0..100)
        +0x48 formationIndex (u8, 0..7)
      SHIP.<ext> = 352 x 78 bytes
        +0x04 shipKind (u8, 0..7)
        +0x08 currentShips (u16)
    """
    fleet_path = orig_dir / f"FLEET.{ext}"
    ship_path = orig_dir / f"SHIP.{ext}"
    if not (fleet_path.exists() and ship_path.exists()):
        return []

    fl_bytes = fleet_path.read_bytes()
    sh_bytes = ship_path.read_bytes()
    adm_by_id = {int(a["id"]): a for a in admirals}

    fleets: list[dict[str, Any]] = []
    for fidx in range(min(32, len(fl_bytes) // 122)):
        rec = fl_bytes[fidx * 122 : (fidx + 1) * 122]
        adm_id = rec[4]
        if adm_id >= 82:
            continue
        adj_id = rec[5] if rec[5] < 82 and rec[5] != adm_id else None
        faction = 0 if fidx < 16 else 1
        region_id = rec[6] if rec[6] < 32 else (0 if faction == 0 else 31)
        status_byte = rec[8]
        raw_dst = rec[7]
        dest_region = (
            int(raw_dst)
            if status_byte in (0, 1) and raw_dst < 32 and raw_dst != region_id
            else None
        )
        nsq = min(10, rec[14])
        morale = max(10, min(100, int(rec[0x3C])))
        formation_idx = int(rec[0x48]) if rec[0x48] < 8 else (1 if faction == 0 else 2)

        ships_by_kind = [0, 0, 0, 0, 0, 0, 0]
        for j in range(nsq):
            sidx = struct.unpack_from("<H", rec, 16 + j * 4)[0]
            if sidx < len(sh_bytes) // 78:
                srec = sh_bytes[sidx * 78 : (sidx + 1) * 78]
                sk = srec[4]
                cnt = struct.unpack_from("<H", srec, 8)[0]
                if sk < 7:
                    ships_by_kind[sk] += int(cnt)

        if sum(ships_by_kind) <= 0:
            continue

        adm_name = adm_by_id.get(adm_id, {}).get("name", f"提督{adm_id}")
        fleets.append(
            {
                "id": f"{'emp' if faction == 0 else 'all'}_{ext.lower()}_s{fidx}",
                "name": f"{adm_name}艦隊",
                "faction": faction,
                "admiralId": int(adm_id),
                "adjutantId": int(adj_id) if adj_id is not None else None,
                "regionId": int(region_id),
                "destinationRegionId": dest_region,
                "formationIndex": formation_idx,
                "morale": morale,
                "shipsByKind": ships_by_kind,
            }
        )
    return fleets


def parse_historical_scenarios(orig_dir: Path, data_dir: Path) -> list[dict[str, Any]]:
    sidx = (orig_dir / "SAVEDATA.IDX").read_bytes()
    specs = [
        ("dt8", 8, "DT8", 796, 10),
        ("dt9", 9, "DT9", 798, 11),
        ("dta", 10, "DTA", 799, 3),
    ]
    out: list[dict[str, Any]] = []
    for sid, slot_idx, ext, year, month in specs:
        work_path = orig_dir / f"WORK.{ext}"
        adm_path = orig_dir / f"ADMIRAL.{ext}"
        pl_path = orig_dir / f"PLANET.{ext}"
        if not (work_path.exists() and adm_path.exists() and pl_path.exists()):
            continue

        idx_rec = sidx[slot_idx * 48 : (slot_idx + 1) * 48]
        title = idx_rec[20:].split(b"\x00")[0].decode("cp950", errors="replace").strip()
        work = work_path.read_bytes()
        turn = struct.unpack_from("<H", work, 4)[0]
        mil_emp = struct.unpack_from("<I", work, 0x3E)[0]
        mil_all = struct.unpack_from("<I", work, 0x42)[0]
        tax_emp = struct.unpack_from("<I", work, 0x56)[0]
        tax_all = struct.unpack_from("<I", work, 0x5A)[0]
        phezzan_occurred = work[0x34] != 0

        planets = parse_planets(orig_dir, f"PLANET.{ext}")
        region_owners = [2] * 32
        for p in planets:
            rid = p["regionId"]
            if region_owners[rid] == 2 and p["owner"] in (0, 1):
                region_owners[rid] = p["owner"]

        admirals = parse_admirals(orig_dir, data_dir, f"ADMIRAL.{ext}")
        fleets = parse_scenario_fleets(orig_dir, ext, admirals)

        out.append(
            {
                "id": sid,
                "name": title or f"Scenario {ext}",
                "year": year,
                "month": month,
                "turn": int(turn),
                "treasury": [int(mil_emp), int(mil_all or mil_emp)],
                "lastTaxTotal": [int(tax_emp), int(tax_all or tax_emp)],
                "phezzanOccurred": phezzan_occurred,
                "regionOwners": region_owners,
                "admirals": admirals,
                "planets": planets,
                "fleets": fleets,
            }
        )
    return out


def build_pack(source_dir: Path) -> dict[str, Any]:
    data_dir = source_dir / "data"
    orig_dir = source_dir / "original"
    art_dir = source_dir / "art"

    star_graph = load_json(data_dir / "star-graph.json")
    entry_points_raw = load_json(data_dir / "battle-entry-points.json")
    ai_routes_raw = load_json(data_dir / "ai-advance-routes.json")
    formation_slots_raw = load_json(data_dir / "battle-formation-slots.json")
    fleet_editor = load_json(data_dir / "fleet-editor.json")
    comp_templates = load_json(data_dir / "fleet-composition-templates.json")
    ship_kind_table = load_json(data_dir / "ship-kind-table.json")
    strength_weights = load_json(data_dir / "ship-strength-weights.json")["weights"]
    month_796 = load_json(data_dir / "month-rollover-796-01.json")
    region_ships = load_json(data_dir / "region-ships-796-01.json")
    growth_table = load_json(data_dir / "growth-table.json")

    region_names: dict[str, str] = ai_routes_raw.get("names", {})
    nodes = [
        {"id": i, "name": region_names.get(str(i), f"Region {i}")}
        for i in range(int(star_graph["regions"]))
    ]

    entry_points: dict[str, list[dict[str, Any]]] = {}
    for r in entry_points_raw.get("regions", []):
        rid = str(r["region"])
        entry_points[rid] = [
            {
                "fromNodeId": int(e["from"]),
                "col": int(e["col"]),
                "row": int(e["row"]),
                "x": int(e["x"]),
                "y": int(e["y"]),
            }
            for e in r.get("entries", [])
        ]

    # Ship kinds per faction (2 x 8)
    ship_kinds_by_faction: list[list[dict[str, Any]]] = []
    for f_entry in ship_kind_table["factions"]:
        kinds_out = []
        for k_entry in f_entry["kinds"]:
            k = int(k_entry["kind"])
            code, name = SHIP_KIND_META[k]
            kinds_out.append(
                {
                    "kind": k,
                    "code": code,
                    "name": name,
                    "fullShips": int(k_entry["full_ships"]),
                    "semiMajor": int(k_entry["semi_major"]),
                    "semiMinor": int(k_entry["semi_minor"]),
                    "eccentricity": float(k_entry["eccentricity"]),
                    "semiLatusRectum": int(k_entry["semi_latus_rectum"]),
                    "strengthWeight": int(strength_weights[k]),
                }
            )
        ship_kinds_by_faction.append(kinds_out)

    # 8 formations from fleet-editor.json
    fm_names = [item["text"] for item in fleet_editor["formation_menu"]["items"]]
    fm_templates = fleet_editor.get("templates", {}).get("rows", [])
    formations = []
    for idx, tpl in enumerate(fm_templates):
        formations.append(
            {
                "index": idx,
                "name": fm_names[idx] if idx < len(fm_names) else f"Formation {idx}",
                "pairs": [[int(p[0]), int(p[1])] for p in tpl.get("pairs", [])],
            }
        )

    # 16 composition templates
    compositions = [
        {
            "key": int(k["key"]),
            "slots": [
                {"shipKind": int(s["slot2"]), "slotIndex": int(s["slot3"])}
                for s in k.get("slots", [])
            ],
        }
        for k in comp_templates.get("keys", [])
    ]

    # Regions 796/01 initial snapshot
    ships_by_region = {int(r["region"]): r for r in region_ships.get("regions", [])}
    regions_796 = []
    for r in month_796.get("regions", []):
        idx = int(r["index"])
        sh = ships_by_region.get(idx, {})
        regions_796.append(
            {
                "index": idx,
                "name": region_names.get(str(idx), f"Region {idx}"),
                "owner": int(r["owner"]),
                "economy": int(r["economy_796_01"]),
                "growthPerMille": int(r["growth_per_mille"]),
                "taxPerMille": int(r["tax_per_mille"]),
                "unrest": int(r["unrest_796_01"]),
                "defence": int(r["defence"]),
                "morale": int(r["morale_796_01"]),
                "ships": [
                    [int(x) for x in sh.get("empire", [0] * 7)],
                    [int(x) for x in sh.get("alliance", [0] * 7)],
                ],
            }
        )

    # AI advance routes (12 posture states per faction)
    routes_dict = ai_routes_raw.get("routes", {})
    route_keys = list(routes_dict.keys())
    emp_key = next((k for k in route_keys if "帝國" in k), route_keys[0])
    all_key = next((k for k in route_keys if "同盟" in k), route_keys[1])

    def norm_routes(items: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return [
            {
                "stateCode": int(it["n"]),
                "description": str(it.get("state", "")),
                "routes": [[int(rid) for rid in lst.get("regions", [])] for lst in it.get("lists", [])],
            }
            for it in items
        ]

    # Faction themes (token values only, no copyrighted images)
    themes_out = None
    themes_path = art_dir / "interface-themes.json"
    if themes_path.exists():
        raw_themes = load_json(themes_path).get("themes", {})
        if "empire" in raw_themes and "alliance" in raw_themes:
            themes_out = {}
            for tid in ("empire", "alliance"):
                t = raw_themes[tid]
                themes_out[tid] = {
                    "id": tid,
                    "name": t["name"],
                    "surface": t["surface"],
                    "button": t["button"],
                    "metal": t["metal"],
                    "white": t["white"],
                    "selected": t["selected"],
                    "primary": t["primary"],
                    "mapVoid": t["map_void"],
                    "mapRoute": t["map_route"],
                    "mapBorder": t["map_border"],
                    "mapStates": list(t["map_states"]),
                }

    pack = {
        "schemaVersion": 1,
        "mode": "turn_based",
        "strategicGraph": {
            "nodes": nodes,
            "adjacency": star_graph["adjacency"],
            "entryPoints": entry_points,
        },
        "formationSlots": {
            "centreIndex": int(formation_slots_raw["centre"]),
            "slots": [
                {"index": int(s["index"]), "x": int(s["x"]), "y": int(s["y"])}
                for s in formation_slots_raw["slots"]
            ],
        },
        "formations": formations,
        "compositionTemplates": compositions,
        "shipKinds": ship_kinds_by_faction,
        "strengthWeights": [int(w) for w in strength_weights],
        "mobilityTable": [int(x) for x in fleet_editor["mobility"]["table"]],
        "substituteOrders": [
            [int(x) for x in k["order"]] for k in fleet_editor["substitute"]["kinds"]
        ],
        "admirals": parse_admirals(orig_dir, data_dir),
        "regions796": regions_796,
        "planets796": parse_planets(orig_dir, "PLADAT.DAT"),
        "scenarios": parse_historical_scenarios(orig_dir, data_dir),
        "tacticalMaps": parse_tactical_maps(orig_dir, data_dir),
        "growthTable": [
            {
                "threshold": int(row["threshold"]),
                "ratePerMille": int(row["rate_per_mille"]),
            }
            for row in growth_table["rows"]
        ],
        "advanceRoutes": {
            "empire": norm_routes(routes_dict[emp_key]),
            "alliance": norm_routes(routes_dict[all_key]),
        },
        "themes": themes_out,
        "assets": [
            {
                "id": "original_admiral_dtx",
                "kind": "original_data",
                "path": "original/ADMIRAL.DTX",
                "sha256": sha256_file(orig_dir / "ADMIRAL.DTX"),
                "localOnly": True,
            }
        ],
    }
    return pack


def count_undirected_edges(adj: list[list[int]]) -> int:
    seen = set()
    for u, nbrs in enumerate(adj):
        for v in nbrs:
            if u != v:
                seen.add((min(u, v), max(u, v)))
    return len(seen)


def main() -> int:
    parser = argparse.ArgumentParser(description="Import local LOGH3 data into Battle-Forge local/logh3/")
    parser.add_argument("--source", required=True, help="Path to LOGH3-v.1.4.0 directory")
    parser.add_argument(
        "--out",
        default=str(Path(__file__).resolve().parent.parent / "local" / "logh3" / "pack.json"),
        help="Output JSON path (default: local/logh3/pack.json)",
    )
    args = parser.parse_args()

    source_dir = Path(args.source)
    out_path = Path(args.out)
    pack = build_pack(source_dir)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with out_path.open("w", encoding="utf-8") as f:
        json.dump(pack, f, ensure_ascii=False, indent=2)

    edges = count_undirected_edges(pack["strategicGraph"]["adjacency"])
    print(
        f"Imported LOGH3 pack -> {out_path}\n"
        f"  regions={len(pack['strategicGraph']['nodes'])}, edges={edges}, "
        f"admirals={len(pack['admirals'])}, planets={len(pack['planets796'])}, "
        f"scenarios={len(pack['scenarios'])}, tacticalMaps={len(pack['tacticalMaps']['regions'])}, shipKinds={len(pack['shipKinds'][0])}, "
        f"slots={len(pack['formationSlots']['slots'])}, formations={len(pack['formations'])}, "
        f"compositions={len(pack['compositionTemplates'])}, aiStates={len(pack['advanceRoutes']['empire'])}"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
