# Capta: as aulas viram texto no seu computador

Rever uma aula inteira para achar um trecho de dois minutos custa caro. Com a aula em texto, você
procura a palavra, ou entrega o material para o Claude consultar.

O Capta é uma extensão do Chrome criada pelo Gustavo. Os scripts de Playwright e de YouTube completam o que
ela não faz. Tudo cai na mesma pasta, a `#CURSOS`.

| O que você quer | Por onde |
|---|---|
| A aula que você está vendo | extensão (passo 2) |
| Replays e cursos em lote, Panda e Hotmart | Playwright (passo 3) |
| Curso no Hotmart Club | [scripts do Club](03%20-%20Playwright/hotmart-club/LEIA.md) |
| Vídeo, playlist ou canal do YouTube | YouTube (passo 4) |

**Use só nos cursos que você comprou, para o seu estudo. As aulas ficam no seu computador.**

## Passo 1: instalar (uma vez só)

Precisa de Windows 10 ou 11, Google Chrome e [Python 3.12](https://www.python.org/downloads/) (na instalação,
marque "Add python.exe to PATH"). Para os passos 3 e 4, também o [Node.js](https://nodejs.org) 20 ou mais novo.

1. Nesta página, clique em **Code** e depois em **Download ZIP**.
2. Extraia a pasta onde ela vai ficar de vez (em Documentos, por exemplo).
3. Dê dois cliques em `instalar.bat` e espere terminar.
4. No Chrome, abra `chrome://extensions`, ligue o **Modo do desenvolvedor**, clique em
   **Carregar sem compactação** e escolha a pasta `01 - Capture`.
5. Fixe o ícone do Capta na barra do Chrome.

Se mudar a pasta de lugar, rode o `instalar.bat` de novo.

## Passo 2: capturar pela extensão

Funciona no Subido PRO, no Universo Subido, na Década Milionária e nos Comunicadores Magnéticos.

1. Entre no curso com a sua conta e abra a aula.
2. Dê play, clique no ícone do Capta e, se o servidor estiver desligado, em **Ligar servidor**.
3. Escolha **Capturar esta aula** ou **Capturar trilha inteira**.

Replays do Subido PRO em lote: abra a página de replays, filtre o que quiser (a turma, por exemplo), clique no
ícone do Capta e em **Capturar todos os replays**.

## Passo 3: em lote com Playwright (Panda e Hotmart)

1. Ligue o servidor do Capta (ícone da extensão, ou `iniciar.bat`).
2. Abra o terminal na pasta `03 - Playwright` e prepare (só na primeira vez):

```
npm install
node login.mjs
```

3. Entre na sua conta na janela que abrir e feche a janela. Para o Universo Subido, faça também:

```
node login.mjs https://www.subido.com.br/ptBR/login
```

4. Rode o que precisar:

```
node subido-replays.mjs
node subido-replays.mjs --filtrar
node universo.mjs "<endereço do curso>"
```

Os replays da Hotmart, que a extensão não faz, entram no mesmo comando. [Detalhes](03%20-%20Playwright/README.md).
Para curso no Hotmart Club, siga [este passo a passo](03%20-%20Playwright/hotmart-club/LEIA.md).

Para o Claude Code comandar o navegador direto, use o
[microsoft/playwright-cli](https://github.com/microsoft/playwright-cli), da própria Microsoft.

## Passo 4: legendas do YouTube

1. Instale o yt-dlp (só na primeira vez): `winget install yt-dlp.yt-dlp`
2. Abra o terminal na pasta `04 - YouTube` e rode:

```
node youtube.mjs "<link do vídeo ou da playlist>"
node youtube.mjs --canal @nomedocanal --limite 20
```

Pega a legenda em qualquer idioma, sem baixar o vídeo. [Detalhes](04%20-%20YouTube/README.md).

## Passo 5: transcrever o que veio sem legenda

Aula ou vídeo sem legenda fica numa pasta que começa com `T - `, com o áudio. Dê dois cliques em
`02 - Transcribe\transcrever.bat`. Com a placa de vídeo NVIDIA e o driver em dia, vai bem mais rápido.

## Com o Claude Code

Abra o Claude Code dentro da pasta do Capta. O arquivo `CLAUDE.md` já explica para ele como tudo funciona.
Você pode pedir, por exemplo:

```
Me ajuda a instalar o Capta.
```

```
Traz os replays do Subido PRO e depois transcreve o que faltar.
```

Solução de problemas no [LEIA-ME.txt](LEIA-ME.txt).

## Segurança

O Capta liga um servidor pequeno no seu próprio computador. Nesta versão ele só aceita pedido da
extensão, dos seus scripts e dos sites dos cursos, e não entrega arquivos de fora da pasta dele.

A extensão pede acesso amplo ao navegador para achar o vídeo da aula. Antes de instalar qualquer
ferramenta de terceiro, vale pedir para o Claude ler o código desta pasta e explicar o que ela faz.
