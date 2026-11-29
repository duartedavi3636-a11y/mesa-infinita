# Falha Crítica — RPG de mesa online
Rodar: `python3 server.py` (Python 3.9+, sem dependências) e abrir http://localhost:8000 (PORT=... para trocar a porta).
Banco SQLite (`data.db`), tempo real por SSE.

## Regras por sistema (`static/rules.js` + `creation` em `static/systems.json`)
| Sistema | Automático | Fonte |
|---|---|---|
| Ordem Paranormal | PV/PE/SAN por classe e NEX, Defesa, PE por turno, perícias (28), origens (26), treinamento, poderes de Combatente com requisitos | Livro de Regras 1ª ed. |
| D&D 5e | PV, proficiência, CA sem armadura, salvaguardas, perícias, raças SRD, compra de pontos/conjunto padrão, ASI | SRD 5.1 (2014) |
| Call of Cthulhu | PV, PM, SAN, MOV, dano extra/corpo, esquiva, melhoria de perícias | 7ª ed. Quick-Start |
| Tormenta 20 | PV, PM, perícias (metade do nível + treino), classes | Jogo do Ano |
| Kids on Bikes | ficha manual (sem fórmulas inventadas) | — |

O que não está carregado é sinalizado na própria ficha, nunca inventado. Para adicionar um sistema: novo objeto em `systems.json` e uma função em `rules.js`.

Testes: `python3 test_api.py` (back-end) e `python3 test_rules.py` (regras; precisa de `pip install dukpy`).
