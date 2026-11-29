# Mesa Infinita — plataforma de RPG de mesa online
Rodar: `python3 server.py` (Python 3.9+, sem dependências) e abrir http://localhost:8000  (PORT=... para trocar a porta).
Banco: SQLite (`data.db`, criado sozinho). Tempo real: Server-Sent Events.
Novo sistema de RPG: adicione um objeto em `static/systems.json` (atributos, perícias, recursos, campos, regra de dado) — nenhum outro código muda.
Teste da API: `python3 test_api.py`
