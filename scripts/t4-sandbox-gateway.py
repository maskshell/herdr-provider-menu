#!/usr/bin/env python3
# T4 sandbox walkthrough — the fake pool gateway. Plays BOTH the pool server
# on the asserted endpoint and the joined client's loopback gateway (the
# sandbox profile points at 127.0.0.1:3425, so one listener serves both
# legs). Fixture keys: admin mk-sandbox (Management API), launch gk-sandbox
# (gateway /v1/models); the model namespace is prefixed nas/ so the P3
# check sees the pool. Usage: t4-sandbox-gateway.py [port]
import json, sys
from http.server import BaseHTTPRequestHandler, HTTPServer

ADMIN, LAUNCH = "mk-sandbox", "gk-sandbox"
MODELS = ["nas/deepseek/deepseek-chat", "nas/relay/gpt-5.5"]
PROVIDERS = [{"id": "deepseek", "name": "DeepSeek", "models": ["nas/deepseek/deepseek-chat"]},
             {"id": "relay", "name": "My Relay", "models": ["nas/relay/gpt-5.5"]}]
GROUPS = [{"id": "office", "name": "Office", "members": ["nas/deepseek/deepseek-chat"]}]

class H(BaseHTTPRequestHandler):
    def _send(self, code, body):
        self.send_response(code)
        self.send_header("content-type", "application/json")
        self.end_headers()
        self.wfile.write((json.dumps(body) + "\n").encode())
    def do_GET(self):
        a = self.headers.get("authorization") or ""
        key = a[7:].strip() if a.startswith("Bearer ") else ""
        if self.path.startswith("/v1/models"):
            if key != LAUNCH: return self._send(401, {"error": "unauthorized"})
            return self._send(200, {"data": [{"id": m} for m in MODELS]})
        if self.path.startswith("/v1/magpie/limit"):
            if key != LAUNCH: return self._send(401, {"error": "unauthorized"})
            return self._send(200, {"quotas": True})
        if self.path.startswith("/v1/magpie/admin/providers"):
            if key != ADMIN: return self._send(401, {"error": "unauthorized"})
            return self._send(200, PROVIDERS)
        if self.path.startswith("/v1/magpie/admin/routing-groups"):
            if key != ADMIN: return self._send(401, {"error": "unauthorized"})
            return self._send(200, GROUPS)
        return self._send(404, {"error": "not-found"})
    def log_message(self, *a): pass

HTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 3425), H).serve_forever()
