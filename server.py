#!/usr/bin/env python3
"""Falha Crítica - plataforma de RPG de mesa. Python puro (stdlib): HTTP + SQLite + SSE."""
import json, os, re, sqlite3, secrets, hashlib, hmac, random, time, threading, queue, mimetypes, sys
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs
from datetime import datetime, timezone

BASE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(BASE, "static")
DB_PATH = os.environ.get("RPG_DB", os.path.join(BASE, "data.db"))
SYSTEMS = {s["id"]: s for s in json.load(open(os.path.join(STATIC, "systems.json"), encoding="utf-8"))}
MAX_CHARS = 20
DICE = {2, 4, 6, 8, 10, 12, 20, 100}
MAX_DICE = 100
LIBRARY = json.load(open(os.path.join(STATIC, "library.json"), encoding="utf-8")) if os.path.exists(os.path.join(STATIC, "library.json")) else {}
_local = threading.local()
lock = threading.Lock()

def db():
    c = getattr(_local, "c", None)
    if c is None:
        c = sqlite3.connect(DB_PATH, timeout=30)
        c.row_factory = sqlite3.Row
        c.execute("PRAGMA journal_mode=WAL"); c.execute("PRAGMA foreign_keys=ON")
        _local.c = c
    return c

def init_db():
    db().executescript("""
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, name TEXT, pw TEXT, settings TEXT DEFAULT '{}', created TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER, created TEXT);
CREATE TABLE IF NOT EXISTS characters(id INTEGER PRIMARY KEY, user_id INTEGER, system TEXT, name TEXT, data TEXT, created TEXT, updated TEXT);
CREATE TABLE IF NOT EXISTS campaigns(id INTEGER PRIMARY KEY, owner_id INTEGER, name TEXT, system TEXT, description TEXT, cover TEXT, invite TEXT UNIQUE, settings TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS members(campaign_id INTEGER, user_id INTEGER, status TEXT, can_roll INTEGER DEFAULT 1, can_chat INTEGER DEFAULT 1, character_id INTEGER, joined TEXT, PRIMARY KEY(campaign_id,user_id));
CREATE TABLE IF NOT EXISTS rolls(id INTEGER PRIMARY KEY, user_id INTEGER, campaign_id INTEGER, character_id INTEGER, character_name TEXT, player_name TEXT, label TEXT, dice TEXT, modifier INTEGER, total INTEGER, detail TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS chat(id INTEGER PRIMARY KEY, campaign_id INTEGER, user_id INTEGER, name TEXT, text TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS log(id INTEGER PRIMARY KEY, campaign_id INTEGER, text TEXT, created TEXT);
CREATE TABLE IF NOT EXISTS char_log(id INTEGER PRIMARY KEY, character_id INTEGER, user_id INTEGER, actor TEXT, kind TEXT, resource TEXT, before INTEGER, after INTEGER, text TEXT, created TEXT);
""")
    try: db().execute("ALTER TABLE characters ADD COLUMN locked INTEGER DEFAULT 0")
    except sqlite3.OperationalError: pass
    db().commit()

def now(): return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
def hash_pw(pw, salt=None):
    salt = salt or secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac("sha256", pw.encode(), bytes.fromhex(salt), 200000).hex()
    return f"{salt}${h}"
def check_pw(pw, stored):
    salt, _ = stored.split("$"); return hmac.compare_digest(hash_pw(pw, salt), stored)

# ---------- realtime (SSE) ----------
subs = {}  # campaign_id -> {queue: user_id}
subs_lock = threading.Lock()
def publish(cid, event, data, only_roles=None):
    with subs_lock:
        targets = list(subs.get(cid, {}).items())
    for q, (uid, is_master, see_rolls, see_sheets) in targets:
        if event == "roll" and not (is_master or see_rolls or data.get("user_id") == uid): continue
        if event == "char" and not (is_master or see_sheets or data.get("user_id") == uid): continue
        q.put((event, data))
def online(cid):
    with subs_lock:
        return sorted({v[0] for v in subs.get(cid, {}).values()})
def add_log(cid, text):
    c = db(); c.execute("INSERT INTO log(campaign_id,text,created) VALUES(?,?,?)", (cid, text, now())); c.commit()
    publish(cid, "log", {"text": text, "created": now()})

# ---------- dice ----------
def roll_dice(groups, mod, rule, target=None, die_for_kob=None):
    """groups: [{n,faces}] -> (results list, total, detail). Authoritative server roll."""
    results, detail = [], {}
    if rule == "ordem_pool":
        n = groups[0]["n"]; faces = 20
        rolls = [random.randint(1, 20) for _ in range(max(n, 2) if n <= 0 else n)]
        pick = min(rolls) if n <= 0 else max(rolls)
        results = [{"faces": 20, "values": rolls}]
        total = pick + mod; detail = {"rule": "ordem", "kept": pick, "mode": "menor de 2d20" if n <= 0 else "maior de %dd20" % n}
        crit = pick == 20
        detail["note"] = "Crítico!" if crit else ("Falha crítica (1)" if pick == 1 else "")
        return results, total, detail
    if rule == "kob":
        faces = groups[0]["faces"]; vals = []; chain = 0
        while True:
            v = random.randint(1, faces); vals.append(v); chain += v
            if v != faces or len(vals) >= 10: break
        results = [{"faces": faces, "values": vals}]
        detail = {"rule": "kob", "exploded": len(vals) > 1}
        return results, chain + mod, detail
    total = mod
    for g in groups:
        vals = [random.randint(1, g["faces"]) for _ in range(g["n"])]
        results.append({"faces": g["faces"], "values": vals}); total += sum(vals)
    if rule == "d100" and target is not None and len(groups) == 1 and groups[0]["faces"] == 100 and groups[0]["n"] == 1:
        v = results[0]["values"][0]
        lvl = "Falha desastrosa" if (v == 100 or (v >= 96 and target < 50)) else "Falha"
        if v == 1: lvl = "Sucesso crítico"
        elif v <= target // 5: lvl = "Sucesso extremo"
        elif v <= target // 2: lvl = "Sucesso difícil"
        elif v <= target: lvl = "Sucesso"
        detail = {"rule": "d100", "target": target, "level": lvl}
    elif rule in ("d20mod", "d20flat") and len(groups) == 1 and groups[0]["faces"] == 20 and groups[0]["n"] == 1:
        v = results[0]["values"][0]
        detail = {"rule": rule, "note": "Crítico natural!" if v == 20 else ("Falha crítica natural" if v == 1 else "")}
    return results, total, detail

# ---------- helpers ----------
def row(r): return dict(r) if r else None
def user_public(u): return {"id": u["id"], "name": u["name"], "email": u["email"], "settings": json.loads(u["settings"] or "{}")}
def member_of(cid, uid):
    return row(db().execute("SELECT * FROM members WHERE campaign_id=? AND user_id=?", (cid, uid)).fetchone())
def campaign_perms(c, uid):
    """returns (campaign dict, is_master, member)"""
    cp = row(db().execute("SELECT * FROM campaigns WHERE id=?", (c,)).fetchone())
    if not cp: return None, False, None
    cp["settings"] = json.loads(cp["settings"] or "{}")
    m = member_of(c, uid)
    return cp, cp["owner_id"] == uid, m
def char_out(r, full=True):
    d = row(r); d["data"] = json.loads(d["data"]); d["locked"] = bool(d.get("locked")); return d


# ---------- regras no servidor (protege PV/SAN/PE etc. contra edição direta) ----------
def num(x):
    try: return int(float(x))
    except Exception: return 0
def mod5(v): return (num(v) - 10) // 2
DND_RACES_PY = {
    "Anão": {"Constituição": 2}, "Elfo": {"Destreza": 2}, "Halfling": {"Destreza": 2},
    "Humano": {"Força": 1, "Destreza": 1, "Constituição": 1, "Inteligência": 1, "Sabedoria": 1, "Carisma": 1},
    "Draconato": {"Força": 2, "Carisma": 1}, "Gnomo": {"Inteligência": 2}, "Meio-Elfo": {"Carisma": 2, "_free": 2},
    "Meio-Orc": {"Força": 2, "Constituição": 1}, "Tiefling": {"Inteligência": 1, "Carisma": 2}}
DND_CAST = {"Bárbaro": None, "Bardo": "Carisma", "Clérigo": "Sabedoria", "Druida": "Sabedoria", "Guerreiro": None, "Ladino": None, "Mago": "Inteligência",
            "Monge": None, "Paladino": "Carisma", "Patrulheiro": "Sabedoria", "Feiticeiro": "Carisma", "Bruxo": "Carisma"}
ORDEM_ATTRS = ["Agilidade", "Força", "Intelecto", "Presença", "Vigor"]
DND_ATTRS = ["Força", "Destreza", "Constituição", "Inteligência", "Sabedoria", "Carisma"]
PB_COST = {8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9}
PROT = ("name", "attributes", "skills", "build", "resources", "info", "known")

def derive(sysid, d):
    """Recalcula atributos finais e máximos dos recursos pelas regras do sistema. None se a ficha é manual."""
    cr = SYSTEMS[sysid].get("creation") or {}; kind = cr.get("kind"); b = d.get("build") or {}
    if not b.get("on"): return None
    attrs = {a.get("name"): num(a.get("value")) for a in d.get("attributes", [])}; maxes = {}; sk = {k.get("name"): num(k.get("value")) for k in d.get("skills", [])}
    if kind == "ordem":
        base, inc = b.get("base") or {}, b.get("inc") or {}
        attrs = {n: num(base.get(n)) + num(inc.get(n)) for n in ORDEM_ATTRS}
        cl = cr["classes"].get(b.get("cls"))
        if cl:
            nex = max(5, min(99, num(b.get("nex")) or 5)); gains = 19 if nex >= 99 else max(0, nex // 5 - 1)
            transc = (b.get("powers") or []).count("Transcender")
            maxes = {"Pontos de Vida": cl["hp"][0] + attrs["Vigor"] + gains * (cl["hp"][1] + attrs["Vigor"]),
                     "Pontos de Esforço": cl["pe"][0] + attrs["Presença"] + gains * (cl["pe"][1] + attrs["Presença"]),
                     "Sanidade": cl["san"][0] + max(0, gains - transc) * cl["san"][1]}
    elif kind == "dnd":
        race = DND_RACES_PY.get(b.get("race"), {}); base = b.get("base") or {}; asi = b.get("asi") or {}
        attrs = {n: num(base.get(n)) + num(race.get(n)) + num(asi.get(n)) for n in DND_ATTRS}
        if race.get("_free"):
            for n in (b.get("extra") or [])[:race["_free"]]:
                if n in attrs: attrs[n] += 1
        hd = cr["classes"].get(b.get("cls"))
        if hd:
            L = max(1, min(20, num(b.get("level")) or 1)); con = mod5(attrs["Constituição"])
            maxes = {"Pontos de Vida": hd + con + sum(max(1, hd // 2 + 1 + con) for _ in range(2, L + 1))}
    elif kind == "cthulhu":
        maxes = {"Pontos de Vida": (attrs.get("Constituição", 0) + attrs.get("Tamanho", 0)) // 10, "Pontos de Magia": attrs.get("Poder", 0) // 5,
                 "Sanidade": 99 - sk.get("Mitos de Cthulhu", 0)}
    elif kind == "t20":
        cl = cr["classes"].get(b.get("cls"))
        if cl:
            L = max(1, min(20, num(b.get("level")) or 1)); con = attrs.get("Constituição", 0)
            maxes = {"Pontos de Vida": cl[0] + con + (L - 1) * (cl[1] + con), "Pontos de Mana": cl[2] * L}
    return attrs, maxes

def validate_build(sysid, d):
    cr = SYSTEMS[sysid].get("creation") or {}; kind = cr.get("kind"); b = d.get("build") or {}
    if not b.get("on"): return
    if kind == "ordem":
        base = b.get("base") or {}
        if any(num(base.get(n)) > 3 or num(base.get(n)) < -1 for n in ORDEM_ATTRS) or sum(num(base.get(n)) for n in ORDEM_ATTRS) > 4 or sum(1 for n in ORDEM_ATTRS if num(base.get(n)) < 0) > 1:
            raise HttpErr(400, "Atributos fora das regras de criação (4 pontos, máximo 3, só um atributo pode ser −1).")
        nex = num(b.get("nex")) or 5; avail = sum(1 for x in (20, 50, 80, 95) if nex >= x)
        if sum(num(v) for v in (b.get("inc") or {}).values()) > avail: raise HttpErr(400, "Aumentos de atributo acima do permitido para este NEX.")
        if nex not in cr["nex"]: raise HttpErr(400, "NEX inválido.")
    if kind == "dnd":
        base = b.get("base") or {}
        if b.get("method") == "pointbuy":
            if any(num(base.get(n)) not in PB_COST for n in DND_ATTRS) or sum(PB_COST[num(base.get(n))] for n in DND_ATTRS) > 27: raise HttpErr(400, "Compra de pontos acima de 27.")
    if kind in ("dnd", "t20") and not (1 <= (num(b.get("level")) or 1) <= 20): raise HttpErr(400, "Nível inválido.")

def finalize(sysid, d):
    """Valida a criação e fixa atributos/máximos calculados. Retorna lista do que foi corrigido."""
    validate_build(sysid, d); r = derive(sysid, d); fixes = []
    if r is None: return fixes
    attrs, maxes = r
    if attrs and (d.get("build") or {}).get("on") and SYSTEMS[sysid]["creation"]["kind"] in ("ordem", "dnd"):
        for a in d.get("attributes", []):
            if a.get("name") in attrs and num(a.get("value")) != attrs[a["name"]]: fixes.append(a["name"]); a["value"] = attrs[a["name"]]
    for res in d.get("resources", []):
        if res.get("name") in maxes:
            m = max(0, maxes[res["name"]])
            if num(res.get("max")) != m: fixes.append(res["name"] + " (máx.)"); res["max"] = m
        if num(res.get("max")) > 0 and num(res.get("cur")) > num(res.get("max")): res["cur"] = num(res["max"])
        if num(res.get("cur")) < 0: res["cur"] = 0
    return fixes

def log_char(chid, uid, actor, kind, text, resource=None, before=None, after=None):
    c = db(); c.execute("INSERT INTO char_log(character_id,user_id,actor,kind,resource,before,after,text,created) VALUES(?,?,?,?,?,?,?,?,?)", (chid, uid, actor, kind, resource, before, after, text, now())); c.commit()
    entry = row(c.execute("SELECT * FROM char_log WHERE id=last_insert_rowid()").fetchone())
    for r in c.execute("SELECT campaign_id FROM members WHERE character_id=? AND status='active'", (chid,)).fetchall(): publish(r["campaign_id"], "charlog", entry)
    return entry
def char_masters(chid):
    return {r["owner_id"] for r in db().execute("SELECT c.owner_id FROM members m JOIN campaigns c ON c.id=m.campaign_id WHERE m.character_id=? AND m.status='active'", (chid,))}
def in_campaign(chid):
    return db().execute("SELECT 1 FROM members WHERE character_id=? AND status='active'", (chid,)).fetchone() is not None
def master_controls_resources(chid, uid):
    for r in db().execute("SELECT c.owner_id, c.settings FROM members m JOIN campaigns c ON c.id=m.campaign_id WHERE m.character_id=? AND m.status='active'", (chid,)):
        if r["owner_id"] != uid and json.loads(r["settings"] or "{}").get("resource_control") == "master": return True
    return False
def vida_res(d):
    for r in d.get("resources", []):
        if r.get("name") == "Pontos de Vida" or "vida" in (r.get("name") or "").lower(): return r
    return None
def char_level(d):
    b = d.get("build") or {}; return max(1, min(20, num(b.get("level")) or 1))

FORMULA_RE = re.compile(r"^[+-]?(\d*d\d+|\d+)([+-](\d*d\d+|\d+))*$")
def parse_formula(text, d=None):
    t = re.sub(r"\s+", "", (text or "").lower())
    if not t: raise HttpErr(400, "Fórmula vazia.")
    b = (d or {}).get("build") or {}
    if "@" in t:
        castattr = DND_CAST.get(b.get("cls")); attrs = {a["name"]: num(a["value"]) for a in (d or {}).get("attributes", [])}
        vals = {"@cast": mod5(attrs.get(castattr, 10)) if castattr else 0, "@level": char_level(d or {})}
        for k, v in vals.items(): t = t.replace(k, str(v))
        t = t.replace("+-", "-").replace("--", "+")
        if t.startswith("+") : t = t[1:]
    if not FORMULA_RE.match(t): raise HttpErr(400, "Fórmula inválida. Use algo como 3d8+2.")
    groups, mod = {}, 0
    for m in re.finditer(r"([+-]?)(?:(\d*)d(\d+)|(\d+))", t):
        sign = -1 if m.group(1) == "-" else 1
        if m.group(3):
            f, n = int(m.group(3)), int(m.group(2) or 1)
            if f not in DICE: raise HttpErr(400, f"Dado d{f} não existe (d2, d4, d6, d8, d10, d12, d20, d100).")
            if sign < 0: raise HttpErr(400, "Dados negativos não são suportados.")
            groups[f] = groups.get(f, 0) + n
        else: mod += sign * int(m.group(4))
    if not groups or sum(groups.values()) > MAX_DICE: raise HttpErr(400, f"Use de 1 a {MAX_DICE} dados por rolagem.")
    return [{"n": n, "faces": f} for f, n in groups.items()], mod

def sheet_roll_request(sysid, d, name):
    """Monta a rolagem de uma perícia/atributo pela regra do sistema (versão do servidor)."""
    rule = SYSTEMS[sysid]["rule"]; attrs = {a["name"]: num(a["value"]) for a in d.get("attributes", [])}
    sk = next((k for k in d.get("skills", []) if k.get("name") == name), None); at = None
    if sk is None and name in attrs: at, v, linked = name, attrs[name], None
    elif sk is not None: v = num(sk.get("value")); linked = attrs.get(sk.get("attr")) if sk.get("attr") in attrs else None
    else: raise HttpErr(400, f"Teste «{name}» não existe nesta ficha.")
    if rule == "d100": return {"dice": [{"n": 1, "faces": 100}], "mod": 0, "rule": "d100", "target": v}
    if rule == "d20mod": return {"dice": [{"n": 1, "faces": 20}], "mod": (mod5(v) if at else v + (mod5(linked) if linked is not None else 0)), "rule": rule}
    if rule == "d20flat": return {"dice": [{"n": 1, "faces": 20}], "mod": v + (linked or 0) if not at else v, "rule": rule}
    if rule == "ordem": return {"dice": [{"n": (v if at else (linked if linked is not None else 1)), "faces": 20}], "mod": (0 if at else v), "rule": "ordem_pool"}
    if rule == "kob": return {"dice": [{"n": 1, "faces": next((x for x in (4, 6, 8, 10, 12, 20) if x >= max(v, 4)), 20)}], "mod": 0, "rule": "kob"}
    return {"dice": [{"n": 1, "faces": 20}], "mod": 0, "rule": None}

def check_req(req, d):
    """Retorna lista de requisitos não atendidos."""
    miss = []; b = d.get("build") or {}; attrs = {a["name"]: num(a["value"]) for a in d.get("attributes", [])}
    if req.get("cls") and b.get("cls") not in req["cls"]: miss.append("classe: " + " ou ".join(req["cls"]))
    if req.get("level") and char_level(d) < req["level"]: miss.append(f"nível {req['level']}")
    if req.get("nex") and (num(b.get("nex")) or 5) < req["nex"]: miss.append(f"NEX {req['nex']}%")
    for k, v in (req.get("attr") or {}).items():
        if attrs.get(k, 0) < v: miss.append(f"{k} {v}")
    def trained(n):
        k = next((x for x in d.get("skills", []) if x.get("name") == n), None)
        return bool(k and num(k.get("value")) >= 5) if True else False
    for n in req.get("trained") or []:
        if not trained(n): miss.append("treinado em " + n)
    if req.get("trainedAny") and not any(trained(n) for n in req["trainedAny"]): miss.append("treinado em " + " ou ".join(req["trainedAny"]))
    if req.get("power") and req["power"] not in (b.get("powers") or []): miss.append("poder " + req["power"])
    return miss

def lib_entry(sysid, eid):
    return next((e for e in LIBRARY.get(sysid, []) if e["id"] == eid), None)
def is_known(entry, d):
    b = d.get("build") or {}
    if entry.get("autoKnown") and b.get("cls") in entry["autoKnown"]: return True
    return entry["id"] in (d.get("known") or []) or entry["name"] in (b.get("powers") or [])

class HttpErr(Exception):
    def __init__(s, code, msg): s.code, s.msg = code, msg

class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    def log_message(self, *a): pass

    # --- plumbing
    def user(self):
        ck = self.headers.get("Cookie", "")
        m = re.search(r"sid=([a-f0-9]+)", ck)
        if not m: return None
        r = db().execute("SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?", (m.group(1),)).fetchone()
        return r
    def need_user(self):
        u = self.user()
        if not u: raise HttpErr(401, "Faça login para continuar.")
        return u
    def body(self):
        n = int(self.headers.get("Content-Length", 0) or 0)
        if n > 3_000_000: raise HttpErr(413, "Corpo grande demais.")
        if not n: return {}
        try: return json.loads(self.rfile.read(n) or b"{}")
        except Exception: raise HttpErr(400, "JSON inválido.")
    def send_json(self, obj, code=200, headers=None):
        b = json.dumps(obj, ensure_ascii=False).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(b)))
        for k, v in (headers or {}).items(): self.send_header(k, v)
        self.end_headers(); self.wfile.write(b)
    def handle_any(self, method):
        try:
            p = urlparse(self.path); path = p.path
            if path.startswith("/api/"):
                if path.endswith("/events") and method == "GET": return self.sse(path)
                with lock:  # SQLite writes serialized: simple and safe for small/medium tables
                    res = self.route(method, path[5:].strip("/").split("/"), parse_qs(p.query))
                if isinstance(res, tuple): return self.send_json(res[0], headers=res[1])
                return self.send_json(res)
            return self.static(path)
        except HttpErr as e:
            self.send_json({"error": e.msg}, e.code)
        except (BrokenPipeError, ConnectionResetError): pass
        except Exception as e:
            import traceback; traceback.print_exc()
            try: self.send_json({"error": "Erro interno."}, 500)
            except Exception: pass
    do_GET = lambda s: s.handle_any("GET")
    do_POST = lambda s: s.handle_any("POST")
    do_PUT = lambda s: s.handle_any("PUT")
    do_DELETE = lambda s: s.handle_any("DELETE")

    def static(self, path):
        if path == "/" or not os.path.splitext(path)[1]: path = "/index.html"
        fp = os.path.normpath(os.path.join(STATIC, path.lstrip("/")))
        if not fp.startswith(STATIC) or not os.path.isfile(fp):
            self.send_json({"error": "Não encontrado"}, 404); return
        b = open(fp, "rb").read()
        self.send_response(200); self.send_header("Content-Type", (mimetypes.guess_type(fp)[0] or "application/octet-stream") + ("; charset=utf-8" if fp.endswith((".html", ".js", ".css", ".json")) else ""))
        self.send_header("Content-Length", str(len(b))); self.send_header("Cache-Control", "no-cache")
        self.end_headers(); self.wfile.write(b)

    def sse(self, path):
        u = self.need_user()
        cid = int(path.split("/")[3])
        with lock:
            cp, is_master, m = campaign_perms(cid, u["id"])
            if not cp or not (is_master or (m and m["status"] == "active")): raise HttpErr(403, "Sem acesso à campanha.")
            see_rolls = cp["settings"].get("players_see_rolls", True); see_sheets = cp["settings"].get("players_see_sheets", True)
        q = queue.Queue(); key = (u["id"], is_master, see_rolls, see_sheets)
        with subs_lock: subs.setdefault(cid, {})[q] = key
        self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive"); self.end_headers()
        publish(cid, "presence", {"online": online(cid)})
        try:
            self.wfile.write(b": hi\n\n"); self.wfile.flush()
            while True:
                try:
                    ev, data = q.get(timeout=15)
                    self.wfile.write(f"event: {ev}\ndata: {json.dumps(data, ensure_ascii=False)}\n\n".encode())
                except queue.Empty:
                    self.wfile.write(b": ping\n\n")
                self.wfile.flush()
        except Exception: pass
        finally:
            with subs_lock:
                subs.get(cid, {}).pop(q, None)
            publish(cid, "presence", {"online": online(cid)})

    # --- routes
    def route(self, method, parts, qs):
        r0 = parts[0]; c = db()
        if r0 == "systems": return list(SYSTEMS.values())
        if r0 == "library" and method == "GET":
            if len(parts) > 1:
                sid = parts[1]
                if sid not in SYSTEMS: raise HttpErr(404, "Sistema não encontrado.")
                return LIBRARY.get(sid, [])
            return {k: v for k, v in LIBRARY.items() if k != "_meta"}
        if r0 == "register" and method == "POST":
            b = self.body(); email = (b.get("email") or "").strip().lower(); name = (b.get("name") or "").strip()[:40]; pw = b.get("password") or ""
            if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email): raise HttpErr(400, "E-mail inválido.")
            if len(pw) < 6: raise HttpErr(400, "A senha precisa ter ao menos 6 caracteres.")
            if not name: raise HttpErr(400, "Informe um nome de jogador.")
            if c.execute("SELECT 1 FROM users WHERE email=?", (email,)).fetchone(): raise HttpErr(409, "E-mail já cadastrado.")
            cur = c.execute("INSERT INTO users(email,name,pw,created) VALUES(?,?,?,?)", (email, name, hash_pw(pw), now()))
            c.commit(); return self.login_ok(cur.lastrowid)
        if r0 == "login" and method == "POST":
            b = self.body(); u = c.execute("SELECT * FROM users WHERE email=?", ((b.get("email") or "").strip().lower(),)).fetchone()
            if not u or not check_pw(b.get("password") or "", u["pw"]): raise HttpErr(401, "E-mail ou senha incorretos.")
            return self.login_ok(u["id"])
        if r0 == "invite" and method == "GET" and len(parts) == 2:  # public info
            cp = row(c.execute("SELECT * FROM campaigns WHERE invite=?", (parts[1],)).fetchone())
            if not cp: raise HttpErr(404, "Convite inválido.")
            own = c.execute("SELECT name FROM users WHERE id=?", (cp["owner_id"],)).fetchone()
            s = json.loads(cp["settings"] or "{}")
            return {"name": cp["name"], "system": cp["system"], "description": cp["description"], "cover": cp["cover"], "master": own["name"], "join_mode": s.get("join_mode", "open")}
        u = self.need_user(); uid = u["id"]
        if r0 == "logout":
            m = re.search(r"sid=([a-f0-9]+)", self.headers.get("Cookie", ""))
            c.execute("DELETE FROM sessions WHERE token=?", (m.group(1),)); c.commit()
            return ({"ok": True}, {"Set-Cookie": "sid=; Path=/; Max-Age=0"})
        if r0 == "me":
            if method == "GET": return user_public(u)
            if method == "PUT":
                b = self.body(); name = (b.get("name") or u["name"]).strip()[:40] or u["name"]
                st = json.loads(u["settings"] or "{}"); st.update({k: v for k, v in (b.get("settings") or {}).items() if k in ("theme", "reduce_motion", "sound", "dice_animation", "notifications")})
                pw = u["pw"]
                if b.get("new_password"):
                    if not check_pw(b.get("old_password") or "", u["pw"]): raise HttpErr(403, "Senha atual incorreta.")
                    if len(b["new_password"]) < 6: raise HttpErr(400, "Senha nova muito curta.")
                    pw = hash_pw(b["new_password"])
                c.execute("UPDATE users SET name=?,settings=?,pw=? WHERE id=?", (name, json.dumps(st), pw, uid)); c.commit()
                return user_public(c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone())
            if method == "DELETE":
                for t in ("characters", "sessions"): c.execute(f"DELETE FROM {t} WHERE user_id=?", (uid,))
                c.execute("DELETE FROM members WHERE user_id=?", (uid,)); c.execute("DELETE FROM users WHERE id=?", (uid,)); c.commit()
                return ({"ok": True}, {"Set-Cookie": "sid=; Path=/; Max-Age=0"})
        if r0 == "characters": return self.r_chars(method, parts, qs, u)
        if r0 == "campaigns": return self.r_camps(method, parts, qs, u)
        if r0 == "rolls": return self.r_rolls(method, parts, qs, u)
        raise HttpErr(404, "Rota não encontrada.")

    def login_ok(self, uid):
        tok = secrets.token_hex(24); c = db()
        c.execute("INSERT INTO sessions VALUES(?,?,?)", (tok, uid, now())); c.commit()
        return (user_public(c.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()), {"Set-Cookie": f"sid={tok}; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000"})

    # characters
    def clean_char(self, b, base=None):
        d = b.get("data") if isinstance(b.get("data"), dict) else {}
        if len(json.dumps(d)) > 2_000_000: raise HttpErr(413, "Ficha grande demais (imagem?).")
        return d
    def r_chars(self, method, parts, qs, u):
        c = db(); uid = u["id"]
        if len(parts) == 1:
            if method == "GET":
                q = "SELECT * FROM characters WHERE user_id=?"; a = [uid]
                if qs.get("system"): q += " AND system=?"; a.append(qs["system"][0])
                return [char_out(r) for r in c.execute(q + " ORDER BY updated DESC", a)]
            if method == "POST":
                b = self.body(); sysid = b.get("system")
                if sysid not in SYSTEMS: raise HttpErr(400, "Sistema inválido.")
                n = c.execute("SELECT COUNT(*) FROM characters WHERE user_id=? AND system=?", (uid, sysid)).fetchone()[0]
                if n >= MAX_CHARS: raise HttpErr(400, f"Limite de {MAX_CHARS} fichas em {SYSTEMS[sysid]['name']} atingido.")
                d = self.clean_char(b); name = (b.get("name") or d.get("name") or "Novo personagem")[:80]; d["name"] = name
                cur = c.execute("INSERT INTO characters(user_id,system,name,data,created,updated,locked) VALUES(?,?,?,?,?,?,0)", (uid, sysid, name, json.dumps(d), now(), now())); c.commit()
                log_char(cur.lastrowid, uid, u["name"], "ficha", "Ficha criada.")
                return char_out(c.execute("SELECT * FROM characters WHERE id=?", (cur.lastrowid,)).fetchone())
            raise HttpErr(405, "Método não permitido.")
        cid = int(parts[1]); ch = c.execute("SELECT * FROM characters WHERE id=?", (cid,)).fetchone()
        if not ch: raise HttpErr(404, "Ficha não encontrada.")
        owner = ch["user_id"] == uid; master = uid in char_masters(cid); sub = parts[2] if len(parts) > 2 else None
        sysid = ch["system"]; data = json.loads(ch["data"]); locked = bool(ch["locked"])
        def save(d, nm=None):
            c.execute("UPDATE characters SET name=?, data=?, updated=? WHERE id=?", (nm or ch["name"], json.dumps(d), now(), cid)); c.commit()
            for r in c.execute("SELECT campaign_id FROM members WHERE character_id=? AND status='active'", (cid,)).fetchall():
                publish(r["campaign_id"], "char", {"id": cid, "user_id": ch["user_id"], "name": nm or ch["name"], "data": d})
        if sub is None:
            if method == "GET":
                if not (owner or master or self.can_view_char(ch, uid)): raise HttpErr(403, "Sem permissão.")
                out = char_out(ch); out["can_edit"] = owner or master; out["is_master"] = master; out["in_campaign"] = in_campaign(cid); return out
            if method == "PUT":
                if not (owner or master): raise HttpErr(403, "Esta ficha pertence a outro jogador.")
                b = self.body(); d = self.clean_char(b); ignored = []
                if locked and not master:      # dono: campos protegidos voltam ao valor guardado no servidor
                    for k in PROT:
                        if k == "name": continue
                        if k in data:
                            if d.get(k) != data[k]: ignored.append(k)
                            d[k] = data[k]
                        elif k in d: ignored.append(k); d.pop(k)
                    name = ch["name"]
                    if (b.get("name") or d.get("name") or ch["name"]) != ch["name"]: ignored.append("name")
                    d["name"] = name
                else:
                    name = (b.get("name") or d.get("name") or ch["name"])[:80]; d["name"] = name
                    if locked:                  # mestre editando ficha travada: recalcula pelo sistema
                        fixes = finalize(sysid, d)
                        changed = [k for k in PROT if d.get(k) != data.get(k)]
                        if changed: log_char(cid, uid, u["name"] + " (mestre)", "ficha", "Mestre editou: " + ", ".join(changed) + ("." if not fixes else ". Valores recalculados: " + ", ".join(fixes) + "."))
                save(d, name)
                if ignored: log_char(cid, uid, u["name"], "bloqueio", "Tentativa de alterar campo protegido bloqueada: " + ", ".join(sorted(set(ignored))) + ".")
                return {"ok": True, "updated": now(), "locked": locked, "ignored": sorted(set(ignored)), "data": d if (ignored or locked) else None}
            if method == "DELETE":
                if not owner: raise HttpErr(403, "Somente o dono apaga a ficha.")
                c.execute("UPDATE members SET character_id=NULL WHERE character_id=?", (cid,)); c.execute("DELETE FROM char_log WHERE character_id=?", (cid,))
                c.execute("DELETE FROM characters WHERE id=?", (cid,)); c.commit(); return {"ok": True}
            raise HttpErr(405, "Método não permitido.")
        if sub == "duplicate" and method == "POST":
            if not owner: raise HttpErr(403, "Somente o dono duplica a ficha.")
            n = c.execute("SELECT COUNT(*) FROM characters WHERE user_id=? AND system=?", (uid, sysid)).fetchone()[0]
            if n >= MAX_CHARS: raise HttpErr(400, f"Limite de {MAX_CHARS} fichas em {SYSTEMS[sysid]['name']} atingido.")
            d = dict(data); d["name"] = (ch["name"] + " (cópia)")[:80]
            cur = c.execute("INSERT INTO characters(user_id,system,name,data,created,updated,locked) VALUES(?,?,?,?,?,?,0)", (uid, sysid, d["name"], json.dumps(d), now(), now())); c.commit()
            return char_out(c.execute("SELECT * FROM characters WHERE id=?", (cur.lastrowid,)).fetchone())
        if sub == "log" and method == "GET":
            if not (owner or master or self.can_view_char(ch, uid)): raise HttpErr(403, "Sem permissão.")
            return [row(r) for r in c.execute("SELECT * FROM char_log WHERE character_id=? ORDER BY id DESC LIMIT 200", (cid,))]
        if sub == "learn" and method == "POST":
            if not (owner or master): raise HttpErr(403, "Só o dono ou o mestre pode editar habilidades.")
            if locked and not master: raise HttpErr(403, "Ficha travada: peça ao mestre para aprovar a habilidade.")
            entry = lib_entry(sysid, (self.body() or {}).get("lib"))
            if not entry: raise HttpErr(404, "Habilidade não encontrada na biblioteca.")
            missing = check_req(entry.get("req") or {}, data)
            if missing: raise HttpErr(400, "Requisitos não atendidos: " + "; ".join(missing) + ".")
            data["known"] = list(dict.fromkeys((data.get("known") or []) + [entry["id"]]))
            save(data); log_char(cid, uid, u["name"] + (" (mestre)" if master and not owner else ""), "ficha", "Habilidade adicionada: " + entry["name"] + ".")
            return {"ok": True, "known": data["known"]}
        if sub == "unlearn" and method == "POST":
            if not (owner or master): raise HttpErr(403, "Só o dono ou o mestre pode editar habilidades.")
            if locked and not master: raise HttpErr(403, "Ficha travada: peça ao mestre para alterar habilidades.")
            entry = lib_entry(sysid, (self.body() or {}).get("lib"))
            if not entry: raise HttpErr(404, "Habilidade não encontrada na biblioteca.")
            data["known"] = [x for x in (data.get("known") or []) if x != entry["id"]]
            save(data); log_char(cid, uid, u["name"] + (" (mestre)" if master and not owner else ""), "ficha", "Habilidade removida: " + entry["name"] + ".")
            return {"ok": True, "known": data["known"]}
        if not (owner or master): raise HttpErr(403, "Esta ficha pertence a outro jogador.")
        if sub == "lock" and method == "POST":
            want = bool(self.body().get("locked"))
            if want:
                d = dict(data); fixes = finalize(sysid, d)
                c.execute("UPDATE characters SET data=?, locked=1, updated=? WHERE id=?", (json.dumps(d), now(), cid)); c.commit()
                log_char(cid, uid, u["name"] + (" (mestre)" if master and not owner else ""), "ficha", "Ficha travada." + (" Valores recalculados: " + ", ".join(fixes) + "." if fixes else ""))
            else:
                if not master and in_campaign(cid): raise HttpErr(403, "Esta ficha está em uma campanha: só o mestre pode destravá-la.")
                c.execute("UPDATE characters SET locked=0, updated=? WHERE id=?", (now(), cid)); c.commit()
                log_char(cid, uid, u["name"] + (" (mestre)" if master and not owner else ""), "ficha", "Ficha destravada para edição.")
            out = char_out(c.execute("SELECT * FROM characters WHERE id=?", (cid,)).fetchone()); out["in_campaign"] = in_campaign(cid); return out
        if sub == "resource" and method == "POST":
            b = self.body(); name = b.get("name"); res = next((r for r in data.get("resources", []) if r.get("name") == name), None)
            if not res: raise HttpErr(404, "Recurso não encontrado na ficha.")
            if not master and master_controls_resources(cid, uid): raise HttpErr(403, "O mestre controla os recursos nesta campanha.")
            before = num(res.get("cur")); mx = num(res.get("max")); reason = (b.get("reason") or "")[:100]
            if b.get("roll_id"):
                if locked and not master: raise HttpErr(403, "Ficha travada: peça ao mestre para aplicar este resultado.")
                rr = c.execute("SELECT * FROM rolls WHERE id=? AND user_id=? AND character_id=?", (num(b["roll_id"]), uid, cid)).fetchone()
                if not rr: raise HttpErr(404, "Rolagem não encontrada para esta ficha.")
                det = json.loads(rr["detail"] or "{}")
                if det.get("applied"): raise HttpErr(400, "Esta rolagem já foi aplicada.")
                sign = -1 if b.get("sign") == -1 else 1; det["applied"] = True
                c.execute("UPDATE rolls SET detail=? WHERE id=?", (json.dumps(det), rr["id"])); c.commit()
                after = before + sign * max(0, rr["total"]); reason = reason or rr["label"]
            elif "set" in b:
                if not (master or not locked): raise HttpErr(403, "Somente o mestre define o valor exato de um recurso de ficha travada.")
                after = num(b["set"])
            else:
                dl = max(-999, min(999, num(b.get("delta"))))
                if dl == 0: raise HttpErr(400, "Informe um valor diferente de zero.")
                after = before + dl
            after = max(0, min(mx, after) if mx > 0 else after)
            res["cur"] = after; save(data)
            low = (name or "").lower(); delta = after - before
            kind = "sanidade" if "sanidade" in low else ("dano" if delta < 0 else "cura") if ("vida" in low) else "recurso"
            sign = f"+{delta}" if delta > 0 else str(delta)
            who = u["name"] + (" (mestre)" if master and not owner else "")
            txt = f"{name}: {before} → {after} ({sign})" + (f" — {reason}" if reason else "")
            entry = log_char(cid, uid, who, kind, txt, name, before, after)
            return {"resource": res, "resources": data["resources"], "entry": entry}
        if sub == "use" and method == "POST":
            return self.use_ability(u, ch, data, owner, master, self.body())
        raise HttpErr(404, "Rota não encontrada.")

    def use_ability(self, u, ch, d, owner, master, b):
        c = db(); uid = u["id"]; cid = ch["id"]; sysid = ch["system"]; locked = bool(ch["locked"])
        if not master and master_controls_resources(cid, uid): raise HttpErr(403, "O mestre controla os recursos nesta campanha.")
        ab = None; is_lib = False
        if b.get("lib"):
            ab = lib_entry(sysid, b["lib"]); is_lib = True
            if not ab: raise HttpErr(404, "Habilidade não encontrada na biblioteca.")
            if not is_known(ab, d): raise HttpErr(400, "Seu personagem ainda não aprendeu esta habilidade.")
            miss = check_req(ab.get("req") or {}, d)
            if miss: raise HttpErr(400, "Requisitos não atendidos: " + "; ".join(miss) + ".")
        else:
            lst = d.get("abilities") or []; i = num(b.get("index"))
            if not (0 <= i < len(lst)): raise HttpErr(404, "Habilidade não encontrada.")
            ab = lst[i]
        name = ab.get("name") or "Habilidade"; L = char_level(d); nex = num((d.get("build") or {}).get("nex")) or 5
        costRes = ab.get("costRes"); costAmt = num(ab.get("costAmt"))
        if ab.get("costByNex"):
            for lim, val in ab["costByNex"]:
                if nex >= lim: costAmt = val
        out = {"ability": name, "cost": None, "test": None, "effect": None, "applied": None, "note": ab.get("note") or ""}
        campaign_id = b.get("campaign_id") or None
        if costRes and costAmt > 0:
            res = next((r for r in d.get("resources", []) if r.get("name") == costRes), None)
            if not res: raise HttpErr(400, f"A ficha não tem o recurso «{costRes}».")
            if num(res.get("cur")) < costAmt: raise HttpErr(400, f"Recursos insuficientes: {costRes} {num(res.get('cur'))}/{costAmt} necessários.")
        formula = ab.get("dice") or ""
        if ab.get("scale"):
            for lim, f in ab["scale"]:
                if L >= lim: formula = f
        groups = mod = None
        if formula: groups, mod = parse_formula(formula, d)       # valida antes de gastar qualquer recurso
        testreq = sheet_roll_request(sysid, d, ab["test"]) if ab.get("test") else None
        if costRes and costAmt > 0:
            before = num(res["cur"]); res["cur"] = before - costAmt
            out["cost"] = {"resource": costRes, "amount": costAmt, "before": before, "after": res["cur"]}
            log_char(cid, uid, u["name"], "sanidade" if "sanidade" in costRes.lower() else "recurso", f"{costRes}: {before} → {res['cur']} (−{costAmt}) — usou {name}", costRes, before, res["cur"])
        if testreq:
            out["test"] = self.make_roll(u, {"dice": testreq["dice"], "modifier": testreq["mod"], "rule": testreq["rule"], "target": testreq.get("target"), "label": f"Teste: {ab['test']} ({name})", "character_id": cid, "campaign_id": campaign_id})
        if groups:
            out["effect"] = self.make_roll(u, {"dice": groups, "modifier": mod, "label": f"{name} ({ {'damage': 'dano', 'heal': 'cura'}.get(ab.get('effectType'), 'efeito') })", "character_id": cid, "campaign_id": campaign_id})
            if ab.get("effectType") == "heal" and not is_lib and locked and not master:
                out["note"] = "Cura de habilidade manual em ficha travada não é aplicada automaticamente: peça ao mestre para registrar."
            elif ab.get("effectType") == "heal":
                hp = vida_res(d)
                if hp:
                    before = num(hp.get("cur")); hp["cur"] = min(num(hp.get("max")) or before + out["effect"]["total"], before + max(0, out["effect"]["total"]))
                    out["applied"] = {"resource": hp["name"], "before": before, "after": hp["cur"]}
                    log_char(cid, uid, u["name"], "cura", f"{hp['name']}: {before} → {hp['cur']} (+{hp['cur'] - before}) — {name}", hp["name"], before, hp["cur"])
            elif ab.get("effectType") == "damage":
                log_char(cid, uid, u["name"], "rolagem", f"{name}: causou {out['effect']['total']} de dano (rolagem {formula})")
        if not groups and not testreq: log_char(cid, uid, u["name"], "uso", f"Usou {name}" + (f" (−{costAmt} {costRes})" if out["cost"] else ""))
        c.execute("UPDATE characters SET data=?, updated=? WHERE id=?", (json.dumps(d), now(), cid)); c.commit()
        for r in c.execute("SELECT campaign_id FROM members WHERE character_id=? AND status='active'", (cid,)).fetchall(): publish(r["campaign_id"], "char", {"id": cid, "user_id": ch["user_id"], "name": ch["name"], "data": d})
        out["resources"] = d.get("resources", [])
        return out

    def can_view_char(self, ch, uid):
        for r in db().execute("SELECT c.*, m.status AS ms FROM members m JOIN campaigns c ON c.id=m.campaign_id WHERE m.character_id=? AND m.status='active'", (ch["id"],)):
            s = json.loads(r["settings"] or "{}")
            if r["owner_id"] == uid: return True
            me = member_of(r["id"], uid)
            if me and me["status"] == "active" and s.get("players_see_sheets", True): return True
        return False
    def broadcast_char(self, cid, uid, name, d):
        for r in db().execute("SELECT campaign_id FROM members WHERE character_id=? AND status='active'", (cid,)):
            publish(r["campaign_id"], "char", {"id": cid, "user_id": uid, "name": name, "data": d})

    # campaigns
    def clean_settings(self, s, old=None):
        o = dict(old or {"join_mode": "open", "players_see_rolls": True, "players_see_sheets": True, "players_chat": True, "resource_control": "player"})
        s = s or {}
        if s.get("join_mode") in ("open", "approval"): o["join_mode"] = s["join_mode"]
        if s.get("resource_control") in ("player", "master"): o["resource_control"] = s["resource_control"]
        for k in ("players_see_rolls", "players_see_sheets", "players_chat"):
            if k in s: o[k] = bool(s[k])
        return o
    def camp_full(self, cp, uid):
        c = db(); mem = []
        for r in c.execute("SELECT m.*, u.name AS pname FROM members m JOIN users u ON u.id=m.user_id WHERE campaign_id=?", (cp["id"],)):
            d = row(r); chn = c.execute("SELECT id,name,system FROM characters WHERE id=?", (d["character_id"],)).fetchone() if d["character_id"] else None
            d["character"] = row(chn); mem.append(d)
        own = c.execute("SELECT name FROM users WHERE id=?", (cp["owner_id"],)).fetchone()
        out = dict(cp); out["master_name"] = own["name"]; out["members"] = mem; out["online"] = online(cp["id"])
        out["is_master"] = cp["owner_id"] == uid
        if not out["is_master"]: out.pop("invite", None) if False else None
        return out
    def r_camps(self, method, parts, qs, u):
        c = db(); uid = u["id"]
        if len(parts) == 1:
            if method == "GET":
                rows = c.execute("SELECT c.* FROM campaigns c WHERE c.owner_id=? OR c.id IN (SELECT campaign_id FROM members WHERE user_id=? AND status IN ('active','pending')) ORDER BY c.id DESC", (uid, uid)).fetchall()
                out = []
                for r in rows:
                    cp = row(r); cp["settings"] = json.loads(cp["settings"]); m = member_of(cp["id"], uid)
                    cp["is_master"] = cp["owner_id"] == uid; cp["my_status"] = "master" if cp["is_master"] else m["status"]
                    cp["players"] = c.execute("SELECT COUNT(*) FROM members WHERE campaign_id=? AND status='active'", (cp["id"],)).fetchone()[0]
                    cp["master_name"] = c.execute("SELECT name FROM users WHERE id=?", (cp["owner_id"],)).fetchone()["name"]
                    out.append(cp)
                return out
            if method == "POST":
                b = self.body(); name = (b.get("name") or "").strip()[:80]
                if not name: raise HttpErr(400, "Dê um nome à campanha.")
                if b.get("system") not in SYSTEMS: raise HttpErr(400, "Sistema inválido.")
                if len(b.get("cover") or "") > 1_500_000: raise HttpErr(413, "Imagem de capa grande demais.")
                inv = secrets.token_urlsafe(8)
                cur = c.execute("INSERT INTO campaigns(owner_id,name,system,description,cover,invite,settings,created) VALUES(?,?,?,?,?,?,?,?)",
                    (uid, name, b["system"], (b.get("description") or "")[:2000], b.get("cover") or "", inv, json.dumps(self.clean_settings(b.get("settings"))), now()))
                c.commit(); add_log(cur.lastrowid, f"Campanha criada por {u['name']}.")
                return {"id": cur.lastrowid, "invite": inv}
        if parts[1] == "join" and method == "POST":  # /campaigns/join {invite}
            b = self.body(); cp = row(c.execute("SELECT * FROM campaigns WHERE invite=?", (b.get("invite"),)).fetchone())
            if not cp: raise HttpErr(404, "Convite inválido.")
            s = json.loads(cp["settings"]); m = member_of(cp["id"], uid)
            if cp["owner_id"] == uid: return {"id": cp["id"], "status": "master"}
            if m: return {"id": cp["id"], "status": m["status"]}
            st = "active" if s.get("join_mode", "open") == "open" else "pending"
            c.execute("INSERT INTO members(campaign_id,user_id,status,joined) VALUES(?,?,?,?)", (cp["id"], uid, st, now())); c.commit()
            add_log(cp["id"], f"{u['name']} " + ("entrou na campanha." if st == "active" else "pediu para entrar."))
            publish(cp["id"], "members", {}); return {"id": cp["id"], "status": st}
        cid = int(parts[1]); cp, is_master, m = campaign_perms(cid, uid)
        if not cp: raise HttpErr(404, "Campanha não encontrada.")
        active = is_master or (m and m["status"] == "active")
        sub = parts[2] if len(parts) > 2 else None
        if sub is None:
            if method == "GET":
                if not active and not m: raise HttpErr(403, "Sem acesso.")
                out = self.camp_full(cp, uid)
                if not is_master: out.pop("invite", None)
                out["my_member"] = m; return out
            if not is_master: raise HttpErr(403, "Apenas o mestre pode alterar a campanha.")
            if method == "PUT":
                b = self.body()
                if len(b.get("cover") or "") > 1_500_000: raise HttpErr(413, "Imagem de capa grande demais.")
                c.execute("UPDATE campaigns SET name=?,description=?,cover=?,settings=? WHERE id=?", ((b.get("name") or cp["name"])[:80], (b.get("description", cp["description"]))[:2000], b.get("cover", cp["cover"]), json.dumps(self.clean_settings(b.get("settings"), cp["settings"])), cid)); c.commit()
                add_log(cid, "O mestre atualizou as configurações."); publish(cid, "members", {}); return {"ok": True}
            if method == "DELETE":
                for t in ("members", "rolls", "chat", "log"): c.execute(f"DELETE FROM {t} WHERE campaign_id=?", (cid,))
                c.execute("DELETE FROM campaigns WHERE id=?", (cid,)); c.commit(); return {"ok": True}
        if sub == "leave" and method == "POST":
            if is_master: raise HttpErr(400, "O mestre não pode sair; exclua a campanha.")
            c.execute("DELETE FROM members WHERE campaign_id=? AND user_id=?", (cid, uid)); c.commit()
            add_log(cid, f"{u['name']} saiu da campanha."); publish(cid, "members", {}); return {"ok": True}
        if sub == "invite" and method == "POST":
            if not is_master: raise HttpErr(403, "Apenas o mestre.")
            inv = secrets.token_urlsafe(8); c.execute("UPDATE campaigns SET invite=? WHERE id=?", (inv, cid)); c.commit(); return {"invite": inv}
        if sub == "character" and method == "PUT":  # attach my character
            if is_master:  # master may attach too (NPC); store as member row with active
                if not m: c.execute("INSERT INTO members(campaign_id,user_id,status,joined) VALUES(?,?,?,?)", (cid, uid, "active", now())); c.commit()
            elif not (m and m["status"] == "active"): raise HttpErr(403, "Você não participa desta campanha.")
            b = self.body(); chid = b.get("character_id")
            if chid:
                ch = c.execute("SELECT * FROM characters WHERE id=? AND user_id=?", (chid, uid)).fetchone()
                if not ch: raise HttpErr(403, "Ficha não é sua.")
                if ch["system"] != cp["system"]: raise HttpErr(400, "A ficha não é compatível com o sistema da campanha.")
            if chid:
                cd = json.loads(ch["data"]); finalize(cp["system"], cd)
                c.execute("UPDATE characters SET data=?, locked=1 WHERE id=?", (json.dumps(cd), chid)); c.commit()
                if not ch["locked"]: log_char(chid, uid, u["name"], "ficha", "Ficha travada ao entrar na campanha «" + cp["name"] + "».")
            c.execute("UPDATE members SET character_id=? WHERE campaign_id=? AND user_id=?", (chid, cid, uid)); c.commit()
            add_log(cid, f"{u['name']} " + ("escolheu o personagem " + ch["name"] + "." if chid else "removeu seu personagem.")); publish(cid, "members", {}); return {"ok": True}
        if not active: raise HttpErr(403, "Sem acesso à campanha.")
        if sub == "members" and len(parts) == 4:
            if not is_master: raise HttpErr(403, "Apenas o mestre gerencia jogadores.")
            tuid = int(parts[3]); tm = member_of(cid, tuid)
            if not tm: raise HttpErr(404, "Jogador não encontrado.")
            if method == "DELETE":
                c.execute("DELETE FROM members WHERE campaign_id=? AND user_id=?", (cid, tuid)); c.commit()
                nm = c.execute("SELECT name FROM users WHERE id=?", (tuid,)).fetchone()["name"]; add_log(cid, f"{nm} foi removido da campanha."); publish(cid, "members", {"removed": tuid}); return {"ok": True}
            if method == "PUT":
                b = self.body(); st = b.get("status", tm["status"])
                if st not in ("active", "pending", "banned"): st = tm["status"]
                c.execute("UPDATE members SET status=?,can_roll=?,can_chat=? WHERE campaign_id=? AND user_id=?", (st, int(b.get("can_roll", tm["can_roll"])), int(b.get("can_chat", tm["can_chat"])), cid, tuid)); c.commit()
                nm = c.execute("SELECT name FROM users WHERE id=?", (tuid,)).fetchone()["name"]
                if tm["status"] == "pending" and st == "active": add_log(cid, f"{nm} foi aceito na campanha.")
                else: add_log(cid, f"Permissões de {nm} atualizadas.")
                publish(cid, "members", {}); return {"ok": True}
        if sub == "characters" and method == "GET":
            out = []
            for r in c.execute("SELECT ch.*, m.user_id AS muid, u.name AS pname FROM members m JOIN characters ch ON ch.id=m.character_id JOIN users u ON u.id=m.user_id WHERE m.campaign_id=? AND m.status='active'", (cid,)):
                if is_master or cp["settings"].get("players_see_sheets", True) or r["user_id"] == uid:
                    d = char_out(r); d["player_name"] = r["pname"]; out.append(d)
            return out
        if sub == "rolls" and method == "GET":
            if not (is_master or cp["settings"].get("players_see_rolls", True)):
                rs = c.execute("SELECT * FROM rolls WHERE campaign_id=? AND user_id=? ORDER BY id DESC LIMIT 200", (cid, uid))
            else: rs = c.execute("SELECT * FROM rolls WHERE campaign_id=? ORDER BY id DESC LIMIT 300", (cid,))
            return [self.roll_out(r) for r in rs]
        if sub == "chat":
            if method == "GET": return [row(r) for r in c.execute("SELECT * FROM chat WHERE campaign_id=? ORDER BY id DESC LIMIT 200", (cid,))][::-1]
            if method == "POST":
                if not is_master and (not m["can_chat"] or not cp["settings"].get("players_chat", True)): raise HttpErr(403, "O chat está desativado para você.")
                t = (self.body().get("text") or "").strip()[:1000]
                if not t: raise HttpErr(400, "Mensagem vazia.")
                cur = c.execute("INSERT INTO chat(campaign_id,user_id,name,text,created) VALUES(?,?,?,?,?)", (cid, uid, u["name"] + (" (Mestre)" if is_master else ""), t, now())); c.commit()
                msg = row(c.execute("SELECT * FROM chat WHERE id=?", (cur.lastrowid,)).fetchone()); publish(cid, "chat", msg); return msg
        if sub == "log" and method == "GET":
            return [row(r) for r in c.execute("SELECT * FROM log WHERE campaign_id=? ORDER BY id DESC LIMIT 200", (cid,))]
        if sub == "online" and method == "GET": return {"online": online(cid)}
        raise HttpErr(404, "Rota não encontrada.")

    # rolls
    def roll_out(self, r):
        d = row(r); d["dice"] = json.loads(d["dice"]); d["detail"] = json.loads(d["detail"] or "{}"); return d
    def r_rolls(self, method, parts, qs, u):
        c = db(); uid = u["id"]
        if method == "GET":
            return [self.roll_out(r) for r in c.execute("SELECT * FROM rolls WHERE user_id=? ORDER BY id DESC LIMIT 300", (uid,))]
        if method == "DELETE": c.execute("DELETE FROM rolls WHERE user_id=? AND campaign_id IS NULL", (uid,)); c.commit(); return {"ok": True}
        return self.make_roll(u, self.body())
    def make_roll(self, u, b):
        c = db(); uid = u["id"]; groups = []
        for g in b.get("dice") or []:
            f, n = int(g.get("faces", 0)), int(g.get("n", 0))
            if f not in DICE or n < 1 or n > MAX_DICE:
                if not (b.get("rule") == "ordem_pool" and f == 20 and 0 <= n <= MAX_DICE) and not (b.get("rule") == "kob" and f in (4, 6, 8, 10, 12, 20)): raise HttpErr(400, "Dados inválidos (d2, d4, d6, d8, d10, d12, d20, d100; até 100 por rolagem).")
            groups.append({"n": n, "faces": f})
        if not groups: raise HttpErr(400, "Escolha ao menos um dado.")
        if sum(g["n"] for g in groups) > MAX_DICE: raise HttpErr(400, f"Máximo de {MAX_DICE} dados por rolagem.")
        mod = max(-999, min(999, int(b.get("modifier") or 0))); rule = b.get("rule") if b.get("rule") in ("ordem_pool", "kob", "d100", "d20mod", "d20flat") else None
        cid = b.get("campaign_id"); chid = b.get("character_id"); cname = (b.get("character_name") or "")[:80]
        if cid:
            cp, is_master, m = campaign_perms(int(cid), uid)
            if not cp or not (is_master or (m and m["status"] == "active")): raise HttpErr(403, "Sem acesso à campanha.")
            if not is_master and not m["can_roll"]: raise HttpErr(403, "O mestre desativou suas rolagens.")
        if chid:
            ch = c.execute("SELECT name FROM characters WHERE id=?", (chid,)).fetchone()
            if not ch or not (c.execute("SELECT 1 FROM characters WHERE id=? AND user_id=?", (chid, uid)).fetchone() or uid in char_masters(int(chid))): raise HttpErr(403, "Ficha não é sua.")
            cname = ch["name"]
        target = b.get("target"); target = int(target) if target is not None and str(target) != "" else None
        res, total, detail = roll_dice(groups, mod, rule, target)
        label = (b.get("label") or "Rolagem")[:80]
        cur = c.execute("INSERT INTO rolls(user_id,campaign_id,character_id,character_name,player_name,label,dice,modifier,total,detail,created) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
                        (uid, cid, chid, cname or u["name"], u["name"], label, json.dumps(res), mod, total, json.dumps(detail), now())); c.commit()
        out = self.roll_out(c.execute("SELECT * FROM rolls WHERE id=?", (cur.lastrowid,)).fetchone())
        if cid: publish(int(cid), "roll", out)
        return out

def main():
    init_db()
    port = int(os.environ.get("PORT", 8000)); host = os.environ.get("HOST", "0.0.0.0")
    srv = ThreadingHTTPServer((host, port), H); srv.daemon_threads = True
    print(f"Falha Crítica rodando em http://localhost:{port}"); srv.serve_forever()
if __name__ == "__main__": main()
