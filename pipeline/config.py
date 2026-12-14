"""项目级常量：路径、枚举、字段定义、取值边界。

所有"魔法值"集中在这里，改动数据结构时只需要动这一个文件。
"""

from pathlib import Path

# --------------------------------------------------------------------------
# 路径
# --------------------------------------------------------------------------
ROOT_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = ROOT_DIR / "data" / "raw"
PROCESSED_DIR = ROOT_DIR / "data" / "processed"
WEB_DATA_DIR = ROOT_DIR / "web" / "assets" / "data"

#: 原始数据文件（按可信度从高到低排列）
RAW_SOURCES = {
    # 爬虫明细：25,705 行，含链接 / 描述 / 区域 / 地铁距离 / 标签
    "crawl": RAW_DIR / "最终整合版.xlsx",
}

OUTPUT_CSV = PROCESSED_DIR / "rents.csv"
OUTPUT_JS = WEB_DATA_DIR / "rents.js"
OUTPUT_REPORT = PROCESSED_DIR / "build_report.json"

# --------------------------------------------------------------------------
# 枚举（同时决定网页上的排序与配色顺序）
# --------------------------------------------------------------------------
#: 广州 11 个行政区，按常见行文顺序排列
DISTRICTS = ["天河", "越秀", "荔湾", "海珠", "白云", "黄埔", "番禺", "花都", "南沙", "从化", "增城"]
DISTRICT_UNKNOWN = "未知"

RENT_TYPES = ["整租", "合租", "公寓", "独栋", "未知"]

#: 朝向只保留 8 个主方向 + 两个"通透"取值，原始数据里"东南南"这类噪声归并到这里
ORIENTATIONS = ["南", "东南", "西南", "东", "西", "东北", "西北", "北", "南北", "东西", "未知"]

#: 楼层只保留低/中/高，原始数据是 "中楼层（33层）" 这种形态
FLOOR_LEVELS = ["低", "中", "高", "未知"]

UNKNOWN_TEXT = "未知"

# --------------------------------------------------------------------------
# 字段定义：CSV 列顺序 + 中文名（供文档与前端复用）
# --------------------------------------------------------------------------
SCHEMA = {
    "id": "记录编号",
    "district": "行政区",
    "plate": "板块",
    "community": "小区",
    "rent_type": "租赁类型",
    "rooms": "室",
    "halls": "厅",
    "baths": "卫",
    "area_m2": "面积(㎡)",
    "rent_monthly": "月租金(元)",
    "unit_price": "单价(元/㎡·月)",
    "orientation": "朝向",
    "floor_level": "楼层高低",
    "total_floors": "总楼层",
    "metro_line": "地铁线路",
    "metro_station": "地铁站",
    "metro_distance_m": "距地铁(米)",
    "near_metro": "近地铁",
    "has_elevator": "有电梯",
    "has_private_bath": "独立卫生间",
    "title": "房源标题",
    "source": "数据来源",
}
CSV_COLUMNS = list(SCHEMA)

# --------------------------------------------------------------------------
# 取值边界：超出范围的记录视为脏数据，剔除并计入报告
# --------------------------------------------------------------------------
BOUNDS = {
    "rent_monthly": (200, 60_000),      # 元/月
    "area_m2": (5.0, 600.0),            # ㎡
    "unit_price": (3.0, 400.0),         # 元/㎡·月
    "total_floors": (1, 100),           # 层
}

# --------------------------------------------------------------------------
# 网页数据结构
# --------------------------------------------------------------------------
#: 前端每条记录是一个定长数组，字段顺序固定如下。
#: 字符串字段存的是字典下标，见 export.py 里的 dicts。
WEB_RECORD_FIELDS = [
    "district",        # 下标记 DISTRICTS
    "plate",           # 下标记 plate 字典
    "rent_type",       # 下标记 RENT_TYPES
    "rooms",
    "halls",
    "baths",
    "area_m2",         # 一位小数
    "rent_monthly",
    "unit_price",      # 一位小数
    "orientation",     # 下标记 ORIENTATIONS
    "floor_level",     # 下标记 FLOOR_LEVELS
    "total_floors",    # 0 表示未知
    "metro_line",      # 下标记 metro_line 字典
    "metro_station",   # 下标记 metro_station 字典
    "metro_distance_m",# -1 表示未知
    "flags",           # 位标记，见 FLAG_BITS
    "title",           # 房源标题（推荐卡片上显示）
]

#: flags 位定义
FLAG_BITS = {
    "near_metro": 1 << 0,
    "has_elevator": 1 << 1,
    "has_private_bath": 1 << 2,
}

#: 前端配色在 CSS 变量里定义（--chart-1..--chart-8），图表直接读取，做到"改 CSS 即换配色"
CHART_PALETTE_SIZE = 8
