"""导出层：把规范记录写成两份产物。

* ``data/processed/rents.csv``：给人看 / 给 Excel 看 / 给后续分析用；
* ``web/assets/data/rents.js``：给网页用的紧凑数组，双击 index.html 也能读（无需后端）。
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path
from typing import Any

import pandas as pd

from . import config


def write_csv(rows: list[dict[str, Any]], path: Path) -> None:
    """写出按 :data:`config.CSV_COLUMNS` 排序的 CSV（带 BOM，Excel 直接打开不乱码）。"""
    path.parent.mkdir(parents=True, exist_ok=True)
    frame = pd.DataFrame(rows).reindex(columns=config.CSV_COLUMNS)
    frame["near_metro"] = frame["near_metro"].map({True: "是", False: "否"})
    frame["has_elevator"] = frame["has_elevator"].map({True: "是", False: "否"})
    frame["has_private_bath"] = frame["has_private_bath"].map({True: "是", False: "否"})
    frame.to_csv(path, index=False, encoding="utf-8-sig")


def write_web_data(rows: list[dict[str, Any]], report: dict[str, Any], path: Path) -> int:
    """写出网页数据文件，返回文件字节数。

    记录用定长数组而不是对象，能把体积压到原来的 1/3 左右；
    字符串字段统一走字典下标，图表里再做反查。
    """
    dicts = {
        "district": config.DISTRICTS,
        "rentType": config.RENT_TYPES,
        "orientation": config.ORIENTATIONS,
        "floorLevel": config.FLOOR_LEVELS,
        "plate": sorted({row["plate"] for row in rows}),
        "metroLine": sorted({row["metro_line"] for row in rows if row["metro_line"]}),
        "metroStation": sorted({row["metro_station"] for row in rows if row["metro_station"]}),
    }
    index = {key: {value: i for i, value in enumerate(values)} for key, values in dicts.items()}

    records = []
    for row in rows:
        flags = 0
        for name, bit in config.FLAG_BITS.items():
            if row.get(name):
                flags |= bit
        records.append([
            index["district"][row["district"]],
            index["plate"][row["plate"]],
            index["rentType"][row["rent_type"]],
            int(row["rooms"]),
            int(row["halls"]),
            int(row["baths"]),
            round(float(row["area_m2"]), 1),
            int(row["rent_monthly"]),
            round(float(row["unit_price"]), 1),
            index["orientation"][row["orientation"]],
            index["floorLevel"][row["floor_level"]],
            int(row["total_floors"]),
            index["metroLine"][row["metro_line"]] if row["metro_line"] in index["metroLine"] else -1,
            index["metroStation"][row["metro_station"]] if row["metro_station"] in index["metroStation"] else -1,
            int(row["metro_distance_m"]),
            flags,
            row["title"],
        ])

    payload = {
        "meta": {
            "generatedAt": datetime.now().strftime("%Y-%m-%d %H:%M"),
            "count": len(records),
            "fields": config.WEB_RECORD_FIELDS,
            "flags": config.FLAG_BITS,
            "sourceRows": report.get("source_rows"),
            "rentStats": report.get("rent_stats"),
        },
        "dicts": dicts,
        "records": records,
    }

    path.parent.mkdir(parents=True, exist_ok=True)
    body = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    text = (
        "/* 本文件由 `python -m pipeline.build` 自动生成，请勿手工编辑。\n"
        " * 字段顺序见 pipeline/config.py 的 WEB_RECORD_FIELDS。\n"
        f" * 记录数：{len(records)}，生成时间：{payload['meta']['generatedAt']}\n"
        " */\n"
        f"window.RENT_DATA = {body};\n"
    )
    path.write_text(text, encoding="utf-8")
    return len(text.encode("utf-8"))
