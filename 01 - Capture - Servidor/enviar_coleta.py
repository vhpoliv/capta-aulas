"""Manda pro servidor do Capta as aulas de uma coleta do Universo Subido feita no navegador
(coleta_universo.js -> /ponte -> coletas/<nome>.json), no mesmo formato da extensão.

Uso (com o servidor ligado):
    .venv\\Scripts\\python.exe enviar_coleta.py coletas\\<nome>.json [--so-novas]

- Pasta da aula = posição no módulo + título sem o número do site ("ABC | X" -> "03 - ABC - X").
- Materiais: PDFs do S3 e Google Docs/Sheets públicos vão como arquivo; o resto (ChatGPT, Miro…) fica como link.
- Mesmo vídeo já capturado em outro lugar (ex.: módulo "Subido PROfessor" de um curso = aula do curso
  Subido PROfessor): não duplica o texto, cria a pasta com aula.json + "MESMA AULA.md" apontando pra original.
- Aula sem vídeo do Panda: guia(s) do Tango -> passo-a-passo.md com imagens (tango.py); só texto nas partes
  (acordeão) -> conteudo.md; nada -> "SEM VIDEO PANDA.md" (o que tinha na página).
- --so-novas: pula as aulas cujo id do site já está em alguma pasta (pra lives/módulos novos).
"""
import argparse
import base64
import json
import re
import sys
import urllib.request
from pathlib import Path

import tango
import servidor  # só as funções de nome de pasta (não liga o servidor)

LIB_PADRAO = "vz-d2478a00-5e1"
BASE_AULA = "https://www.subido.com.br/cst/a7f2ebbd-d42f-450c-a596-950ae9d4de4c/conteudos/aula/"
UA = {"User-Agent": "Mozilla/5.0"}
SECOES = {  # id do curso no site (8 primeiros) -> nome da pasta
    "c34d3bac": "Curso Subido de Tráfego",
    "ede8e4f1": "Curso Subido de Prospecção e Vendas",
    "36932d14": "Curso de Especialização de Tráfego",
    "c138df13": "Curso de Habilidades Complementares",
    "79d0f079": "Curso de Dados, Traqueamento e Relatórios",
    "dee304e5": "Lives Comunitárias",
    "4e6933d4": "Gravação de Lives e Eventos",
    "a9e7e46f": "Espanhol para Gestores de Tráfego",
    "677d17f8": "Estruturação de Agências",
    "01a65090": "Subido PROfessor",
}


def secao(a):
    return SECOES.get(a["cid"][:8]) or " ".join(p.capitalize() for p in a["curso"].lower().split())


def titulo(pos, bruto, largura):
    m = re.match(r"^\s*(\d+|ABC)\s*\|\s*(.+)$", bruto or "")
    if not m:
        return f"{pos:0{largura}d} - {bruto or 'aula'}"
    return f"{pos:0{largura}d} - ABC - {m[2]}" if m[1] == "ABC" else f"{pos:0{largura}d} - {m[2]}"


def baixar(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
        return r.read(), r.headers.get("content-type", "")


def material(nome, url):
    m = {"nome": nome, "url": url}
    exp = None
    if ext := re.search(r"\.(pdf|xlsx?|docx?|pptx?|csv|zip)($|\?)", url, re.I):
        exp = (url, "." + ext[1].lower())
    elif g := re.search(r"docs\.google\.com/document/d/([\w-]+)", url):
        exp = (f"https://docs.google.com/document/d/{g[1]}/export?format=pdf", ".pdf")
    elif g := re.search(r"docs\.google\.com/spreadsheets/d/([\w-]+)", url):
        exp = (f"https://docs.google.com/spreadsheets/d/{g[1]}/export?format=xlsx", ".xlsx")
    elif g := re.search(r"docs\.google\.com/presentation/d/([\w-]+)", url):
        exp = (f"https://docs.google.com/presentation/d/{g[1]}/export/pdf", ".pdf")
    if exp:
        try:
            dados, tipo = baixar(exp[0])
            if "text/html" in tipo:
                raise RuntimeError("pede login")
            m |= {"arquivo": f"{nome}{exp[1]}", "base64": base64.b64encode(dados).decode()}
        except Exception as e:
            print(f"     (só link) {nome}: {e}", flush=True)
    return m


def ids_ja_capturados():
    ids = set()
    for j in servidor.PASTA_CURSOS.rglob("aula.json"):
        url = json.loads(j.read_text(encoding="utf-8")).get("url", "")
        if url.rstrip("/") != BASE_AULA.rstrip("/"):
            ids.add(url.rsplit("/", 1)[-1])
    return ids


def escrever_sem_servidor(meta, materiais, arquivo, texto):
    pasta = servidor.pasta_da_aula(meta)
    pasta.mkdir(parents=True, exist_ok=True)
    (pasta / "aula.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
    if materiais:
        (pasta / "materiais").mkdir(exist_ok=True)
        linhas = ["# Materiais de apoio", ""]
        for m in materiais:
            if m.get("base64"):
                (pasta / "materiais" / servidor.nome_pasta(m["arquivo"])).write_bytes(base64.b64decode(m["base64"]))
            linhas.append(f"- [{m['nome']}]({m['url']})" + ("" if m.get("base64") else " (só link)"))
        (pasta / "materiais" / "materiais.md").write_text("\n".join(linhas) + "\n", encoding="utf-8")
    (pasta / arquivo).write_text(texto, encoding="utf-8")
    if arquivo != "SEM VIDEO PANDA.md":  # coleta antiga achou "sem vídeo"; agora tem o conteúdo
        (pasta / "SEM VIDEO PANDA.md").unlink(missing_ok=True)
    return pasta


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("coleta")
    ap.add_argument("--so-novas", action="store_true")
    args = ap.parse_args()
    aulas = json.loads(Path(args.coleta).read_text(encoding="utf-8"))
    pular = ids_ja_capturados() if args.so_novas else set()
    por_mod = {}
    for a in aulas:
        por_mod[(a["cid"], a["modN"])] = por_mod.get((a["cid"], a["modN"]), 0) + 1
    duplicadas, depois = [], []
    estado_ini = json.loads(servidor.ARQ_ESTADO.read_text(encoding="utf-8")) if servidor.ARQ_ESTADO.exists() else {}
    repetidas = 0
    for k, a in enumerate(aulas, 1):
        if a["id"] in pular:
            continue
        largura = 3 if por_mod[(a["cid"], a["modN"])] > 99 else 2
        meta = {"plataforma": "universo-subido", "secao": secao(a), "trilha": f"Módulo {a['modN']:03d} | {a['mod']}",
                "titulo": titulo(a["pos"], a.get("titulo") or a.get("rotulo"), largura), "data": "",
                "url": BASE_AULA + a["id"]}
        lib = a.get("lib") or LIB_PADRAO
        partes = a.get("partes") or []
        tangos = list(dict.fromkeys(
            [s for s in (a.get("semVideo") or "").split() if "tango.us" in s]
            + [s for p in partes for s in p["srcs"] if "tango.us" in s]))
        pandas = list(dict.fromkeys(
            m[1] for p in partes for s in p["srcs"] if (m := re.search(r"pandavideo\.com\.br/embed/\?v=([\w-]+)", s))))
        if len(pandas) > 1:
            print(f"     ATENÇÃO {meta['titulo']}: {len(pandas)} vídeos em partes — só o 1º vai pro servidor", flush=True)
        if not a.get("v") and pandas:
            a["v"] = pandas[0]
        if a.get("v") and not tangos:
            ja = estado_ini.get(servidor.id_da_aula({"meta": {"plataforma": meta["plataforma"], "video_id": a["v"]}}))
            if ja and servidor.sem_t(Path(ja["pasta"])) == servidor.pasta_da_aula(meta):
                repetidas += 1
                continue  # reenvio da mesma aula: nada a fazer (nem baixar materiais de novo)
        mats = [material(m["nome"], m["url"]) for m in a.get("materiais", [])]
        if not a.get("v"):
            if tangos:
                p = escrever_sem_servidor(meta, mats, "aula.json", json.dumps(meta, ensure_ascii=False, indent=1))
                n = tango.montar(p, tangos, meta["titulo"])
                print(f"{k:4d}/{len(aulas)}  TANGO ({len(tangos)} guia(s), {n} imagens)  {p.relative_to(servidor.PASTA_CURSOS)}", flush=True)
            elif any(p["txt"] for p in partes):
                corpo = "\n\n".join(f"## {p['t']}\n\n{p['txt']}" for p in partes)
                p = escrever_sem_servidor(meta, mats, "conteudo.md", f"# {meta['titulo']}\n\n{corpo}\n")
                print(f"{k:4d}/{len(aulas)}  TEXTO  {p.relative_to(servidor.PASTA_CURSOS)}", flush=True)
            else:
                p = escrever_sem_servidor(meta, mats, "SEM VIDEO PANDA.md",
                                          "# Aula sem vídeo do Panda\n\nNa página havia: " + (a.get("semVideo") or "(nada)") + "\n")
                print(f"{k:4d}/{len(aulas)}  SEM VÍDEO  {p.relative_to(servidor.PASTA_CURSOS)}", flush=True)
            continue
        if tangos:
            depois.append((meta, tangos))
        meta |= {"video_id": a["v"], "panda": {"biblioteca": lib, "video_id": a["v"]}}
        player = f"https://player-{lib}.tv.pandavideo.com.br"
        corpo = {"aulas": [{
            "meta": meta,
            "stream": {"url": f"https://b-{lib}.tv.pandavideo.com.br/{a['v']}/playlist.m3u8",
                       "headers": {"Referer": f"{player}/", "Origin": player}},
            "legenda": None,  # o servidor busca; sem legenda baixa o áudio e marca "T - "
            "materiais": mats,
        }]}
        req = urllib.request.Request("http://localhost:8765/aulas", json.dumps(corpo).encode(),
                                     {"Content-Type": "application/json"})
        r = json.loads(urllib.request.urlopen(req, timeout=120).read())["resultado"][0]
        if r.get("nova"):
            print(f"{k:4d}/{len(aulas)}  {meta['secao'][:22]} | {meta['trilha'][:14]} | {meta['titulo']}", flush=True)
        else:
            duplicadas.append((meta, mats, r["id"]))
    # aula com vídeo e também guia(s) do Tango nas partes: passo a passo na mesma pasta
    for meta, tangos in depois:
        pasta = servidor.pasta_atual(servidor.pasta_da_aula(meta)) or servidor.pasta_da_aula(meta)
        n = tango.montar(pasta, tangos, meta["titulo"])
        print(f"      + TANGO ({n} imagens)  {pasta.relative_to(servidor.PASTA_CURSOS)}", flush=True)
    # o mesmo vídeo já tinha pasta: aponta pra ela em vez de duplicar o texto
    estado = json.loads(servidor.ARQ_ESTADO.read_text(encoding="utf-8"))
    for meta, mats, aula_id in duplicadas:
        original = Path(estado[aula_id]["pasta"])
        if servidor.pasta_da_aula(meta) == servidor.sem_t(original):
            continue  # é a própria aula (reenvio)
        rel = servidor.sem_t(original).relative_to(servidor.PASTA_CURSOS)
        p = escrever_sem_servidor(meta, mats, "MESMA AULA.md",
                                  f"# Mesma aula (mesmo vídeo) de\n\n`#CURSOS/{rel.as_posix()}`\n\n"
                                  "A legenda/transcrição está lá; aqui ficam só os dados e materiais desta posição.\n")
        print(f"      MESMA AULA  {p.relative_to(servidor.PASTA_CURSOS)}  ->  {rel}", flush=True)
    print(f"fim: {len(aulas)} aulas na coleta, {repetidas} já estavam capturadas, "
          f"{len(duplicadas)} com o mesmo vídeo de outra pasta", flush=True)


if __name__ == "__main__":
    sys.exit(main())
