# Capta: as aulas do Subido PRO viram texto no seu computador

Rever uma aula inteira para achar um trecho de dois minutos custa caro. Com a aula em texto, você
procura a palavra, ou entrega o material para o Claude consultar.

O Capta é uma extensão do Chrome criada pelo Gustavo. Você abre a aula, clica no ícone e ela é salva
na pasta `#CURSOS`:

- aula com legenda: a legenda vira texto na hora, sem precisar transcrever;
- aula sem legenda: o Capta salva o áudio, e o seu computador transcreve depois;
- PDFs, planilhas e links da aula vão junto.

A extensão funciona no Subido PRO, no Universo Subido, na Década Milionária e nos Comunicadores Magnéticos.
Ela não faz Hotmart: para isso, e para rodar curso em lote, entram os [scripts de Playwright](03%20-%20Playwright/README.md).
Para o YouTube há um [script próprio](04%20-%20YouTube/README.md), que pega a legenda do vídeo.
Vimeo e vídeo com proteção contra cópia ficam de fora.

**Use só nos cursos que você comprou, para o seu estudo. As aulas ficam no seu computador.**

## O que precisa

Windows 10 ou 11, Google Chrome e [Python 3.12](https://www.python.org/downloads/). Na instalação do
Python, marque "Add python.exe to PATH".

## Instalar (uma vez só)

1. Nesta página, clique em **Code** e depois em **Download ZIP**.
2. Extraia a pasta onde ela vai ficar de vez (em Documentos, por exemplo).
3. Dê dois cliques em `instalar.bat` e espere terminar.
4. No Chrome, abra `chrome://extensions`, ligue o **Modo do desenvolvedor**, clique em
   **Carregar sem compactação** e escolha a pasta `01 - Capture`.
5. Fixe o ícone do Capta na barra do Chrome.

Se mudar a pasta de lugar, rode o `instalar.bat` de novo.

## Capturar as aulas do Subido PRO

1. Entre no Subido PRO com a sua conta e abra a aula.
2. Dê play, clique no ícone do Capta e, se o servidor estiver desligado, em **Ligar servidor**.
3. Escolha **Capturar esta aula** ou **Capturar trilha inteira**.

Para os replays em lote: abra a página de replays, filtre o que quiser (a turma, por exemplo), clique
no ícone do Capta e em **Capturar todos os replays**. Ele pega só o que ainda não veio.

## Em lote, com Playwright (Panda e Hotmart)

A extensão pega a aula que está na sua frente. Os scripts da pasta `03 - Playwright` abrem um navegador
próprio, passam pelas aulas com o seu login e entregam tudo **ao mesmo servidor do Capta**:

- leem a página com os mesmos adaptadores da extensão, então não duplicam o que ela já pegou;
- nos replays do Subido PRO que rodam na **Hotmart**, que a extensão não faz, puxam a legenda de dentro do player;
- salvam na mesma `#CURSOS`, com o mesmo transcritor para as aulas sem legenda.

Para curso no Hotmart Club há três scripts à parte. [Como preparar e usar](03%20-%20Playwright/README.md).

Para o Claude Code comandar o navegador direto, use o
[microsoft/playwright-cli](https://github.com/microsoft/playwright-cli), da própria Microsoft.

## Legendas do YouTube

O script da pasta `04 - YouTube` pega a legenda de um vídeo, de uma playlist ou de um canal e salva em
texto na `#CURSOS`, sem baixar o vídeo. Se não houver legenda, baixa o áudio para o transcritor do Capta.
[Como usar](04%20-%20YouTube/README.md).

## Com o Claude Code

Abra o Claude Code dentro desta pasta. O arquivo `CLAUDE.md` já explica para ele como o Capta
funciona. Você pode pedir, por exemplo:

```
Me ajuda a instalar o Capta e conferir se está tudo funcionando.
```

```
Transcreve as aulas que faltam.
```

Os outros sites e a solução de problemas estão no [LEIA-ME.txt](LEIA-ME.txt).

## Segurança

O Capta liga um servidor pequeno no seu próprio computador. Nesta versão ele só aceita pedido da
extensão, dos seus scripts e dos sites dos cursos, e não entrega arquivos de fora da pasta dele.

A extensão pede acesso amplo ao navegador para achar o vídeo da aula. Antes de instalar qualquer
ferramenta de terceiro, vale pedir para o Claude ler o código desta pasta e explicar o que ela faz.
