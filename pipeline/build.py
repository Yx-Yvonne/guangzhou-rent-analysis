"""数据管道入口。

用法::

    python -m pipeline.build            # 重新生成 CSV + 网页数据
    python -m pipeline.build --check    # 只跑解析并打印质量报告，不写文件

改数据、改清洗规则之后重跑这一条命令即可，网页不需要任何改动。
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from . import clean, config, export


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="pipeline.build", description="广州租房数据清洗与导出")
    parser.add_argument("--input", type=Path, default=None, help="原始 Excel 路径，默认用 config 里登记的爬虫明细")
    parser.add_argument("--check", action="store_true", help="只校验并打印报告，不写任何文件")
    args = parser.parse_args(argv)

    source = args.input or config.RAW_SOURCES["crawl"]
    if not source.exists():
        print(f"[x] 找不到原始数据：{source}", file=sys.stderr)
        return 2

    print(f"[1/4] 读取原始数据 {source.name} ...")
    frame = clean.load_raw(source)
    print(f"      原始行数：{len(frame):,}")

    print("[2/4] 解析与清洗 ...")
    result = clean.build_records(frame)
    report = result.report
    print(f"      保留行数：{report['kept_rows']:,}（剔除 {report['dropped_rows']:,}）")

    if args.check:
        _print_report(report)
        return 0

    print("[3/4] 写出 CSV 与网页数据 ...")
    export.write_csv(result.rows, config.OUTPUT_CSV)
    size = export.write_web_data(result.rows, report, config.OUTPUT_JS)
    print(f"      {config.OUTPUT_CSV.relative_to(config.ROOT_DIR)}")
    print(f"      {config.OUTPUT_JS.relative_to(config.ROOT_DIR)}  ({size / 1024:.0f} KB)")

    print("[4/4] 写出质量报告 ...")
    config.OUTPUT_REPORT.parent.mkdir(parents=True, exist_ok=True)
    config.OUTPUT_REPORT.write_text(
        json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    _print_report(report)
    print("\n完成。打开 web/index.html 或运行 python serve.py 预览。")
    return 0


def _print_report(report: dict) -> None:
    print("\n== 数据质量报告 ==")
    print(f"  原始 {report['source_rows']:,} 行 -> 保留 {report['kept_rows']:,} 行")
    print("  剔除原因：")
    for reason, count in report["dropped_by_reason"].items():
        print(f"    {reason:<16}{count:>7,}")
    print("  字段覆盖率：")
    for column, ratio in report["coverage"].items():
        print(f"    {column:<14}{ratio:>7.1%}")
    print("  各区房源数：")
    for district, count in report["district_counts"].items():
        if count:
            print(f"    {district:<6}{count:>7,}")
    stats = report["rent_stats"]
    print(f"  月租金：中位数 {stats['median']:,} 元，均值 {stats['mean']:,} 元，"
          f"四分位 [{stats['p25']:,}, {stats['p75']:,}]")


if __name__ == "__main__":
    raise SystemExit(main())
