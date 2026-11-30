"""清洗层：把原始表拼成一份可信、去重、字段规范的数据集。

原始表 ``最终整合版.xlsx`` 其实是三段数据拼在一起的：

1. **爬虫明细**（约 25,705 行）：有 ``链接`` / ``描述`` / ``区域`` / ``地址``（地铁距离）/ ``标签``；
2. **旧清洗结果**（约 2,668 行）：只有 ``类型`` / ``位置`` / ``房子大小`` / ``户型`` / ``朝向`` / ``楼层``，
   和爬虫明细是同一批房源的另一次导出，直接混进来会把房源数量翻倍；
3. **零散补充**（约 298 行）：只有 ``详细``（例如 ``2室1厅1卫-60.0㎡``），仍属于爬虫明细。

处理策略：

* 主数据只取「爬虫明细」（第 1、3 段），去重后作为全量样本；
* 旧清洗表（第 2 段）只用来补齐爬虫明细里完全没有的两个区——南沙、从化；
* 每条记录都用 ``source`` 标注来源，方便回溯，也方便以后替换成新爬虫数据。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

import pandas as pd

from . import config, parsers

#: 爬虫明细里缺失、需要用旧清洗表补齐的行政区
SUPPLEMENT_DISTRICTS = {"南沙", "从化"}

#: 距地铁站多少米以内算"近地铁"
NEAR_METRO_METERS = 800

#: 原始表里出现、但不是行政区划的字段值
_NON_DISTRICT_VALUES = {"", "广州", "广州市", config.UNKNOWN_TEXT, "未知地区"}


class DropReason:
    """剔除原因常量，报告里按这些分类统计。"""

    NO_DISTRICT = "缺少行政区"
    NO_RENT = "缺少/非法租金"
    NO_AREA = "缺少/非法面积"
    RENT_OUT_OF_RANGE = "租金超出合理范围"
    AREA_OUT_OF_RANGE = "面积超出合理范围"
    UNIT_PRICE_OUT_OF_RANGE = "单价超出合理范围"
    DUPLICATE = "重复记录"
    LEGACY_SKIPPED = "旧清洗表样本(与主数据重复,已忽略)"


@dataclass
class BuildResult:
    """清洗结果 + 过程统计。"""

    rows: list[dict[str, Any]]
    report: dict[str, Any] = field(default_factory=dict)


def load_raw(path) -> pd.DataFrame:
    """读取原始 Excel；只保留用得到的列，缺失列自动补空。"""
    frame = pd.read_excel(path)
    for column in ("城市", "标题", "区域", "链接", "描述", "地址", "标签", "租金",
                   "详细", "类型", "位置", "房子大小", "朝向", "户型", "楼层",
                   "行政区", "具体位置"):
        if column not in frame.columns:
            frame[column] = None
    return frame


def build_records(frame: pd.DataFrame) -> BuildResult:
    """把原始表转成规范记录列表，同时收集质量问题统计。"""
    dropped: dict[str, int] = {}
    crawl_records: list[dict[str, Any]] = []
    legacy_records: list[dict[str, Any]] = []

    for raw in frame.to_dict("records"):
        record, reason = _extract(raw)
        if record is None:
            dropped[reason] = dropped.get(reason, 0) + 1
            continue
        target = crawl_records if record["source"] == "crawl" else legacy_records
        target.append(record)

    kept = _dedupe(crawl_records, dropped)

    supplement_pool = [r for r in legacy_records if r["district"] in SUPPLEMENT_DISTRICTS]
    skipped_legacy = len(legacy_records) - len(supplement_pool)
    if skipped_legacy:
        dropped[DropReason.LEGACY_SKIPPED] = dropped.get(DropReason.LEGACY_SKIPPED, 0) + skipped_legacy
    supplement = _dedupe(supplement_pool, dropped)

    rows = kept + supplement
    rows.sort(key=lambda r: (config.DISTRICTS.index(r["district"]), r["plate"], r["rent_monthly"]))
    for index, record in enumerate(rows, start=1):
        record["id"] = index

    report = _build_report(frame, rows, dropped, len(kept), len(supplement))
    return BuildResult(rows=rows, report=report)


def _dedupe(records: list[dict[str, Any]], dropped: dict[str, int]) -> list[dict[str, Any]]:
    """按链接 + 严格指纹去重。

    房源网站会把同一间房重复发布（不同房源 id、内容完全一致），
    如果不去重，各区房源数量和平均租金都会被带偏。
    """
    seen_links: set[str] = set()
    seen_keys: set[tuple] = set()
    result: list[dict[str, Any]] = []
    for record in records:
        link = record["link"]
        if link and link in seen_links:
            dropped[DropReason.DUPLICATE] = dropped.get(DropReason.DUPLICATE, 0) + 1
            continue
        if link:
            seen_links.add(link)
        key = _dedupe_key(record)
        if key in seen_keys:
            dropped[DropReason.DUPLICATE] = dropped.get(DropReason.DUPLICATE, 0) + 1
            continue
        seen_keys.add(key)
        result.append(record)
    return result


# --------------------------------------------------------------------------
# 单行解析
# --------------------------------------------------------------------------
def _extract(raw: dict[str, Any]) -> tuple[dict[str, Any] | None, str | None]:
    """把一行原始数据解析成规范记录；失败时返回 (None, 剔除原因)。"""
    desc = parsers.parse_description(raw.get("描述"))
    loc_district, loc_plate, loc_community = parsers.parse_location(raw.get("位置"))

    district = desc.district or loc_district or _district_from_column(raw.get("区域"))
    if not district:
        return None, DropReason.NO_DISTRICT

    rent = parsers.parse_rent(raw.get("租金"))
    if rent is None:
        return None, DropReason.NO_RENT
    if not _in_bounds("rent_monthly", rent):
        return None, DropReason.RENT_OUT_OF_RANGE

    area = desc.area_m2 or parsers.parse_area(raw.get("房子大小")) or parsers.parse_area(raw.get("详细"))
    if area is None:
        return None, DropReason.NO_AREA
    if not _in_bounds("area_m2", area):
        return None, DropReason.AREA_OUT_OF_RANGE

    unit_price = round(rent / area, 2)
    if not _in_bounds("unit_price", unit_price):
        return None, DropReason.UNIT_PRICE_OUT_OF_RANGE

    layout = (desc.rooms, desc.halls, desc.baths)
    if layout == (None, None, None):
        layout = (parsers.parse_layout(raw.get("户型"))
                  or parsers.parse_layout(raw.get("详细"))
                  or (None, None, None))

    orientation = desc.orientation
    if orientation in (None, config.UNKNOWN_TEXT):
        orientation = parsers.normalize_orientation(raw.get("朝向"))

    floor_level, total_floors = parsers.parse_floor(raw.get("楼层"))
    metro_line, metro_station, metro_distance, is_metro = parsers.parse_metro(raw.get("地址"))
    # "近地铁"只认"地址里解析出地铁站且距离 ≤ 800 米"。
    # 不用网站标签判定：约 77% 的房源都挂着"近地铁"标签，用它会把指标稀释掉。
    near_metro = bool(is_metro and metro_distance is not None and metro_distance <= NEAR_METRO_METERS)
    tags = parsers.parse_tags(raw.get("标签"))

    source = "crawl" if any(
        parsers.clean_text(raw.get(key)) for key in ("链接", "描述", "详细")
    ) else "legacy_clean"

    record = {
        "district": district,
        "plate": desc.plate or loc_plate or config.UNKNOWN_TEXT,
        "community": loc_community or parsers.clean_text(raw.get("具体位置")) or "",
        "rent_type": desc.rent_type or parsers.normalize_rent_type(raw.get("类型")),
        "rooms": layout[0] or 0,
        "halls": layout[1] or 0,
        "baths": layout[2] or 0,
        "area_m2": round(area, 1),
        "rent_monthly": rent,
        "unit_price": unit_price,
        "orientation": orientation or config.UNKNOWN_TEXT,
        "floor_level": floor_level,
        "total_floors": total_floors or 0,
        "metro_line": metro_line or "",
        "metro_station": metro_station or "",
        "metro_distance_m": metro_distance if is_metro else -1,
        "near_metro": bool(near_metro or tags["near_metro"]),
        "has_elevator": tags["has_elevator"],
        "has_private_bath": tags["has_private_bath"],
        "title": parsers.clean_text(raw.get("标题")) or "",
        "source": source,
        "link": parsers.clean_text(raw.get("链接")) or "",
    }
    return record, None


def _district_from_column(value: object) -> str | None:
    """``区域`` 列兜底：爬虫按区分页抓取，个别行的值并不规范。"""
    if not isinstance(value, str):
        return None
    text = value.strip()
    return text if text in config.DISTRICTS else None


def _dedupe_key(record: dict[str, Any]) -> tuple:
    """严格指纹：只有所有可见字段都一致，才判定为重复。

    注意不要用"区+户型+面积+租金"这种粗主键——同一板块里面积租金相同、
    但其实是不同小区的房源非常多，那样会误删上万条真实记录。
    """
    return (
        record["district"],
        record["plate"],
        record["community"],
        record["rent_type"],
        record["rooms"],
        record["halls"],
        record["baths"],
        record["area_m2"],
        record["rent_monthly"],
        record["orientation"],
        record["title"],
    )


def _in_bounds(name: str, value: float) -> bool:
    low, high = config.BOUNDS[name]
    return low <= value <= high


# --------------------------------------------------------------------------
# 质量报告
# --------------------------------------------------------------------------
def _build_report(frame: pd.DataFrame, rows: list[dict[str, Any]], dropped: dict[str, int],
                  crawl_kept: int, supplement_kept: int) -> dict[str, Any]:
    total = len(frame)
    kept = len(rows)
    coverage = {}
    for column, label in (("district", "行政区"), ("plate", "板块"), ("rooms", "户型"),
                          ("area_m2", "面积"), ("orientation", "朝向"),
                          ("metro_distance_m", "地铁距离"), ("floor_level", "楼层"),
                          ("community", "小区")):
        filled = sum(1 for row in rows
                     if row[column] not in (None, "", config.UNKNOWN_TEXT, 0, -1))
        coverage[f"{column}({label})"] = round(filled / kept, 4) if kept else 0.0

    district_counts = pd.Series([row["district"] for row in rows]).value_counts().to_dict()
    rents = pd.Series([row["rent_monthly"] for row in rows])

    return {
        "source_file": str(config.RAW_SOURCES["crawl"].name),
        "source_rows": total,
        "kept_rows": kept,
        "crawl_kept": crawl_kept,
        "supplement_kept": supplement_kept,
        "dropped_rows": total - kept,
        "dropped_by_reason": dict(sorted(dropped.items(), key=lambda kv: -kv[1])),
        "coverage": coverage,
        "district_counts": {d: district_counts.get(d, 0) for d in config.DISTRICTS},
        "rent_stats": {
            "median": int(rents.median()),
            "mean": round(float(rents.mean()), 1),
            "p25": int(rents.quantile(0.25)),
            "p75": int(rents.quantile(0.75)),
            "min": int(rents.min()),
            "max": int(rents.max()),
        },
    }
