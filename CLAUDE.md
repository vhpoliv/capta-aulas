# CLAUDE.md — Capta (Capture & Transcribe)

Ferramenta pra capturar aulas das áreas de membros (Subido PRO, Universo Subido, A Década Milionária e
Comunicadores Magnéticos/Curseduca) e transformá-las em texto. Tudo em português. Windows, Chrome, Python.
Instalação: `instalar.bat` na raiz (cria `01 - Capture - Servidor/.venv`, que o transcritor também usa).

## Mapa

| Pasta | O que é |
|---|---|
| `#CURSOS/` | **Dados.** Destino das capturas: `<curso>/<seção>/<trilha>/<aula>/`. Não apagar nada aqui. |
| `01 - Capture/` | Extensão Chrome "Capta" (é essa pasta que se carrega em chrome://extensions). |
| `01 - Capture - Servidor/` | Servidor local `localhost:8765` (grava em `#CURSOS`) + roteiros de coleta do Claude. |
| `02 - Transcribe/` | Transcrição em lote (faster-whisper) das pastas `T - *`. |

## Como uma aula é salva

- Tem legenda → `<título>.txt` + `.vtt` (já é a transcrição, não baixa áudio).
- Sem legenda → pasta `T - <aula>` com `audio.m4a`; o `02 - Transcribe` grava `transcricao.md` e tira o `T - `.
- Materiais (PDFs, Google Docs/Sheets, links) vão em `materiais/`.

## Servidor

- Antes de qualquer captura, conferir `http://localhost:8765/status`. Desligado: pedir pro usuário clicar em
  "Ligar servidor" no ícone do Capta, ou ligar em segundo plano:
  `cd "01 - Capture - Servidor" && PYTHONUTF8=1 .venv/Scripts/python.exe -u servidor.py` (sempre com `PYTHONUTF8=1`).
- `/status` mostra as últimas aulas e a situação (na_fila, legenda, baixado, erro…).

## Quando pedirem "mapeia o curso <link> e baixa" (captura pelo Claude, sem a extensão)

Precisa do Claude in Chrome com o usuário logado no site. Abrir o link numa aba nova, colar o roteiro certo
inteiro com `javascript_tool`, clicar no botão verde "Capta: abrir ponte" com um clique de verdade
(`computer` left_click: o `window.open` exige clique) e rodar a função. Instruções detalhadas no topo de cada roteiro.

| Site | Roteiro | Função | Depois, no terminal (pasta do servidor, servidor ligado) |
|---|---|---|---|
| Universo Subido (`www.subido.com.br/cst/…`) | `coleta_universo.js` | `__captaColetar({cursos:['<id>']})` | `enviar_coleta.py coletas\coleta_<id8>.json` |
| A Década Milionária (`adecadamilionaria.com.br/curso/<id>/conteudos`) | `coleta_decada.js` | `__captaDecada({professor:'<Nome>'})` | `enviar_decada.py coletas\decada_<id8>.json` |
| GTO (`www.subido.com.br/curso/<id>/conteudos`) | `coleta_decada.js` | `__captaDecada({professor:'GTO - Gestão de Tráfego Orgânico'})` | `enviar_decada.py … --universo` |
| Curseduca (`*.curseduca.pro/m/courses`) | `coleta_curseduca.js` | `__captaCurseduca()` | só mapeia: o download é pela extensão (abaixo) |

- Mostrar ao usuário o mapa (cursos, módulos, quantas aulas) antes de enviar.
- Acompanhar com `__capta.situacao()`. A aba congela depois de ~250 aulas: lotes (Universo 150, Década 200 com
  `{de, ate}`), recarregando a página e colando de novo entre um lote e outro.
- Na Década o nome do professor só aparece na imagem do banner: perguntar ao usuário se não estiver claro.
- `--so-novas` no envio: só o que ainda não está em `#CURSOS` (lives / módulos novos).
- Rodar o envio em segundo plano e relatar quantas aulas vieram com legenda e quantas ficaram com áudio (`T - `).

## Curseduca (Comunicadores Magnéticos) e Subido PRO: pela extensão

- O player da Curseduca leva uma chave de acesso no endereço: o Claude **não lê nem repassa** essa chave (nem tokens
  de nenhum site). O usuário abre cada curso, clica no ícone do Capta e em "Capturar curso inteiro" (vira fila).
- Subido PRO: o usuário abre a aula e usa "Capturar esta aula" / "Capturar trilha inteira".
- A extensão não faz Hotmart (usar `03 - Playwright/`) nem YouTube (usar `04 - YouTube/`). Vimeo não é suportado. Vídeo com DRM não baixa (o servidor avisa).

## Em lote com Playwright (`03 - Playwright/`)

Roda em navegador próprio e entrega ao mesmo servidor. Ler `03 - Playwright/README.md` antes.

- Preparar: `npm install` dentro da pasta. O login é `node login.mjs`: abre a janela e **o usuário** digita a senha.
- Replays do Subido PRO (Panda e Hotmart): `node subido-replays.mjs --limite 3`, conferir, depois sem limite.
- Curso do Universo Subido: `node universo.mjs "<url-do-curso>" --limite 3`.
- Curso no Hotmart Club: `hotmart-club/LEIA.md`.
- Rodar lote em segundo plano e relatar quantas foram, quantas já existiam e quais falharam.
- Para investigar uma página ou conduzir o Hotmart Club: https://github.com/microsoft/playwright-cli
  (`playwright-cli --help`). Senha quem digita é o usuário.

## YouTube (`04 - YouTube/`)

Legenda de vídeo, playlist ou canal: `node youtube.mjs <url>` ou `node youtube.mjs --canal @nome --limite 20`
(ver o README da pasta). Não precisa do servidor. Sem legenda, o áudio vai para uma pasta `T - `.

## Quando pedirem "transcreve" / "transcreve as aulas que faltam"

Seguir `.claude/skills/transcrever/SKILL.md`.

## Regras

- Não ler nem repassar cookies, tokens ou chaves dos sites.
- Não apagar nada em `#CURSOS`.
- Mudou a pasta do projeto de lugar → rodar `instalar.bat` de novo.
