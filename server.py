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
DICE = {4, 6, 8, 10, 12, 20, 100}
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
""")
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
    d = row(r); d["data"] = json.loads(d["data"]); return d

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
                cur = c.execute("INSERT INTO characters(user_id,system,name,data,created,updated) VALUES(?,?,?,?,?,?)", (uid, sysid, name, json.dumps(d), now(), now())); c.commit()
                return char_out(c.execute("SELECT * FROM characters WHERE id=?", (cur.lastrowid,)).fetchone())
        else:
            cid = int(parts[1]); ch = c.execute("SELECT * FROM characters WHERE id=?", (cid,)).fetchone()
            if not ch: raise HttpErr(404, "Ficha não encontrada.")
            owner = ch["user_id"] == uid
            if method == "GET":
                if not owner:  # master/members may read if allowed
                    if not self.can_view_char(ch, uid): raise HttpErr(403, "Sem permissão.")
                return char_out(ch)
            if not owner: raise HttpErr(403, "Esta ficha pertence a outro jogador.")
            if method == "PUT":
                b = self.body(); d = self.clean_char(b); name = (b.get("name") or d.get("name") or ch["name"])[:80]; d["name"] = name
                c.execute("UPDATE characters SET name=?,data=?,updated=? WHERE id=?", (name, json.dumps(d), now(), cid)); c.commit()
                self.broadcast_char(cid, uid, name, d)
                return {"ok": True, "updated": now()}
            if method == "DELETE":
                c.execute("UPDATE members SET character_id=NULL WHERE character_id=?", (cid,))
                c.execute("DELETE FROM characters WHERE id=?", (cid,)); c.commit(); return {"ok": True}
            if method == "POST" and len(parts) == 3 and parts[2] == "duplicate":
                n = c.execute("SELECT COUNT(*) FROM characters WHERE user_id=? AND system=?", (uid, ch["system"])).fetchone()[0]
                if n >= MAX_CHARS: raise HttpErr(400, f"Limite de {MAX_CHARS} fichas em {SYSTEMS[ch['system']]['name']} atingido.")
                d = json.loads(ch["data"]); d["name"] = (ch["name"] + " (cópia)")[:80]
                cur = c.execute("INSERT INTO characters(user_id,system,name,data,created,updated) VALUES(?,?,?,?,?,?)", (uid, ch["system"], d["name"], json.dumps(d), now(), now())); c.commit()
                return char_out(c.execute("SELECT * FROM characters WHERE id=?", (cur.lastrowid,)).fetchone())
        raise HttpErr(405, "Método não permitido.")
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
        o = dict(old or {"join_mode": "open", "players_see_rolls": True, "players_see_sheets": True, "players_chat": True})
        s = s or {}
        if s.get("join_mode") in ("open", "approval"): o["join_mode"] = s["join_mode"]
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
        b = self.body(); groups = []
        for g in b.get("dice") or []:
            f, n = int(g.get("faces", 0)), int(g.get("n", 0))
            if f not in DICE or n < 1 or n > 50:
                if not (b.get("rule") == "ordem_pool" and f == 20 and 0 <= n <= 50) and not (b.get("rule") == "kob" and f in (4, 6, 8, 10, 12, 20)): raise HttpErr(400, "Dados inválidos (d4, d6, d8, d10, d12, d20, d100; até 50).")
            groups.append({"n": n, "faces": f})
        if not groups: raise HttpErr(400, "Escolha ao menos um dado.")
        if sum(g["n"] for g in groups) > 100: raise HttpErr(400, "Dados demais.")
        mod = max(-999, min(999, int(b.get("modifier") or 0))); rule = b.get("rule") if b.get("rule") in ("ordem_pool", "kob", "d100", "d20mod", "d20flat") else None
        cid = b.get("campaign_id"); chid = b.get("character_id"); cname = (b.get("character_name") or "")[:80]
        if cid:
            cp, is_master, m = campaign_perms(int(cid), uid)
            if not cp or not (is_master or (m and m["status"] == "active")): raise HttpErr(403, "Sem acesso à campanha.")
            if not is_master and not m["can_roll"]: raise HttpErr(403, "O mestre desativou suas rolagens.")
        if chid:
            ch = c.execute("SELECT name FROM characters WHERE id=? AND user_id=?", (chid, uid)).fetchone()
            if not ch: raise HttpErr(403, "Ficha não é sua.")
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
