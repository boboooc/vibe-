#!/usr/bin/env python3
"""NoxPad local server — static PWA files + /proxy?url= for the Sound Browser.

Usage: python noxpad-server.py --port 8765 --directory C:\\path\\to\\repo
"""
import argparse
import os
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) NoxPad/3.0"
MAX_BYTES = 32 * 1024 * 1024


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        if self.path.startswith("/proxy"):
            self.send_header("Cache-Control", "no-store")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/proxy"):
            self.handle_proxy()
            return
        if self.path.startswith("/health"):
            body = b"noxpad"
            self.send_response(200)
            self.send_header("Content-Type", "text/plain")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def handle_proxy(self):
        try:
            query = urllib.parse.urlparse(self.path).query
            target = urllib.parse.parse_qs(query).get("url", [""])[0]
            if not target.lower().startswith(("http://", "https://")):
                self.send_error(400, "bad url")
                return
            req = urllib.request.Request(
                target,
                headers={"User-Agent": UA, "Accept": "*/*"},
            )
            with urllib.request.urlopen(req, timeout=25) as resp:
                data = resp.read(MAX_BYTES)
                ctype = resp.headers.get("Content-Type", "application/octet-stream")
            self.send_response(200)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except Exception:
            try:
                self.send_error(502, "proxy failed")
            except Exception:
                pass

    def log_message(self, fmt, *args):
        pass


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, default=8765)
    parser.add_argument("--directory", default=os.getcwd())
    parser.add_argument("--bind", default="127.0.0.1")
    args = parser.parse_args()

    os.chdir(args.directory)
    server = ThreadingHTTPServer((args.bind, args.port), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()