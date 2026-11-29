import os, io, json, re
def boot(dbfile):
    if os.path.exists(dbfile): os.remove(dbfile)
    os.environ["RPG_DB"] = dbfile
    import server; server.init_db()
    class Fake(server.H):
        def __init__(s, method, path, body, cookie):
            s.path = path; s.headers = {"Cookie": cookie or "", "Content-Length": str(len(body))}; s.rfile = io.BytesIO(body); s.wfile = io.BytesIO(); s.hdrs = []; s.code = None
        def send_response(s, c, *a): s.code = c
        def send_header(s, k, v): s.hdrs.append((k, v))
        def end_headers(s): pass
    class C:
        def __init__(s): s.ck = ""
        def __call__(s, m, u, b=None):
            raw = json.dumps(b).encode() if b is not None else b""
            f = Fake(m, "/api/" + u, raw, s.ck); f.handle_any(m)
            for k, v in f.hdrs:
                if k == "Set-Cookie":
                    mm = re.search(r"sid=([a-f0-9]+)", v); s.ck = "sid=" + mm.group(1) if mm else ""
            out = f.wfile.getvalue(); return f.code, (json.loads(out) if out else None)
    return server, C
RESULTS = {"ok": 0, "fail": 0}
def check(label, got, exp=True):
    good = got == exp; RESULTS["ok" if good else "fail"] += 1
    print(("OK   " if good else "FAIL ") + label + ("" if good else f"  -> obteve {got!r}, esperado {exp!r}"))
def summary():
    print(f"\n{RESULTS['ok']} ok, {RESULTS['fail']} falhas"); return RESULTS["fail"]
