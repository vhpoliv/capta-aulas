---
name: transcrever
description: Transcreve as aulas pendentes do Capta — todas as pastas "T - " dentro de #CURSOS. Use quando o usuário pedir "transcreva", "transcreva as aulas que precisa", "inicie o transcritor", "roda o transcritor" ou similar.
---

# Transcrever as aulas pendentes ("T - ")

Pasta `T - <nome>` em `#CURSOS` = aula sem legenda, com `audio.m4a` esperando transcrição.
O script acha essas pastas sozinho (busca recursiva), grava `transcricao.md` **dentro da própria pasta**
e, ao terminar cada aula, **tira o "T - " do nome** (é assim que se sabe que já foi transcrita).

## Passos

1. Listar o que está pendente e mostrar ao usuário (rápido, não transcreve nada):
   ```
   PYTHONUTF8=1 "01 - Capture - Servidor/.venv/Scripts/python.exe" "02 - Transcribe/transcrever.py" "#CURSOS" --listar
   ```
   Se der 0, avisar que não há nada pra transcrever e parar.
2. Transcrever tudo, **em segundo plano** (`run_in_background: true`; leva minutos por aula, usa a GPU):
   ```
   PYTHONUTF8=1 "01 - Capture - Servidor/.venv/Scripts/python.exe" -u "02 - Transcribe/transcrever.py" "#CURSOS"
   ```
   Não usar o `transcrever.bat` (tem `pause` e trava esperando tecla).
3. Quando terminar, rodar o passo 1 de novo para confirmar que sobrou 0 e relatar:
   quais aulas foram transcritas, tempo de cada uma (linhas `OK em ...`) e qualquer `ERRO:`.
   Pasta que continuou com "T - " porque não deu pra renomear (aberta no Explorer) é corrigida
   sozinha na próxima rodada.

## Opções úteis do script

- `--modelo large-v3` mais preciso e mais lento (padrão `large-v3-turbo`).
- `--lote 4` se faltar memória na GPU.
- `--cpu` se a GPU não estiver disponível.
