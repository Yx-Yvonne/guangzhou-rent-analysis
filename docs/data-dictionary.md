# 字段字典

## 1. 明细表 `data/processed/rents.csv`

UTF-8（带 BOM，Excel 直接打开不乱码），一行一套房源。列顺序如下：

| 字段 | 中文名 | 类型 | 单位 / 取值 | 缺失处理 |
| --- | --- | --- | --- | --- |
| `id` | 记录编号 | int | 1 起连续 | 无 |
| `district` | 行政区 | str | 天河 / 越秀 / 荔湾 / 海珠 / 白云 / 黄埔 / 番禺 / 花都 / 南沙 / 从化 / 增城 | 缺失即剔除 |
| `plate` | 板块 | str | 如 `新塘`、`车陂`、`珠江新城` | `未知` |
| `community` | 小区 | str | 如 `越秀滨海新城` | 空字符串 |
| `rent_type` | 租赁类型 | str | 整租 / 合租 / 公寓 / 独栋 / 未知 | `未知` |
| `rooms` | 室 | int | 0–20 | `0` 表示未标注 |
| `halls` | 厅 | int | 0–10 | `0` |
| `baths` | 卫 | int | 0–10 | `0` |
| `area_m2` | 建筑面积 | float | ㎡，5–600 | 缺失即剔除 |
| `rent_monthly` | 月租金 | int | 元/月，200–60,000 | 缺失即剔除 |
| `unit_price` | 单价 | float | 元/㎡·月 = 月租 ÷ 面积，3–400 | 缺失即剔除 |
| `orientation` | 朝向 | str | 南 / 东南 / 西南 / 东 / 西 / 东北 / 西北 / 北 / 南北 / 东西 / 未知 | `未知` |
| `floor_level` | 楼层高低 | str | 低 / 中 / 高 / 未知 | `未知`（主数据几乎没有楼层） |
| `total_floors` | 总楼层 | int | 1–100 | `0` |
| `metro_line` | 地铁线路 | str | 如 `13号线` | 空字符串 |
| `metro_station` | 地铁站 | str | 如 `新塘` | 空字符串 |
| `metro_distance_m` | 距地铁 | int | 米 | `-1` 表示没有数据 |
| `near_metro` | 近地铁 | str | 是 / 否 | 否 |
| `has_elevator` | 有电梯 | str | 是 / 否 | 否 |
| `has_private_bath` | 独立卫生间 | str | 是 / 否 | 否 |
| `title` | 房源标题 | str | 原样保留 | 空字符串 |
| `source` | 数据来源 | str | `crawl`（爬虫明细）/ `legacy_clean`（旧清洗表补充） | 无 |

### 口径说明

- **近地铁**：只认「地址里解析出地铁站且距离 ≤ 800 米」。不用网站标签判定——
  原数据里约 77% 的房源都挂着"近地铁"标签，用它会让这个指标失去区分度。
- **单价**：`rent_monthly / area_m2`。合租房源的价格是单间价格、面积也是单间面积，
  两者口径一致，但和整租的单价不可直接对比。
- **朝向**：原始数据里有 `东南南`、`南西南`、`朝南-次卧` 这类写法，按"出现了哪几个方位字"
  归并到 10 个标准取值（详见 `pipeline/parsers.py` 的 `normalize_orientation`）。
- **租金区间**：原始数据存在 `2580-3380` 这种区间报价，取中位数。
- **楼层**：原始字段形如 `          中楼层                        （33层）`，
  解析为「低/中/高 + 总楼层」。主数据来源缺这一列，覆盖率仅 1.3%，所以看板没有做楼层图。

---

## 2. 网页数据 `web/assets/data/rents.js`

自动生成，**不要手改**。结构：

```js
window.RENT_DATA = {
  meta: {
    generatedAt: "2026-11-30 22:18",   // 生成时间
    count: 17398,                       // 记录数
    fields: ["district", ...],          // 数组字段顺序
    flags: { near_metro: 1, has_elevator: 2, has_private_bath: 4 },  // 位标记
    sourceRows: 28671,
    rentStats: { median, mean, p25, p75, min, max }
  },
  dicts: {                              // 字符串去重后的字典
    district: ["天河", ...],
    plate: [...], rentType: [...], orientation: [...],
    floorLevel: [...], metroLine: [...], metroStation: [...]
  },
  records: [ [下标, 下标, 下标, 1, 0, 1, 60.0, 4600, 76.7, 0, 3, 0, 7, 141, 564, 5, "四海公寓 8楼"], ... ]
}
```

每条记录是一个 17 元数组，顺序与 `pipeline/config.py` 的 `WEB_RECORD_FIELDS` 一致：

| 位置 | 字段 | 说明 |
| --- | --- | --- |
| 0 | district | `dicts.district` 下标 |
| 1 | plate | `dicts.plate` 下标 |
| 2 | rent_type | `dicts.rentType` 下标 |
| 3–5 | rooms / halls / baths | 数值 |
| 6 | area_m2 | 一位小数 |
| 7 | rent_monthly | 整数 |
| 8 | unit_price | 一位小数 |
| 9 | orientation | `dicts.orientation` 下标 |
| 10 | floor_level | `dicts.floorLevel` 下标 |
| 11 | total_floors | 0 表示未知 |
| 12 | metro_line | 下标，`-1` 表示无 |
| 13 | metro_station | 下标，`-1` 表示无 |
| 14 | metro_distance_m | `-1` 表示无 |
| 15 | flags | 位标记 |
| 16 | title | 房源标题（字符串，推荐卡片上显示，覆盖率 98.7%） |

用数组而不是对象，是为了把文件从 ~3 MB 压到 ~1.3 MB（含标题）；字符串字段走字典，
17,000 多条记录里重复的板块名只存一次。

---

## 3. 质量报告 `data/processed/build_report.json`

| 键 | 含义 |
| --- | --- |
| `source_rows` | 原始行数 |
| `kept_rows` | 保留行数 |
| `crawl_kept` / `supplement_kept` | 其中来自爬虫明细 / 旧清洗表补充的条数 |
| `dropped_by_reason` | 各剔除原因对应的条数 |
| `coverage` | 各字段的非空覆盖率 |
| `district_counts` | 各区房源数 |
| `rent_stats` | 月租中位数、均值、四分位、极值 |

---

## 4. 原始字段 → 清洗字段的映射

| 原始列（`data/raw/最终整合版.xlsx`） | 说明 | 去向 |
| --- | --- | --- |
| `描述` | `区-板块 \| 类型 \| 户型 \| 面积 \| 朝向` | 解析出 district / plate / rent_type / rooms / area_m2 / orientation |
| `位置` | `区-板块-小区` | district / plate / community |
| `区域` | 爬虫按区分页时的归属，个别页不准 | 仅在描述、位置都缺失时兜底 |
| `租金` | 元/月，可能是区间 | rent_monthly |
| `地址` | `距离13号线新塘地铁站1873米` | metro_line / metro_station / metro_distance_m |
| `标签` | `近地铁电梯房非一楼` | has_elevator / has_private_bath |
| `户型` / `房子大小` / `朝向` / `楼层` | 旧清洗表的字段 | 兜底使用；`楼层` 解析为 floor_level / total_floors |
| `链接` | 房源详情页 | 去重键（不导出到网页） |
| `标题` | 房源标题 | title |
| `城市` | 全部为"广州" | 不使用 |
