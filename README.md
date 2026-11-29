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

## Atualização 2 — temas, proteção, habilidades e dados 2D
- `static/themes.css`: identidade visual de cada sistema (troca ao entrar num sistema, ficha ou campanha).
- Proteção no servidor (`server.py`): ficha travada ignora alterações diretas em nome, atributos, recursos, classe/NEX e habilidades conhecidas; PV/SAN/PE/PM são recalculados pelo servidor; recursos mudam por `/resource` (dano, cura, sanidade) com histórico em `char_log`; mestre administra fichas da campanha.
- `static/library.json` (gerado por `build_library.py`): habilidades com custo, alcance, duração, dados e testes. Uso pelo servidor em `/characters/<id>/use`.
- `static/dice.js`: dados 2D em SVG (d2, d4, d6, d8, d10, d12, d20, d100), lançamento com quiques; página `#/roll` (até 100 dados).
- Testes: `test_api.py`, `test_rules.py`, `test_protect.py`, `test_parity.py` (precisam de `pip install dukpy`).
