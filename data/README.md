# 数据目录

## raw/ —— 原始数据（只读）

只有一个文件：

| 文件 | 行数 | 说明 |
| --- | --- | --- |
| `最终整合版.xlsx` | 28,671 | **唯一主数据源**。它本身是历史上多轮抓取 + 人工拼接的结果，内含三段格式不同的数据（爬虫明细 25,705 行、旧清洗结果 2,668 行、零散补充 298 行），具体识别逻辑见 `pipeline/clean.py` 的模块说明 |

**不要手工修改这个文件**。清洗逻辑一律写在 `pipeline/` 里，这样任何时候都能从原始数据重跑出一致结果。

### 已经删掉的历史文件

仓库里原本还有 4 份重复数据，确认都能被主表覆盖后已删除：

| 原文件 | 行数 | 校验结论 |
| --- | --- | --- |
| `广州租房数据_231228_1703750609.xlsx` | 25,705 | 25,700 个唯一链接 **100%** 存在于主表 |
| `广州租房_240113_1705126031.xlsx` | 301 | 237 条唯一"详细" **100%** 存在于主表 |
| `guangzhou_rent.csv` | 3,000 | 归一化后 **99.3%** 能匹配主表（剩余 ~21 行为租金区间/户型取值规范化差异） |
| `rent_clean_legacy.csv` | 2,668 | 归一化后 **99.3%** 能匹配主表（同上） |

校验方式：按「类型 + 位置 + 面积 + 户型 + 租金（区间取中点）」构造指纹，逐行在主表中查找。

需要找回任意一个文件（它们仍在 git 历史里）：

```bash
git show ff8ab44:data/raw/guangzhou_rent.csv > guangzhou_rent.csv
git show ff8ab44:data/raw/rent_clean_legacy.csv > rent_clean_legacy.csv
git show ff8ab44:data/raw/广州租房数据_231228_1703750609.xlsx > 旧爬虫数据.xlsx
git show ff8ab44:data/raw/广州租房_240113_1705126031.xlsx > 旧爬虫数据2.xlsx
```

## processed/ —— 清洗输出（自动生成，可随时删除重建）

| 文件 | 说明 |
| --- | --- |
| `rents.csv` | 17,398 条规范明细，字段含义见 [../docs/data-dictionary.md](../docs/data-dictionary.md) |
| `build_report.json` | 数据质量报告：剔除原因、字段覆盖率、各区分布、租金统计 |

重建方式：

```bash
python -m pipeline.build          # 写入上面两个文件
python -m pipeline.build --check  # 只打印报告，不写文件
```
