"""把 ECharts 下载到 web/assets/vendor/，让看板可以完全离线使用。

用法::

    python scripts/fetch_vendor.py

下载失败（比如没有网络或被墙）时，网页仍会尝试从 CDN 加载，不影响使用。
"""

from __future__ import annotations

import pathlib
import sys
import urllib.error
import urllib.request

VERSION = "5.5.1"
SOURCES = [
    f"https://cdn.jsdelivr.net/npm/echarts@{VERSION}/dist/echarts.min.js",
    f"https://unpkg.com/echarts@{VERSION}/dist/echarts.min.js",
    f"https://cdnjs.cloudflare.com/ajax/libs/echarts/{VERSION}/echarts.min.js",
]

TARGET = pathlib.Path(__file__).resolve().parent.parent / "web" / "assets" / "vendor" / "echarts.min.js"


def download(url: str, timeout: int = 60) -> bytes:
    request = urllib.request.Request(url, headers={"User-Agent": "guangzhou-rent-dashboard/1.0"})
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.read()


def main() -> int:
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    for url in SOURCES:
        print(f"尝试下载：{url}")
        try:
            payload = download(url)
        except (urllib.error.URLError, TimeoutError, OSError) as error:
            print(f"  失败：{error}")
            continue
        if len(payload) < 100_000:
            print(f"  内容异常（{len(payload)} 字节），跳过")
            continue
        TARGET.write_bytes(payload)
        print(f"完成：{TARGET}（{len(payload) / 1024:.0f} KB）")
        print("现在网页可以离线打开了。")
        return 0

    print("\n全部来源都失败了。")
    print("不影响使用：网页会自动改用 CDN；联网状态下打开即可。")
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
