# 广州租房市场分析看板

把广州各区租房房源数据清洗成一份干净的数据集，并用一个纯静态网页做成可视化看板。
打开就能看，改样式不用碰逻辑，换数据只跑一条命令。

> 数据来自公开租房网站的广州房源抓取结果（明细表 28,671 行 → 清洗后 17,398 条）。

---

## 快速开始

```bash
# 1. 看网页（内置服务器，只用 Python 标准库）
python serve.py
#    浏览器会自动打开 http://127.0.0.1:8000
#    Windows 也可以直接双击项目根目录的「启动看板.bat」

# 2. 改了原始数据 / 清洗规则后，重新生成数据集
python -m pipeline.build

# 3. 跑测试
python -m unittest discover -s tests -v      # 数据解析逻辑
node scripts/check_data.mjs                  # 前端数据、聚合与图表配置
```

> `web/index.html` 也可以直接双击打开；数据本身是一个 JS 文件，不需要后端。
> 图表库默认从 CDN 加载，想完全离线就先运行 `python scripts/fetch_vendor.py`。

---

## 看板上有什么

- **指标卡**：筛选后的房源数、平均月租、中位月租、平均单价、近地铁占比
- **筛选**：行政区（胶囊按钮）、租赁类型、户型、**价格区间（最低～最高，留空为不限）**、只看近地铁、重置
- **为你推荐**：在价格区间 + 当前筛选结果里，按 4 个维度（单价优势 / 通勤 / 配套 / 朝向）逐套打分，
  **区间内所有房源都会列出**（每页 24 / 48 / 96 条，可翻页 / 跳页），支持 4 种偏好预设、
  5 种排序方式（匹配度 / 租金高低 / 单价 / 地铁距离）和「为什么推荐它」的理由
- **9 张图表**：各区量价、平均单价、户型结构、租金分布、朝向与单价、面积-租金散点、
  区×租赁类型、板块 Top10、地铁距离与租金
- **深浅主题**切换

推荐算法是规则打分（可解释、可调权重），详见 [docs/architecture.md](docs/architecture.md) 第 5 节。

---

## 目录结构

```
guangzhou-rent-analysis/
├── data/
│   ├── raw/                 # 原始数据（不要改，归档用）
│   │   └── 最终整合版.xlsx              # 唯一主数据源，28,671 行
│   └── processed/           # 自动生成，可删除后重建
│       ├── rents.csv                    # 清洗后的明细表（17,398 行）
│       └── build_report.json            # 数据质量报告
├── pipeline/                # 数据处理管道（Python）
│   ├── config.py            #   路径、枚举、字段、取值边界 —— 改规则先看这里
│   ├── parsers.py           #   字段解析（纯函数，有单测）
│   ├── clean.py             #   合并、去重、校验、质量统计
│   ├── export.py            #   导出 CSV + 网页数据
│   └── build.py             #   命令行入口
├── web/                     # 网页（纯静态，无框架、无构建步骤）
│   ├── index.html           #   页面结构
│   └── assets/
│       ├── css/
│       │   ├── tokens.css   #     设计变量：配色、间距、圆角、图表色板
│       │   ├── layout.css   #     页面骨架与响应式
│       │   └── components.css   # 卡片、按钮、筛选器
│       ├── js/
│       │   ├── store.js     #     数据解码、筛选、聚合（纯函数）
│       │   ├── charts.js    #     9 个图表的 option 配置
│       │   ├── app.js       #     交互与渲染调度
│       │   └── echarts-loader.js  # ECharts 加载（本地 → CDN）
│       ├── data/rents.js    #   自动生成的网页数据
│       └── vendor/          #   可选：放 echarts.min.js 实现离线
├── docs/
│   ├── architecture.md      # 分层设计与扩展点
│   └── data-dictionary.md   # 字段字典
├── scripts/
│   ├── check_data.mjs       # 前端数据/图表自检
│   └── fetch_vendor.py      # 下载 ECharts 到本地
├── tests/test_parsers.py    # 解析器单元测试
├── serve.py                 # 本地预览服务器
└── requirements.txt
```

> 原仓库里几份重复的原始数据已删除（都能被主表完全覆盖），校验依据和找回方式见
> [data/README.md](data/README.md)。

---

## 数据概况

| 项目 | 数值 |
| --- | --- |
| 原始行数 | 28,671 |
| 清洗后 | 17,398 |
| 覆盖行政区 | 11 个（白云 7,067 · 天河 5,057 · 番禺 2,472 · 荔湾 926 · 花都 687 · 海珠 458 · 越秀 271 · 南沙 185 · 黄埔 150 · 增城 85 · 从化 40） |
| 月租中位数 | 1,200 元（均值 1,310 元，四分位 850–1,500） |
| 面积字段覆盖 | 100% |
| 户型字段覆盖 | 96.6% |
| 地铁距离覆盖 | 58.5% |

剔除明细（`data/processed/build_report.json` 有完整版）：

| 原因 | 条数 | 说明 |
| --- | --- | --- |
| 重复记录 | 6,676 | 同一房源被重复发布，按链接 + 严格指纹去重 |
| 缺少/非法面积 | 2,126 | 描述里没有面积，无法算单价 |
| 旧清洗表样本 | 1,738 | 与主数据重复，只保留南沙/从化两个补充区 |
| 缺少行政区 | 700 | 独栋房源没有区域信息 |
| 租金/单价超范围 | 33 | 明显是整栋或商铺，剔除 |

---

## 技术栈

- **数据处理**：Python 3 + pandas + openpyxl（只在生成数据时需要）
- **前端**：原生 HTML / CSS / JavaScript，无框架、无打包步骤
- **图表**：ECharts 5（按需加载，可本地化）
- **测试**：`unittest`（解析器）+ Node 脚本（数据与图表配置）

没有 Flask、没有 pyecharts —— 页面不依赖服务端，可以直接部署到 GitHub Pages。

---

## 想改点什么

### 换配色 / 换主题

只改 `web/assets/css/tokens.css`。图表的 8 种颜色来自 `--chart-1` ~ `--chart-8`，
JS 会实时读取，改完刷新页面图表就跟着变，不用碰任何 JavaScript。

### 加一张图表

1. `web/index.html` 里加一个 `<div class="chart" id="chart-xxx">`；
2. `web/assets/js/charts.js` 里加一个返回 option 的函数；
3. `web/assets/js/app.js` 的 `CHART_DEFS` 数组里登记一行。

需要新的聚合指标时，在 `web/assets/js/store.js` 的 `aggregate()` 里加。

### 换数据源

1. 新表放进 `data/raw/`；
2. 改 `pipeline/config.py` 的 `RAW_SOURCES`；
3. 如字段不同，改 `pipeline/parsers.py` 的解析函数（顺便补测试）；
4. `python -m pipeline.build` 重新生成。

### 改推荐逻辑

`web/assets/js/store.js` 里：

- `RECOMMEND_PRESETS`：四种偏好预设的权重，直接改数字；
- `scoreRecord()`：4 个分项（单价 / 通勤 / 配套 / 朝向）怎么算；
- `buildReasons()`：推荐理由的文案；
- `RECOMMEND_SORTS`：排序方式（匹配度 / 租金 / 单价 / 地铁距离）；
- 每页条数的选项在 `app.js` 的 `PAGE_SIZE_OPTIONS`。

### 只想要数据

`data/processed/rents.csv` 是干净的明细表，Excel 直接打开不乱码，字段含义见
[docs/data-dictionary.md](docs/data-dictionary.md)。

---

## 常见问题

**图表空白，提示"图表库未加载"**
ECharts 默认走 CDN，没网就加载不到。运行 `python scripts/fetch_vendor.py` 下载到本地即可，
也可以手动把 `echarts.min.js` 放进 `web/assets/vendor/`。

**双击 index.html 打开，图表不显示**
个别浏览器会限制 `file://` 下的资源加载，用 `python serve.py` 打开最稳妥。

**`python serve.py` 提示端口被占用**
会自动往后找可用端口（8000 → 8001 → …），注意看终端打印的地址。

**重建数据时提示 Permission denied**
`data/processed/` 被占用或没有写权限，关掉正在读该文件的程序再试。

---

## 数据说明

数据为公开房源信息的历史快照，仅用于课程学习与数据分析演示，不代表实时市场行情，
不构成任何租赁建议。原始数据版权归数据来源网站所有。
