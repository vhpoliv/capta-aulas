"""Manda pro servidor do Capta as aulas de um professor de A Década Milionária coletadas no navegador
(coleta_decada.js -> /ponte -> coletas/decada_<id>.json), no mesmo formato da extensão.

Uso (com o servidor ligado):
    .venv\\Scripts\\python.exe enviar_decada.py coletas\\decada_<id>.json [--so-novas]

Pastas: A Década Milionária / <professor> / Módulo NN - <módulo> / NN - <aula>
(professor com vários cursos/trilhas, como o Samer Agi: <professor> / <curso> / Módulo NN - …).
Materiais: PDFs do S3 + links da descrição (Google Docs/Sheets/Slides viram arquivo, o resto fica como link).
Aula em partes (subClasses) com vídeo: cada parte vira uma aula "NN.K - <parte>" na mesma pasta do módulo.
--universo: curso do Universo Subido na mesma plataforma (www.subido.com.br/curso/<id>, ex.: GTO). O "professor"
da coleta é o nome do curso e cada trilha vira subpasta "N - <Trilha>":
Universo Subido / GTO - Gestão de Tráfego Orgânico / 1 - Fundamentos do Tráfego Orgânico / Módulo NN - … / NN - <aula>
--numerar: o mesmo "N - <Trilha>" num professor da Década (Priscila Zillo: trilhas Boas-vindas, Produto, … Lives).
--extra N: a trilha N da coleta (sem ordem no site, mostrada no fim como "Conteúdo Extra") vira "Extra - <trilha>".
"""
import argparse
import html
import json
import re
import sys
import urllib.request
from pathlib import Path

import servidor
from enviar_coleta import LIB_PADRAO, escrever_sem_servidor, material

PLATAFORMA = "decada-milionaria"
BASE_AULA = "https://adecadamilionaria.com.br/curso/{cid}/conteudos/aula/{id}"
PEQUENAS = {"a", "o", "as", "os", "e", "de", "do", "da", "dos", "das", "em", "no", "na", "para", "por", "com"}


def ids_ja_capturados():
    ids = set()
    for j in servidor.PASTA_CURSOS.rglob("aula.json"):
        url = json.loads(j.read_text(encoding="utf-8")).get("url", "")
        if "/curso/" in url and "/conteudos/aula/" in url:
            ids.add(url.rsplit("/", 1)[-1])
    return ids


def sem_numero(t):
    """Alguns professores já numeram no site ("11 | Criação de vídeo"): a posição já vai na frente."""
    return re.sub(r"^\s*\d+\s*\|\s*", "", t or "") or t


def nome_trilha(t):
    """"FUNDAMENTOS DO TRÁFEGO ORGÂNICO" -> "Fundamentos do Tráfego Orgânico" (só quando vem tudo maiúsculo)."""
    t = (t or "").strip()
    if not t.isupper():
        return t
    return " ".join(w.lower() if i and w.lower() in PEQUENAS else w if len(w) <= 3 else w.capitalize()  # GTO, SEO
                    for i, w in enumerate(t.split()))


def texto_html(h):
    h = re.sub(r"<br\s*/?>|</p>|</li>", "\n", h or "", flags=re.I)
    return html.unescape(re.sub(r"<[^>]+>", "", h)).strip()


def links_html(h):
    return [(html.unescape(re.sub(r"<[^>]+>", "", t)).strip() or u, html.unescape(u))
            for u, t in re.findall(r'<a[^>]+href="([^"]+)"[^>]*>(.*?)</a>', h or "", flags=re.I | re.S)]


def postar(meta, lib, v, mats):
    player = f"https://player-{lib}.tv.pandavideo.com.br"
    meta = meta | {"video_id": v, "panda": {"biblioteca": lib, "video_id": v}}
    corpo = {"aulas": [{
        "meta": meta,
        "stream": {"url": f"https://b-{lib}.tv.pandavideo.com.br/{v}/playlist.m3u8",
                   "headers": {"Referer": f"{player}/", "Origin": player}},
        "legenda": None,  # o servidor busca; sem legenda baixa o áudio e marca "T - "
        "materiais": mats,
    }]}
    req = urllib.request.Request("http://localhost:8765/aulas", json.dumps(corpo).encode(),
                                 {"Content-Type": "application/json"})
    return json.loads(urllib.request.urlopen(req, timeout=120).read())["resultado"][0]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("coleta")
    ap.add_argument("--so-novas", action="store_true")
    ap.add_argument("--universo", action="store_true", help="curso do Universo Subido (www.subido.com.br/curso/<id>)")
    ap.add_argument("--numerar", action="store_true", help="trilhas numeradas como no site (já vale com --universo)")
    ap.add_argument("--extra", type=int, default=0,
                    help='temaN da trilha que o site mostra no fim como "Conteúdo Extra" (vem sem ordem): '
                         'vira "Extra - <trilha>" e as outras são renumeradas')
    args = ap.parse_args()
    global PLATAFORMA, BASE_AULA
    if args.universo:
        PLATAFORMA, BASE_AULA = "universo-subido", "https://www.subido.com.br/curso/{cid}/conteudos/aula/{id}"
    aulas = json.loads(Path(args.coleta).read_text(encoding="utf-8"))
    pular = ids_ja_capturados() if args.so_novas else set()
    erros = [a for a in aulas if a.get("erro")]
    for a in erros:
        print(f"ERRO NA COLETA  {a['mod']} / {a['rotulo']}: {a['erro']}", flush=True)
    for k, a in enumerate(aulas, 1):
        if a["id"] in pular or a.get("erro"):
            continue
        trilha = f"Módulo {a['modN']:02d} - {a['mod']}"
        secao = a["professor"]
        if (args.universo or args.numerar) and a.get("nTemas", 1) > 1:  # trilhas numeradas como no site
            n = "Extra" if a["temaN"] == args.extra else a["temaN"] - (0 < args.extra < a["temaN"])
            secao = f"{secao} / {n} - {nome_trilha(a['tema'])}"
        elif a.get("nTemas", 1) > 1:  # professor com vários cursos (Samer Agi): uma subpasta por curso
            secao = f"{secao} / {a['tema'].strip()}"
        largura = 3 if a["nAulas"] > 99 else 2
        meta = {"plataforma": PLATAFORMA, "secao": secao, "trilha": trilha,
                "titulo": f"{a['pos']:0{largura}d} - {sem_numero(a.get('titulo') or a['rotulo'])}", "data": "",
                "url": BASE_AULA.format(cid=a["cid"], id=a["id"])}
        mats = [material(m["nome"], m["url"]) for m in a.get("materiais", [])]
        vistos = {m["url"] for m in mats}
        for nome, url in links_html(a.get("descricao")) + [l for p in a.get("partes", []) for l in links_html(p["descricao"])]:
            if url.startswith("http") and url not in vistos:
                vistos.add(url)
                mats.append(material(nome, url))
        lib = a.get("lib") or LIB_PADRAO
        partes = [p for p in a.get("partes", []) if p.get("v")]
        if a.get("v"):
            r = postar(meta, lib, a["v"], mats)
            print(f"{k:4d}/{len(aulas)}  {'' if r.get('nova') else '(já estava) '}{trilha[:30]} | {meta['titulo']}", flush=True)
            if not r.get("nova"):  # mesmo vídeo já tem pasta em outro curso/módulo: aponta pra ela
                original = Path(json.loads(servidor.ARQ_ESTADO.read_text(encoding="utf-8"))[r["id"]]["pasta"])
                if servidor.sem_t(original) != servidor.pasta_da_aula(meta):
                    rel = servidor.sem_t(original).relative_to(servidor.PASTA_CURSOS)
                    p = escrever_sem_servidor(meta, mats, "MESMA AULA.md",
                                              f"# Mesma aula (mesmo vídeo) de\n\n`#CURSOS/{rel.as_posix()}`\n\n"
                                              "A legenda/transcrição está lá; aqui ficam só os dados e materiais desta posição.\n")
                    print(f"      MESMA AULA  {p.relative_to(servidor.PASTA_CURSOS)}  ->  {rel}", flush=True)
        elif not partes:
            corpo = texto_html(a.get("descricao")) or "(nada na página além do título)"
            outros = " ".join(a.get("iframes") or [])
            p = escrever_sem_servidor(meta, mats, "SEM VIDEO PANDA.md",
                                      f"# Aula sem vídeo do Panda\n\nPlayer: {a.get('player')}  {outros}\n\n{corpo}\n")
            print(f"{k:4d}/{len(aulas)}  SEM VÍDEO  {p.relative_to(servidor.PASTA_CURSOS)}", flush=True)
        for j, parte in enumerate(partes, 1):
            nome = re.sub(r"^\s*\d+\.\d+\s*-?\s*", "", parte["titulo"] or "") or parte["titulo"]  # "2.1 - X" -> "X"
            mp = meta | {"titulo": f"{a['pos']:0{largura}d}.{j} - {nome}"}
            r = postar(mp, lib, parte["v"], mats if not a.get("v") and j == 1 else [])
            print(f"{k:4d}/{len(aulas)}    parte {j}: {mp['titulo']}", flush=True)
        if a.get("v") and texto_html(a.get("descricao")):
            pasta = servidor.pasta_atual(servidor.pasta_da_aula(meta)) or servidor.pasta_da_aula(meta)
            pasta.mkdir(parents=True, exist_ok=True)
            (pasta / "descricao.md").write_text(f"# {meta['titulo']}\n\n{texto_html(a['descricao'])}\n", encoding="utf-8")
    print(f"fim: {len(aulas)} aulas na coleta, {len(erros)} com erro na coleta", flush=True)


if __name__ == "__main__":
    sys.exit(main())
