"""Telas das aulas passo a passo (ABC): extrai do vídeo um quadro a cada mudança de tela e monta
passo-a-passo.md com cada imagem ao lado do que o professor falava naquele momento (da legenda .vtt).

Uso:
    .venv\\Scripts\\python.exe telas.py "<pasta da aula>"          (lê biblioteca/vídeo do aula.json)
    .venv\\Scripts\\python.exe telas.py "<pasta da aula>" --limiar 0.12

Gera na pasta da aula:
    telas/0001_00-01-23.jpg ...   um quadro por mudança de tela (720p)
    passo-a-passo.md              imagem + fala daquele trecho, em ordem
"""
import argparse
import json
import re
import subprocess
import sys
import urllib.request
from pathlib import Path

import audio
import legenda

UA = {"User-Agent": audio.UA}


def video_720(lib, video_id):
    """URL do vídeo (só imagem) na qualidade mais próxima de 720p e se é arquivo único fMP4."""
    player = f"https://player-{lib}.tv.pandavideo.com.br"
    headers = {"Referer": f"{player}/", "Origin": player}
    master_url = f"https://b-{lib}.tv.pandavideo.com.br/{video_id}/playlist.m3u8"
    master = audio._baixar_texto(master_url, headers)
    variantes = audio._variantes(master_url, master)
    if not variantes:
        raise RuntimeError("playlist sem qualidades")
    # prefere 720p (texto da tela legível sem baixar 1080p)
    escolhida = next((v for v in variantes if "/720p/" in v[1]), variantes[-1])[1]
    texto = audio._baixar_texto(escolhida, headers)
    audio.checar_drm(master, texto)
    return audio._arquivo_unico(escolhida, texto) or escolhida, headers


def baixar(url, headers, destino):
    req = urllib.request.Request(url, headers={**UA, **headers})
    with urllib.request.urlopen(req, timeout=120) as r, open(destino, "wb") as f:
        while bloco := r.read(1 << 20):
            f.write(bloco)


def extrair_quadros(arquivo, pasta_telas, limiar):
    """Um JPG por mudança de cena (+ o 1º quadro). Devolve [(segundos, caminho)]."""
    pasta_telas.mkdir(exist_ok=True)
    for velho in pasta_telas.glob("*.jpg"):
        velho.unlink()
    saida = subprocess.run(
        [audio.achar_binario("ffmpeg"), "-hide_banner", "-i", str(arquivo),
         "-vf", f"select='eq(n\\,0)+gt(scene\\,{limiar})',showinfo",
         "-fps_mode", "vfr", "-q:v", "3", str(pasta_telas / "q%04d.jpg")],
        capture_output=True, text=True, encoding="utf-8", errors="replace", creationflags=audio.SEM_JANELA)
    tempos = [float(t) for t in re.findall(r"pts_time:([\d.]+)", saida.stderr)]
    quadros = sorted(pasta_telas.glob("q*.jpg"))
    resultado = []
    for seg, q in zip(tempos, quadros):
        h, m, s = int(seg // 3600), int(seg % 3600 // 60), int(seg % 60)
        novo = q.with_name(f"{len(resultado) + 1:04d}_{h:02d}-{m:02d}-{s:02d}.jpg")
        q.rename(novo)
        resultado.append((seg, novo))
    return resultado


def falas(vtt):
    """[(inicio, fim, texto)] a partir do VTT."""
    cues = []
    for bloco in re.split(r"\r?\n\s*\r?\n", vtt.lstrip("﻿")):
        linhas = [l.strip() for l in bloco.strip().splitlines() if l.strip()]
        i = next((k for k, l in enumerate(linhas) if "-->" in l), None)
        if i is None:
            continue
        ini, fim = (legenda._segundos(x.strip().split(" ")[0]) for x in linhas[i].split("-->"))
        cues.append((ini, fim, re.sub(r"<[^>]+>", "", " ".join(linhas[i + 1:]))))
    return cues


def montar_md(titulo, quadros, cues):
    linhas = [f"# Passo a passo — {titulo}", "",
              "> Telas extraídas do vídeo a cada mudança de tela, com a fala do professor naquele trecho.", ""]
    for k, (seg, img) in enumerate(quadros):
        fim = quadros[k + 1][0] if k + 1 < len(quadros) else float("inf")
        fala = " ".join(t for ini, f, t in cues if f > seg and ini < fim).strip()
        h, m, s = int(seg // 3600), int(seg % 3600 // 60), int(seg % 60)
        linhas += [f"## {k + 1}. [{h:02d}:{m:02d}:{s:02d}]", "", f"![tela {k + 1}](telas/{img.name})", "",
                   fala or "_(sem fala neste trecho)_", ""]
    return "\n".join(linhas)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("pasta")
    ap.add_argument("--limiar", type=float, default=0.1, help="sensibilidade de mudança de tela (0.05-0.3)")
    args = ap.parse_args()
    pasta = Path(args.pasta)
    meta = json.loads((pasta / "aula.json").read_text(encoding="utf-8"))
    lib, vid = meta["panda"]["biblioteca"], meta["panda"]["video_id"]
    url, headers = video_720(lib, vid)
    tmp = pasta / "video.parcial.m4s"
    print(f"baixando vídeo 720p de {meta['titulo']}…", flush=True)
    try:
        if url.endswith(".m3u8"):
            subprocess.run([audio.achar_binario("ffmpeg"), "-hide_banner", "-loglevel", "error",
                            "-headers", "".join(f"{k}: {v}\r\n" for k, v in headers.items()),
                            "-i", url, "-map", "0:v:0", "-c", "copy", "-y", str(tmp.with_suffix(".mp4"))],
                           check=True, creationflags=audio.SEM_JANELA)
            tmp = tmp.with_suffix(".mp4")
        else:
            baixar(url, headers, tmp)
        quadros = extrair_quadros(tmp, pasta / "telas", args.limiar)
    finally:
        tmp.unlink(missing_ok=True)
    vtt = next(pasta.glob("*.vtt"), None)
    cues = falas(vtt.read_text(encoding="utf-8")) if vtt else []
    (pasta / "passo-a-passo.md").write_text(montar_md(meta["titulo"], quadros, cues), encoding="utf-8")
    print(f"✔ {len(quadros)} telas · passo-a-passo.md em {pasta}", flush=True)


if __name__ == "__main__":
    sys.exit(main())
