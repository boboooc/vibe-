#!/usr/bin/env python3
"""NoxPad local server — static PWA + /search + /proxy.

Routes:
  /health                       -> "noxpad"
  /search?q=...&source=...      -> JSON with real, playable sound URLs
  /proxy?url=...                -> CORS-free audio download

Usage: python noxpad-server.py --port 8765 --directory C:\\path\\to\\repo
"""
import argparse
import html as htmlmod
import json
import os
import re
import threading
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

UA = "NoxPad/3.1 (https://github.com/boboooc/vibe-; NoxPad soundpad) python-urllib/3"
BROWSER_UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
              "(KHTML, like Gecko) Chrome/120.0 Safari/537.36")
MAX_BYTES = 32 * 1024 * 1024
SEARCH_BYTES = 3 * 1024 * 1024
TIMEOUT = 4.0
CACHE_TTL = 300
CACHE = {}
_LOCK = threading.Lock()

WM_API = "https://commons.wikimedia.org/w/api.php"
MI_SEARCH = "https://www.myinstants.com/en/search/?name="
MI_TRENDING = "https://www.myinstants.com/en/index/"

RE_MI = re.compile(
    r"""play\(\s*['"](/media/sounds/[^'"]+\.mp3)['"]\s*,\s*['"]([^'"]*)['"]"""
)
RE_MI_URL = re.compile(r"""['"](/media/sounds/[^'"\s>\\]+\.mp3)['"]""")
AUDIO_EXT = ("mp3", "ogg", "oga", "wav", "flac", "opus", "m4a", "aac", "webm")


def _cache_get(key):
    with _LOCK:
        item = CACHE.get(key)
        if item and (time.time() - item[0]) < item[2]:
            return item[1]
        if item:
            CACHE.pop(key, None)
    return None


def _cache_set(key, value, ttl=CACHE_TTL):
    with _LOCK:
        CACHE[key] = (time.time(), value, ttl)
        if len(CACHE) > 300:
            for k in list(CACHE)[:80]:
                CACHE.pop(k, None)


def _fetch(url, limit=SEARCH_BYTES, timeout=TIMEOUT, ua=None):
    req = urllib.request.Request(url, headers={
        "User-Agent": ua or UA,
        "Api-User-Agent": UA,
        "Accept": "*/*",
        "Accept-Language": "en-US,en;q=0.8,ru;q=0.7",
    })
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read(limit)


def search_wikimedia(query, limit=25):
    query = (query or "").strip() or "sound"
    params = {
        "action": "query",
        "format": "json",
        "generator": "search",
        "gsrsearch": query + " filetype:audio",
        "gsrnamespace": "6",
        "gsrlimit": "40",
        "prop": "imageinfo",
        "iiprop": "url|size|mime|extmetadata",
    }
    url = WM_API + "?" + urllib.parse.urlencode(params)
    try:
        data = json.loads(_fetch(url).decode("utf-8", "replace"))
    except Exception:
        return []

    pages = ((data.get("query") or {}).get("pages") or {})
    out = []
    for page in pages.values():
        info = (page.get("imageinfo") or [{}])[0]
        mime = (info.get("mime") or "").lower()
        direct = info.get("url")
        if not direct:
            continue
        if "?" in direct:
            direct = direct.split("?", 1)[0]
        ext = direct.rsplit(".", 1)[-1].lower() if "." in direct else ""
        if ext not in AUDIO_EXT:
            continue
        title = (page.get("title") or "").split(":", 1)[-1]
        name = re.sub(r"\.(mp3|ogg|oga|wav|flac|opus|m4a|webm)$", "", title, flags=re.I)
        name = name.replace("_", " ").strip() or "Sound"
        duration = info.get("duration")
        if duration is None:
            meta = (info.get("extmetadata") or {})
            try:
                duration = float((meta.get("Duration") or {}).get("value"))
            except (TypeError, ValueError):
                duration = None
        out.append({
            "name": name[:80],
            "url": direct,
            "source": "wikimedia",
            "mime": mime,
            "duration": round(duration, 2) if duration else None,
            "page": "https://commons.wikimedia.org/wiki/" + urllib.parse.quote(
                (page.get("title") or "").replace(" ", "_")
            ),
        })

    # Soundboard friendly: skip long music tracks, shortest first.
    out = [item for item in out if not item["duration"] or item["duration"] <= 60]
    out.sort(key=lambda i: (i["duration"] is None, i["duration"] or 0))
    return out[:limit]


def _parse_myinstants(page_html):
    out = []
    seen = set()
    for match in RE_MI.finditer(page_html):
        path = match.group(1)
        if path in seen:
            continue
        seen.add(path)
        raw = match.group(2)
        clean = htmlmod.unescape(re.sub(r"<[^>]+>", "", raw)).strip()
        if not clean or clean.lower().startswith("loader-"):
            tail = page_html[match.end():match.end() + 600]
            link = re.search(r"instant-link[^>]*>\s*([^<]+?)\s*<", tail, re.I)
            if link:
                clean = htmlmod.unescape(link.group(1)).strip()
        if not clean or clean.lower().startswith("loader-"):
            slug = path.rsplit("/", 1)[-1].replace(".mp3", "")
            clean = re.sub(r"[-_]+", " ", slug).strip().title()
        out.append({
            "name": clean[:80] or "Sound",
            "url": "https://www.myinstants.com" + path,
            "source": "myinstants",
            "mime": "audio/mpeg",
            "duration": None,
            "page": "https://www.myinstants.com" + path,
        })
    if not out:
        for match in RE_MI_URL.finditer(page_html):
            path = match.group(1)
            if path in seen:
                continue
            seen.add(path)
            slug = path.rsplit("/", 1)[-1].replace(".mp3", "")
            name = re.sub(r"[-_]+", " ", slug).strip().title()
            out.append({
                "name": name[:80] or "Sound",
                "url": "https://www.myinstants.com" + path,
                "source": "myinstants",
                "mime": "audio/mpeg",
                "duration": None,
                "page": "https://www.myinstants.com" + path,
            })
    return out


def search_myinstants(query, limit=25):
    query = (query or "").strip()
    url = (MI_SEARCH + urllib.parse.quote(query)) if query else MI_TRENDING
    try:
        page = _fetch(url, ua=BROWSER_UA).decode("utf-8", "replace")
    except Exception:
        return []
    return _parse_myinstants(page)[:limit]


def do_search(query, source):
    key = source + "|" + query.lower()
    cached = _cache_get(key)
    if cached is not None:
        return cached

    if source == "wikimedia":
        results = search_wikimedia(query)
    elif source == "myinstants":
        results = search_myinstants(query)
    else:
        wikimedia, myinst = [], []
        with ThreadPoolExecutor(max_workers=2) as pool:
            fw = pool.submit(search_wikimedia, query)
            fm = pool.submit(search_myinstants, query)
            try:
                wikimedia = fw.result(timeout=4.2)
            except Exception:
                wikimedia = []
            try:
                myinst = fm.result(timeout=4.2)
            except Exception:
                myinst = []
        results = []
        for i in range(max(len(wikimedia), len(myinst))):
            if i < len(wikimedia):
                results.append(wikimedia[i])
            if i < len(myinst):
                results.append(myinst[i])

    payload = {
        "ok": True,
        "q": query,
        "source": source,
        "count": len(results),
        "results": results[:40],
    }
    _cache_set(key, payload, CACHE_TTL if results else 20)
    return payload


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        if self.path.startswith(("/proxy", "/search")):
            self.send_header("Cache-Control", "no-store")
        else:
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.end_headers()

    def do_GET(self):
        if self.path.startswith("/search"):
            self.handle_search()
            return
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

    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except Exception:
            pass

    def handle_search(self):
        try:
            query = urllib.parse.urlparse(self.path).query
            params = urllib.parse.parse_qs(query)
            q = (params.get("q") or [""])[0].strip()[:80]
            source = (params.get("source") or ["all"])[0].strip().lower()
            if source not in ("all", "myinstants", "wikimedia"):
                source = "all"
            payload = do_search(q, source)
            self.send_json(200, payload)
        except Exception as exc:
            self.send_json(200, {"ok": False, "error": str(exc), "results": [], "count": 0})

    def handle_proxy(self):
        try:
            query = urllib.parse.urlparse(self.path).query
            target = urllib.parse.parse_qs(query).get("url", [""])[0]
            if not target.lower().startswith(("http://", "https://")):
                self.send_error(400, "bad url")
                return
            req = urllib.request.Request(target, headers={"User-Agent": BROWSER_UA, "Accept": "*/*"})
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