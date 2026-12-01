"""Legendas das aulas: quando a aula tem legenda, ela já é a transcrição e o áudio não é necessário.

Panda Video: https://subtitles.tv.pandavideo.com.br/<biblioteca>/<id do vídeo>/<idioma>.vtt
(público, sem Referer). A extensão normalmente já manda o VTT pronto; aqui fica o
fallback pra quando ela não conseguiu (ou pra aulas retomadas depois de reiniciar).
"""
import re
import urllib.error
import urllib.request

from audio import UA

IDIOMAS = ("pt-BR", "pt-br", "pt")
URL_PANDA = "https://subtitles.tv.pandavideo.com.br/{biblioteca}/{video_id}/{idioma}.vtt"


def baixar_panda(biblioteca, video_id, log=print):
    """Devolve {idioma, url, vtt} ou None se a aula não tem legenda em português."""
    for idioma in IDIOMAS:
        url = URL_PANDA.format(biblioteca=biblioteca, video_id=video_id, idioma=idioma)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=30) as r:
                vtt = r.read().decode("utf-8", errors="replace")
        except urllib.error.HTTPError:
            continue
        except OSError as e:
            log(f"legenda {idioma}: {e}")
            continue
        if vtt.lstrip("﻿").startswith("WEBVTT"):
            return {"idioma": idioma, "url": url, "vtt": vtt}
    return None


def baixar_hls(master_url, headers=None, log=print):
    """Legenda que vem dentro do próprio HLS (#EXT-X-MEDIA:TYPE=SUBTITLES na master playlist), como em
    players que não são o Panda (Curseduca/Bunny etc.). Pega a faixa em português (ou a única que houver),
    lê a playlist da legenda e junta os pedaços .vtt. Devolve {idioma, url, vtt} ou None."""
    from urllib.parse import urljoin
    from audio import _baixar_texto
    if ".m3u8" not in master_url.split("?")[0]:
        return None
    texto = _baixar_texto(master_url, headers)
    faixas = []
    for linha in texto.splitlines():
        if linha.startswith("#EXT-X-MEDIA") and "TYPE=SUBTITLES" in linha:
            uri = re.search(r'URI="([^"]+)"', linha)
            lang = re.search(r'LANGUAGE="([^"]+)"', linha)
            nome = re.search(r'NAME="([^"]+)"', linha)
            if uri:
                faixas.append(((lang.group(1) if lang else "") or (nome.group(1) if nome else "?"),
                               urljoin(master_url, uri.group(1))))
    if not faixas:
        return None
    pt = [f for f in faixas if f[0].lower().startswith("pt") or "portug" in f[0].lower()]
    if not pt and len(faixas) > 1:
        log(f"legenda no HLS só em: {', '.join(f[0] for f in faixas)}")
        return None
    idioma, url = (pt or faixas)[0]
    lista = _baixar_texto(url, headers)
    if lista.lstrip("﻿").startswith("WEBVTT"):  # a URI já é o .vtt
        return {"idioma": idioma, "url": url, "vtt": lista}
    pedacos = [urljoin(url, l.strip()) for l in lista.splitlines() if l.strip() and not l.startswith("#")]
    partes = []
    for i, p in enumerate(pedacos):
        vtt = _baixar_texto(p, headers).lstrip("﻿")
        if i:  # só o 1º pedaço mantém o cabeçalho WEBVTT
            vtt = re.sub(r"^WEBVTT[^\n]*\n(?:[^\n]+\n)*\n?", "", vtt)
        partes.append(vtt.strip())
    vtt = "\n\n".join(x for x in partes if x)
    return {"idioma": idioma, "url": url, "vtt": vtt} if vtt.startswith("WEBVTT") else None


def _segundos(t):
    partes = [float(x) for x in t.replace(",", ".").split(":")]
    while len(partes) < 3:
        partes.insert(0, 0.0)
    return partes[0] * 3600 + partes[1] * 60 + partes[2]


def vtt_para_texto(vtt, pausa_paragrafo=2.0):
    """Texto limpo: sem cabeçalho, tempos, números de cue nem tags; junta as falas em parágrafos
    (quebra quando há pausa > pausa_paragrafo s) e remove linhas repetidas em sequência."""
    paragrafos, atual, fim_anterior, ultima = [], [], None, None
    for bloco in re.split(r"\r?\n\s*\r?\n", vtt.lstrip("﻿")):
        linhas = [l.strip() for l in bloco.strip().splitlines() if l.strip()]
        tempo = next((i for i, l in enumerate(linhas) if "-->" in l), None)
        if tempo is None:
            continue  # WEBVTT, X-TIMESTAMP-MAP, NOTE, STYLE…
        inicio, fim = (x.strip().split(" ")[0] for x in linhas[tempo].split("-->"))
        inicio, fim = _segundos(inicio), _segundos(fim)
        if atual and fim_anterior is not None and inicio - fim_anterior > pausa_paragrafo:
            paragrafos.append(" ".join(atual))
            atual = []
        for l in linhas[tempo + 1:]:
            l = re.sub(r"<[^>]+>", "", l)
            l = re.sub(r"\s+", " ", l.replace("&nbsp;", " ").replace("&amp;", "&")).strip()
            if l and l != ultima:
                atual.append(l)
                ultima = l
        fim_anterior = fim
    if atual:
        paragrafos.append(" ".join(atual))
    return "\n\n".join(paragrafos) + "\n"
