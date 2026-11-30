"""本地预览服务器（只用标准库，不需要安装任何依赖）。

用法::

    python serve.py              # 打开 http://127.0.0.1:8000
    python serve.py --port 8080  # 指定端口
    python serve.py --no-browser # 不自动打开浏览器

为什么需要它：浏览器直接双击打开 index.html 时，部分浏览器会限制本地文件
之间的脚本加载；用这个服务器就一切正常。数据本身是 JS 文件，所以就算双击
打开也能看，只是个别浏览器会有差异。
"""

from __future__ import annotations

import argparse
import contextlib
import functools
import http.server
import pathlib
import socket
import socketserver
import sys
import threading
import webbrowser

WEB_DIR = pathlib.Path(__file__).resolve().parent / "web"
DEFAULT_PORT = 8000
MAX_PORT_TRIES = 20


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    """静态文件处理器：禁用缓存，方便边改样式边刷新。"""

    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, max-age=0")
        super().end_headers()

    def log_message(self, fmt: str, *args) -> None:  # noqa: A003 - 父类同名方法
        # 只保留错误日志，正常请求不刷屏
        status = str(args[1]) if len(args) > 1 else ""
        if status.startswith(("4", "5")):
            super().log_message(fmt, *args)


class ReusableThreadingServer(socketserver.ThreadingMixIn, http.server.HTTPServer):
    """允许快速重启（避免端口处于 TIME_WAIT 时报错）。"""

    daemon_threads = True
    allow_reuse_address = True


def make_server(host: str, port: int) -> ReusableThreadingServer:
    handler = functools.partial(QuietHandler, directory=str(WEB_DIR))
    return ReusableThreadingServer((host, port), handler)


def pick_server(host: str, start_port: int) -> ReusableThreadingServer:
    """端口被占用时自动往后找一个可用端口。"""
    last_error: OSError | None = None
    for offset in range(MAX_PORT_TRIES):
        port = start_port + offset
        try:
            return make_server(host, port)
        except OSError as error:
            last_error = error
            continue
    raise SystemExit(f"[x] {MAX_PORT_TRIES} 个端口都被占用了：{last_error}")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="预览广州租房数据看板")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help=f"起始端口，默认 {DEFAULT_PORT}")
    parser.add_argument("--host", default="127.0.0.1", help="监听地址，默认仅本机")
    parser.add_argument("--no-browser", action="store_true", help="不要自动打开浏览器")
    args = parser.parse_args(argv)

    if not (WEB_DIR / "index.html").exists():
        print(f"[x] 找不到网页目录：{WEB_DIR}", file=sys.stderr)
        return 2
    if not (WEB_DIR / "assets" / "data" / "rents.js").exists():
        print("[!] 还没有生成网页数据，正在尝试运行数据管道 ...")
        try:
            from pipeline import build  # 延迟导入，避免没装 pandas 时连服务都起不来

            build.main([])
        except Exception as error:  # noqa: BLE001 - 这里只需要给出可读提示
            print(f"[x] 数据生成失败：{error}\n    请先运行：python -m pipeline.build", file=sys.stderr)
            return 2

    server = pick_server(args.host, args.port)
    port = server.server_address[1]
    url = f"http://{args.host}:{port}/"

    print(f"广州租房数据看板：{url}")
    print("按 Ctrl+C 退出。")
    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()

    try:
        with contextlib.suppress(KeyboardInterrupt):
            server.serve_forever()
    finally:
        server.shutdown()
        server.server_close()
        print("\n已停止。")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
