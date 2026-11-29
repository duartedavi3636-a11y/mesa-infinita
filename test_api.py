import os, io, json, re, sys
if os.path.exists("/tmp/t.db"): os.remove("/tmp/t.db")
os.environ["RPG_DB"]="/tmp/t.db"
import server
server.init_db()
class Fake(server.H):
    def __init__(s,method,path,body,cookie):
        s.path=path; s.headers={"Cookie":cookie or "","Content-Length":str(len(body))}; s.rfile=io.BytesIO(body); s.wfile=io.BytesIO(); s.hdrs=[]; s.code=None
    def send_response(s,c,*a): s.code=c
    def send_header(s,k,v): s.hdrs.append((k,v))
    def end_headers(s): pass
class C:
    def __init__(s): s.ck=""
    def __call__(s,m,u,b=None):
        raw=json.dumps(b).encode() if b is not None else b""
        f=Fake(m,"/api/"+u,raw,s.ck); f.handle_any(m)
        for k,v in f.hdrs:
            if k=="Set-Cookie":
                mm=re.search(r"sid=([a-f0-9]+)",v); s.ck="sid="+mm.group(1) if mm else ""
        out=f.wfile.getvalue(); return f.code,(json.loads(out) if out else None)
m,a=C(),C()
print(m("POST","register",{"email":"m@t.com","name":"mestre","password":"secret1"})[0], a("POST","register",{"email":"a@t.com","name":"ana","password":"secret1"})[0])
print("dup email",a("POST","register",{"email":"a@t.com","name":"x","password":"secret1"}))
print("bad login",C()("POST","login",{"email":"a@t.com","password":"nope"}))
for i in range(21): r=a("POST","characters",{"system":"ordem","name":f"P{i}","data":{"attributes":[]}})
print("21st",r)
print("dnd ok",a("POST","characters",{"system":"dnd5e","name":"Elf","data":{}})[0])
s,c=m("POST","campaigns",{"name":"T","system":"ordem","settings":{"join_mode":"approval"}}); inv=c["invite"]; print(s,c)
print(a("POST","campaigns/join",{"invite":inv}))
print("pending sees rolls?",a("GET","campaigns/1/rolls")[0])
print(m("PUT","campaigns/1/members/2",{"status":"active"}))
ch=a("GET","characters?system=ordem")[1][0]["id"]
print("attach",a("PUT","campaigns/1/character",{"character_id":ch}))
dn=a("GET","characters?system=dnd5e")[1][0]["id"]
print("incompat",a("PUT","campaigns/1/character",{"character_id":dn}))
import queue
q=queue.Queue(); server.subs[1]={q:(1,True,True,True)}
r=a("POST","rolls",{"dice":[{"n":3,"faces":20}],"rule":"ordem_pool","campaign_id":1,"character_id":ch,"label":"Furt","modifier":2}); print("ordem",r[0],r[1]["dice"],r[1]["total"],r[1]["detail"])
print("d100",a("POST","rolls",{"dice":[{"n":1,"faces":100}],"rule":"d100","target":60})[1]["detail"])
print("kob",a("POST","rolls",{"dice":[{"n":1,"faces":4}],"rule":"kob"})[1]["dice"])
print("2d20+5",a("POST","rolls",{"dice":[{"n":2,"faces":20}],"modifier":5,"campaign_id":1})[1]["total"])
print("bad die",a("POST","rolls",{"dice":[{"n":1,"faces":7}]}))
print("realtime events to master:",[q.get_nowait()[0] for _ in range(q.qsize())])
print("master rolls",len(m("GET","campaigns/1/rolls")[1]))
print("hack sheet",m("PUT",f"characters/{ch}",{"data":{}}))
print("master reads sheet",m("GET",f"characters/{ch}")[0])
print("hack camp",a("PUT","campaigns/1",{"name":"x"}))
print("hack kick",a("DELETE","campaigns/1/members/1"))
print("unauth",C()("GET","characters"))
print("chat",a("POST","campaigns/1/chat",{"text":"oi"})[0], len(m("GET","campaigns/1/chat")[1]))
print("dup",a("POST",f"characters/{ch}/duplicate")[0])
free=a("GET","characters?system=ordem")[1][1]["id"]
print("autosave",a("PUT",f"characters/{free}",{"name":"Novo","data":{"resources":[{"name":"PV","cur":3,"max":9}]}})[0], a("GET",f"characters/{free}")[1]["data"]["resources"])
print("locked sheet keeps server values",a("PUT",f"characters/{ch}",{"name":"X","data":{"resources":[]}})[1]["ignored"])
print("kick",m("DELETE","campaigns/1/members/2"), a("GET","campaigns/1/rolls")[0])
print("settings",a("PUT","me",{"settings":{"theme":"light"}})[1]["settings"])
