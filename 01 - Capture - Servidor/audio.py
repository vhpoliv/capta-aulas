"""Extrai só o áudio de um stream HLS (.m3u8) ou MP4, sem baixar o vídeo inteiro quando possível."""
import os
import re
import shutil
import subprocess
import urllib.request
from pathlib import Path
from urllib.parse import urljoin

UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/128.0 Safari/537.36")

# O servidor roda sem console (pythonw); sem isso, cada ffmpeg abre uma janela de terminal.
SEM_JANELA = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def achar_binario(nome):
    """ffmpeg/ffprobe: PATH ou a pasta de links do winget (PATH novo só vale em terminais novos)."""
    caminho = shutil.which(nome)
    if caminho:
        return caminho
    links = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Links" / f"{nome}.exe"
    if links.exists():
        return str(links)
    pacotes = Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Packages"
    for exe in pacotes.glob(f"Gyan.FFmpeg*/**/bin/{nome}.exe"):
        return str(exe)
    raise RuntimeError(f"{nome} não encontrado. Instale com: winget install Gyan.FFmpeg")


def _cabecalhos(headers):
    h = {"User-Agent": UA}
    h.update({k: v for k, v in (headers or {}).items() if v})
    return h


def _baixar_texto(url, headers):
    req = urllib.request.Request(url, headers=_cabecalhos(headers))
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", errors="replace")


def _variantes(master_url, texto):
    """Lista (bandwidth, url, url_do_audio) das qualidades de uma master playlist.
    url_do_audio: quando o áudio vem numa faixa separada (#EXT-X-MEDIA:TYPE=AUDIO, AUDIO="grupo"
    na variante), a playlist de vídeo não tem áudio nenhum; senão é None."""
    audios = {}
    for linha in texto.splitlines():
        if linha.startswith("#EXT-X-MEDIA") and "TYPE=AUDIO" in linha:
            grupo, uri = re.search(r'GROUP-ID="([^"]+)"', linha), re.search(r'URI="([^"]+)"', linha)
            if grupo and uri:
                audios.setdefault(grupo.group(1), urljoin(master_url, uri.group(1)))
    variantes = []
    linhas = texto.splitlines()
    for i, linha in enumerate(linhas):
        if linha.startswith("#EXT-X-STREAM-INF"):
            m = re.search(r"BANDWIDTH=(\d+)", linha)
            grupo = re.search(r'AUDIO="([^"]+)"', linha)
            uri = next((l.strip() for l in linhas[i + 1:] if l.strip() and not l.startswith("#")), None)
            if uri:
                variantes.append((int(m.group(1)) if m else 0, urljoin(master_url, uri),
                                  audios.get(grupo.group(1)) if grupo else None))
    return sorted(variantes)


# HLS com DRM (Widevine/FairPlay/PlayReady ou SAMPLE-AES): o ffmpeg não consegue abrir.
# AES-128 comum não é DRM e funciona normalmente.
_DRM = re.compile(r"#EXT-X-(SESSION-)?KEY:.*(METHOD=SAMPLE-AES|widevine|streamingkeydelivery|playready)", re.I)


def checar_drm(*playlists):
    if any(_DRM.search(t or "") for t in playlists):
        raise RuntimeError("vídeo protegido por DRM: não dá pra baixar o áudio")


def _duracao_playlist(texto):
    return sum(float(x) for x in re.findall(r"#EXTINF:([\d.]+)", texto))


def _arquivo_unico(playlist_url, texto):
    """fMP4 com EXT-X-BYTERANGE apontando sempre pro mesmo arquivo (ex.: Panda .../360p/audio.m4s):
    o arquivo inteiro já é o áudio completo. O ffmpeg lê só o 1º pedaço dessas playlists,
    então nesse caso devolve a URL do arquivo pra baixar direto."""
    if "#EXT-X-BYTERANGE" not in texto:
        return None
    if re.search(r"#EXT-X-KEY:METHOD=AES-128", texto):
        # arquivo cifrado (AES-128 do HLS, chave na própria playlist): baixado inteiro vira lixo;
        # o ffmpeg lendo a playlist decifra e, nesse caso, lê todos os pedaços (testado 2026-11-02)
        return None
    uris = {l.strip() for l in texto.splitlines() if l.strip() and not l.startswith("#")}
    return urljoin(playlist_url, uris.pop()) if len(uris) == 1 else None


def escolher_stream(url, headers, log=print):
    """Devolve (url, duração, arquivo_único). Menor qualidade de vídeo: o Whisper converte tudo pra
    16 kHz mono, então o áudio dela (~100 kbps AAC no Panda) já tem toda a informação que a
    transcrição usa, com metade do tamanho."""
    if ".m3u8" not in url.split("?")[0]:
        return url, None, None
    texto = _baixar_texto(url, headers)
    variantes = _variantes(url, texto)
    if not variantes:
        checar_drm(texto)
        return url, _duracao_playlist(texto), _arquivo_unico(url, texto)
    banda, video, audio_separado = variantes[0]
    escolhida = audio_separado or video
    texto_variante = _baixar_texto(escolhida, headers)
    checar_drm(texto, texto_variante)
    duracao = _duracao_playlist(texto_variante)
    origem = "faixa de áudio separada" if audio_separado else f"{banda // 1000} kbps (de {len(variantes)})"
    log(f"qualidade escolhida: {origem} · {duracao / 60:.0f} min")
    return escolhida, duracao, _arquivo_unico(escolhida, texto_variante)


def _baixar_arquivo(url, headers, destino, progresso):
    req = urllib.request.Request(url, headers=_cabecalhos(headers))
    with urllib.request.urlopen(req, timeout=60) as r, open(destino, "wb") as f:
        total, feito = int(r.headers.get("Content-Length") or 0), 0
        while bloco := r.read(1 << 20):
            f.write(bloco)
            feito += len(bloco)
            if total:
                progresso(min(feito / total, 1.0))


def duracao_arquivo(caminho):
    saida = subprocess.run([achar_binario("ffprobe"), "-v", "error", "-show_entries", "format=duration",
                            "-of", "csv=p=0", str(caminho)],
                           capture_output=True, text=True, creationflags=SEM_JANELA).stdout.strip()
    try:
        return float(saida)
    except ValueError:
        return 0.0


def extrair_audio(url, headers, destino, progresso=lambda p: None, log=print):
    ffmpeg = achar_binario("ffmpeg")
    url = re.sub(r"\s+", "", url)  # IDs cadastrados com espaço ("/ 2761.../playlist.m3u8")
    stream, duracao, arquivo = escolher_stream(url, headers, log)
    destino = Path(destino)
    tmp = destino.with_suffix(".parcial.m4a")
    baixado = destino.with_suffix(".parcial.m4s")
    if arquivo:
        log("áudio num arquivo único (fMP4): baixando inteiro")
        _baixar_arquivo(arquivo, headers, baixado, progresso)
        stream, duracao_ffmpeg = str(baixado), None  # progresso já foi pelo download
    else:
        duracao_ffmpeg = duracao
    hdr = "".join(f"{k}: {v}\r\n" for k, v in _cabecalhos(headers).items())
    cmd = [ffmpeg, "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1",
           *([] if arquivo else ["-headers", hdr]), "-i", stream,
           "-map", "0:a:0", "-vn", "-c:a", "copy", "-bsf:a", "aac_adtstoasc", "-y", str(tmp)]
    ultimo_erro = ""
    try:
        for tentativa in range(3):
            proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                    text=True, encoding="utf-8", errors="replace", creationflags=SEM_JANELA)
            for linha in proc.stdout:
                if linha.startswith("out_time_us=") and duracao_ffmpeg:
                    try:
                        progresso(min(int(linha.split("=")[1]) / 1e6 / duracao_ffmpeg, 1.0))
                    except ValueError:
                        pass
            ultimo_erro = proc.stderr.read()
            if proc.wait() == 0 and tmp.exists() and tmp.stat().st_size > 0:
                # trava: áudio bem mais curto que a aula = download incompleto
                obtida = duracao_arquivo(tmp)
                if duracao and obtida < duracao * 0.95:
                    ultimo_erro = f"áudio incompleto: {obtida / 60:.1f} de {duracao / 60:.1f} min"
                    log(ultimo_erro)
                    continue
                tmp.replace(destino)
                return destino
            log(f"ffmpeg falhou (tentativa {tentativa + 1}/3): {ultimo_erro.strip()[-300:]}")
    finally:
        baixado.unlink(missing_ok=True)
        tmp.unlink(missing_ok=True)
    raise RuntimeError(f"não consegui extrair o áudio: {ultimo_erro.strip()[-300:]}")
