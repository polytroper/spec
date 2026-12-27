"""Dev-only WSGI middleware that auto-starts `spec dev` and proxies /~spec/."""

import os
import re
import subprocess
import threading
import time
import urllib.error
import urllib.request


_TILDE_RE = re.compile(r"^/%7[eE]")


class SpecDevMiddleware:
    """Wrap any WSGI app (Flask, Django, FastAPI-via-WSGI) to serve /~spec/ locally."""

    def __init__(self, app, root_dir=".", base_path="/~spec", port=4121, auto_sync=True):
        self.app = app
        self.root_dir = os.path.abspath(root_dir)
        self.base_path = base_path.rstrip("/")
        self.port = int(port)
        self.auto_sync = auto_sync
        self._lock = threading.Lock()
        self._proc = None

    def _normalize_path(self, path):
        return _TILDE_RE.sub("/~", path or "/")

    def _spec_cmd(self):
        vendored = os.path.join(self.root_dir, "vendor", "spec", "bin", "spec")
        if os.path.isfile(vendored) and os.access(vendored, os.X_OK):
            return [vendored]
        return ["spec"]

    def _alive(self):
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/health", timeout=0.3) as resp:
                return resp.status == 200
        except Exception:
            return False

    def _ensure_server(self):
        if self._alive():
            return
        with self._lock:
            if self._alive():
                return
            args = [
                *self._spec_cmd(),
                "dev",
                f"--dir={self.root_dir}",
                f"--base-path={self.base_path}",
                f"--port={self.port}",
            ]
            if not self.auto_sync:
                args.append("--no-sync")
            self._proc = subprocess.Popen(
                args,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            for _ in range(30):
                if self._alive():
                    return
                time.sleep(0.1)

    def __call__(self, environ, start_response):
        path = self._normalize_path(environ.get("PATH_INFO", "/"))
        if self.base_path != "/~/spec" and (path == "/~/spec" or path.startswith("/~/spec/")):
            rest = "/" if path == "/~/spec" else path[len("/~/spec"):]
            qs = environ.get("QUERY_STRING", "")
            loc = f"{self.base_path}{rest}" + (f"?{qs}" if qs else "")
            start_response("301 Moved Permanently", [("Location", loc), ("Content-Type", "text/plain; charset=utf-8")])
            return [b""]
        if path != self.base_path and not path.startswith(f"{self.base_path}/"):
            return self.app(environ, start_response)

        try:
            self._ensure_server()
            qs = environ.get("QUERY_STRING", "")
            target = f"http://127.0.0.1:{self.port}{path}" + (f"?{qs}" if qs else "")
            method = environ.get("REQUEST_METHOD", "GET").upper()
            body = None
            length = int(environ.get("CONTENT_LENGTH") or 0)
            if length > 0 and method in ("POST", "PUT", "PATCH"):
                body = environ["wsgi.input"].read(length)
            headers = {}
            if environ.get("CONTENT_TYPE"):
                headers["Content-Type"] = environ["CONTENT_TYPE"]
            if environ.get("HTTP_HOST"):
                headers["Host"] = environ["HTTP_HOST"]
            if environ.get("HTTP_ORIGIN"):
                headers["Origin"] = environ["HTTP_ORIGIN"]
            req = urllib.request.Request(target, data=body, headers=headers, method=method)
            try:
                with urllib.request.urlopen(req, timeout=10) as resp:
                    resp_body = resp.read()
                    resp_headers = [
                        (k, v)
                        for k, v in resp.headers.items()
                        if k.lower() not in ("transfer-encoding", "connection")
                    ]
                    start_response(f"{resp.status} {resp.reason}", resp_headers)
                    return [resp_body]
            except urllib.error.HTTPError as err:
                resp_body = err.read()
                start_response(f"{err.code} {err.reason}", [("Content-Type", "text/plain; charset=utf-8")])
                return [resp_body]
        except Exception as err:
            start_response("502 Bad Gateway", [("Content-Type", "text/plain; charset=utf-8")])
            return [f"spec dev proxy unavailable: {err}\n".encode("utf-8")]
