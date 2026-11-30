"""字段解析器：把爬虫抓到的字符串拆成结构化字段。

这一层刻意不依赖 pandas，全部是纯函数，方便单测与复用。
每个解析器都遵循同一条约定：**解析不出来就返回 None，不要抛异常、不要编造**。
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

from . import config

# --------------------------------------------------------------------------
# 正则
# --------------------------------------------------------------------------
_LAYOUT_RE = re.compile(r"(\d+)\s*室\s*(\d+)\s*厅\s*(\d+)\s*卫")
_AREA_RE = re.compile(r"([\d.]+)\s*(?:M²|㎡|m²|M2|平方米)", re.IGNORECASE)
_RENT_RANGE_RE = re.compile(r"(\d+)\s*[-~—]\s*(\d+)")
_RENT_NUM_RE = re.compile(r"(\d+(?:\.\d+)?)")
_METRO_RE = re.compile(
    r"距(?:离)?(?P<line>[\u4e00-\u9fa5A-Za-z\d]{1,6}?号线)?"
    r"(?P<station>[^\s距]{1,15}?)地铁站\s*(?P<dist>\d+)\s*米"
)
_FLOOR_RE = re.compile(r"(?P<level>[低中高顶底])楼层.*?[（(]\s*(?P<total>\d+)\s*层\s*[）)]")

#: 可直接识别的朝向；其余组合交给 _ORIENTATION_FALLBACK 归并
_CANON_ORIENTATIONS = {"南", "北", "东", "西", "东南", "西南", "东北", "西北", "南北", "东西"}
#: 明确表示"没有有效朝向"的取值
_EMPTY_ORIENTATIONS = {"", "未知", "无窗", "众多朝向", "未知朝向", "-", "暂无数据"}


@dataclass
class Description:
    """描述字段的解析结果，形如 ``增城-新塘 | 合租 | 1室0厅0卫 | 5M² | 朝南-次卧``。"""

    district: str | None = None
    plate: str | None = None
    rent_type: str | None = None
    rooms: int | None = None
    halls: int | None = None
    baths: int | None = None
    area_m2: float | None = None
    orientation: str | None = None
    raw_parts: list[str] = field(default_factory=list)


def split_desc(text: object) -> list[str]:
    """把 ``描述`` 按 ``|`` 切开并去掉空白；空值返回空列表。"""
    if not isinstance(text, str) or not text.strip():
        return []
    return [part.strip() for part in text.split("|")]


def parse_location(text: object) -> tuple[str | None, str | None, str | None]:
    """解析 ``南沙-进港大道-越秀滨海新城`` 这类三级位置，返回 (区, 板块, 小区)。"""
    if not isinstance(text, str):
        return None, None, None
    parts = [p.strip() for p in text.split("-") if p.strip()]
    if not parts or parts[0] in {config.UNKNOWN_TEXT, "未知地区", "未知位置"}:
        return None, None, None
    district = parts[0] if parts[0] in config.DISTRICTS else None
    plate = parts[1] if len(parts) > 1 else None
    community = parts[2] if len(parts) > 2 else None
    return district, plate, community


def parse_description(text: object) -> Description:
    """解析 ``描述`` 字段：区-板块 | 类型 | 户型 | 面积 | 朝向。"""
    parts = split_desc(text)
    result = Description(raw_parts=parts)
    if not parts:
        return result

    district, plate, _ = parse_location(parts[0])
    result.district, result.plate = district, plate

    if len(parts) > 1:
        result.rent_type = _normalize_rent_type(parts[1])
    if len(parts) > 2:
        layout = parse_layout(parts[2])
        if layout:
            result.rooms, result.halls, result.baths = layout
    if len(parts) > 3:
        result.area_m2 = parse_area(parts[3])
    if len(parts) > 4:
        result.orientation = normalize_orientation(parts[4])
    return result


def parse_layout(text: object) -> tuple[int, int, int] | None:
    """解析 ``2室1厅1卫``，返回 (室, 厅, 卫)；解析失败返回 None。"""
    if not isinstance(text, str):
        return None
    match = _LAYOUT_RE.search(text)
    if not match:
        return None
    rooms, halls, baths = (int(g) for g in match.groups())
    if not 0 < rooms <= 20 or halls > 10 or baths > 10:
        return None
    return rooms, halls, baths


def parse_area(text: object) -> float | None:
    """解析面积，支持 ``60.0㎡`` / ``5M²`` / ``120平方米`` 等写法。"""
    if text is None:
        return None
    if isinstance(text, (int, float)):
        return float(text) if text > 0 else None
    match = _AREA_RE.search(str(text))
    if not match:
        return None
    try:
        value = float(match.group(1))
    except ValueError:
        return None
    return value if value > 0 else None


def parse_rent(text: object) -> int | None:
    """解析月租金。

    兼容三种原始形态：``1800``、``1800元/月``、``2580-3380``（区间取中位数）。
    """
    if text is None:
        return None
    if isinstance(text, (int, float)):
        value = float(text)
        return int(round(value)) if value > 0 else None

    raw = str(text).strip()
    if not raw:
        return None
    span = _RENT_RANGE_RE.search(raw)
    if span:
        low, high = int(span.group(1)), int(span.group(2))
        return int(round((low + high) / 2))
    match = _RENT_NUM_RE.search(raw)
    if not match:
        return None
    value = float(match.group(1))
    return int(round(value)) if value > 0 else None


def normalize_orientation(text: object) -> str:
    """把朝向归并到 10 个标准取值内。

    原始数据里存在 ``东南南``、``南西南`` 这类重复叠加的写法，
    这里按"出现了哪几个方位字"投票归并，例如 ``东南南`` -> ``东南``。
    """
    if not isinstance(text, str):
        return config.UNKNOWN_TEXT

    cleaned = text.strip().lstrip("朝").split("-")[0].strip()
    if cleaned in _EMPTY_ORIENTATIONS:
        return config.UNKNOWN_TEXT
    if cleaned in _CANON_ORIENTATIONS:
        return cleaned

    text_only = "".join(ch for ch in cleaned if ch in "南东北西")
    if not text_only:
        return config.UNKNOWN_TEXT

    has = set(text_only)
    if {"南", "北"} <= has:
        return "南北"
    if {"东", "西"} <= has:
        return "东西"
    for pair, name in ((("南", "东"), "东南"), (("南", "西"), "西南"),
                       (("北", "东"), "东北"), (("北", "西"), "西北")):
        if set(pair) <= has:
            return name
    return text_only[0]


def parse_floor(text: object) -> tuple[str, int | None]:
    """解析楼层，返回 (低/中/高/未知, 总楼层)。

    原始形态：``          中楼层                        （33层）``
    """
    if not isinstance(text, str):
        return config.UNKNOWN_TEXT, None
    match = _FLOOR_RE.search(text)
    if not match:
        return config.UNKNOWN_TEXT, None
    level = match.group("level")
    level = {"顶": "高", "底": "低"}.get(level, level)
    total = int(match.group("total"))
    if not config.BOUNDS["total_floors"][0] <= total <= config.BOUNDS["total_floors"][1]:
        total = None
    return (level if level in config.FLOOR_LEVELS else config.UNKNOWN_TEXT), total


def parse_metro(text: object) -> tuple[str | None, str | None, int | None, bool]:
    """解析 ``距离13号线新塘地铁站1873米``，返回 (线路, 站点, 距离米, 是否命中)。

    原始 ``地址`` 里还有大量 ``距离xx公交站324米``，那不是地铁数据，
    这里直接返回空值，避免公交站名混进"地铁站"字段污染统计。
    距离单位是米，超过 800 米不算"近地铁"（由清洗层判断）。
    """
    if not isinstance(text, str) or not text.strip():
        return None, None, None, False

    match = _METRO_RE.search(text)
    if not match:
        return None, None, None, False

    line = match.group("line")
    station = match.group("station").strip() or None
    distance = int(match.group("dist"))
    return (line.strip() if line else None), station, distance, True


def parse_tags(text: object) -> dict[str, bool]:
    """从 ``标签`` 里提取布尔特征，例如 ``近地铁电梯房非一楼``。"""
    tags = {
        "near_metro": False,
        "has_elevator": False,
        "has_private_bath": False,
    }
    if not isinstance(text, str):
        return tags
    tags["near_metro"] = "近地铁" in text
    tags["has_elevator"] = "电梯" in text
    tags["has_private_bath"] = "独卫" in text
    return tags


def _normalize_rent_type(text: object) -> str:
    """归一化租赁类型；``中交`` 这类明显是录入错误，落到"未知"。"""
    if not isinstance(text, str):
        return config.UNKNOWN_TEXT
    value = text.strip()
    return value if value in config.RENT_TYPES else config.UNKNOWN_TEXT


def normalize_rent_type(text: object) -> str:
    """对外暴露的类型归一化（供 clean 层复用）。"""
    return _normalize_rent_type(text)


def clean_text(text: object) -> str | None:
    """去空白、屏蔽 pandas 的 NaN 字符串。"""
    if not isinstance(text, str):
        return None
    value = text.strip()
    if not value or value.lower() in {"nan", "none", "null"}:
        return None
    return value
