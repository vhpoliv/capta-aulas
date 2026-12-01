# YouTube: a legenda do vídeo vira texto

Este script pega a **legenda do YouTube** e salva em texto, sem baixar o vídeo. Serve para um vídeo, uma
playlist ou um canal inteiro, e salva na mesma `#CURSOS` do Capta.

1. **Legenda primeiro, em qualquer idioma.** Antes de baixar, o script consulta quais legendas o vídeo tem.
   Havendo português, escrito pelo autor ou automático, usa essa. Se não houver, usa a do idioma original do
   vídeo. Ele evita a tradução automática. O resultado sai em `.txt` (texto corrido) e `.vtt` (com os tempos).
2. **Sem legenda, vai pelo áudio.** Baixa só o áudio para uma pasta `T - `. O transcritor do Capta
   (`02 - Transcribe`) transforma em texto no seu computador, no idioma do vídeo, sem chave de API.

## Preparar (uma vez)

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo e do [yt-dlp](https://github.com/yt-dlp/yt-dlp):

```
winget install yt-dlp.yt-dlp
```

O `ffmpeg` e o transcritor já vêm do `instalar.bat` do Capta. A extensão e o servidor não precisam estar
ligados.

## Usar

Dentro desta pasta:

```
node youtube.mjs "https://www.youtube.com/watch?v=..."
node youtube.mjs "<endereço de uma playlist>" --limite 50
node youtube.mjs --canal @nomedocanal --limite 20
node youtube.mjs --lista links.txt
```

Sem `--limite`, canal e playlist param nos 30 primeiros. O que já foi salvo é pulado, então pode rodar de
novo quando sair vídeo novo. Para ignorar a legenda e transcrever pelo áudio, use `--audio` (vale só para
vídeo ainda não salvo).

Para transcrever os áudios: dois cliques em `02 - Transcribe\transcrever.bat`.

## Quando falhar

O YouTube às vezes recusa por excesso de pedidos. O script espera e tenta de novo, e rodar mais tarde pega só
o que faltou. Se falhar sempre, atualize o yt-dlp (`winget upgrade yt-dlp.yt-dlp`).

O texto é para o seu estudo. O conteúdo continua sendo de quem fez o vídeo.
