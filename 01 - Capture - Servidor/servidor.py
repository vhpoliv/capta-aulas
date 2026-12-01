"""Servidor local do Capta.

Recebe aulas da extensão do Chrome (POST /aulas), processa uma por vez:
salva materiais -> legenda (se a aula tiver, vira <título>.txt/.vtt e acabou)
-> senão extrai o áudio (pro 02 - Transcribe) -> opcionalmente transcreve aqui.
Tudo vai pra #CURSOS/<curso>/<seção>/<trilha>/<data - título>/.
Estado em estado.json: se fechar no meio, retoma de onde parou.
"""
import base64
import hashlib
import json
import os
import queue
import re
import threading
import time
import traceback
import unicodedata
from datetime import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import audio
import legenda
import transcrever

BASE = Path(__file__).parent
CONFIG = json.loads((BASE / "config.json").read_text(encoding="utf-8"))
ARQ_ESTADO = BASE / "estado.json"
# relativo à raiz do projeto (pasta acima desta), pra continuar funcionando se o projeto mudar de lugar
PASTA_CURSOS = (BASE.parent / CONFIG.get("pasta_cursos", "#CURSOS")).resolve()
FINALIZADOS = ("concluido", "baixado", "legenda", "erro")
PASTA_COLETAS = BASE / "coletas"  # listas de aulas coletadas no navegador (GET /ponte -> POST /coleta)
PONTE_HTML = """<!doctype html><meta charset="utf-8"><title>Capta - ponte</title>
<body style="font:14px system-ui;padding:16px"><b>Capta</b> — ponte aberta. Pode deixar esta aba aberta.<pre id="log"></pre>
<script>
const log = (t) => document.getElementById('log').textContent += t + '\\n';
addEventListener('message', async (ev) => {
  if (!/^https:\\/\\/(((www|pro[\\w-]*)\\.subido|adecadamilionaria)\\.com\\.br|[\\w-]+\\.curseduca\\.pro)$/.test(ev.origin) || !ev.data || ev.data.tipo !== 'capta-coleta') return;
  try {
    const r = await (await fetch('/coleta', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ nome: ev.data.nome, dados: ev.data.dados }) })).json();
    log(new Date().toLocaleTimeString() + '  ' + r.arquivo);
    ev.source.postMessage({ tipo: 'capta-ok', nome: ev.data.nome }, ev.origin);
  } catch (e) { log('erro: ' + e); ev.source.postMessage({ tipo: 'capta-erro', nome: ev.data.nome, erro: String(e) }, ev.origin); }
});
// a aba pede de volta uma coleta já gravada (pra retomar depois de recarregar)
addEventListener('message', async (ev) => {
  if (!/^https:\\/\\/(((www|pro[\\w-]*)\\.subido|adecadamilionaria)\\.com\\.br|[\\w-]+\\.curseduca\\.pro)$/.test(ev.origin) || !ev.data || ev.data.tipo !== 'capta-ler') return;
  const r = await fetch('/coleta/' + encodeURIComponent(ev.data.nome));
  ev.source.postMessage({ tipo: 'capta-dados', nome: ev.data.nome, dados: r.ok ? await r.json() : null }, ev.origin);
});
if (opener) opener.postMessage({ tipo: 'capta-ponte-pronta' }, '*');
</script>"""

trava = threading.Lock()
fila = queue.Queue()
aulas = json.loads(ARQ_ESTADO.read_text(encoding="utf-8")) if ARQ_ESTADO.exists() else {}
legendas_recebidas = {}  # aula_id -> legenda que a extensão já baixou (só em memória: o VTT é grande)


def log(msg):
    print(f"[{datetime.now():%H:%M:%S}] {msg}", flush=True)


def salvar_estado():
    with trava:
        tmp = ARQ_ESTADO.with_suffix(".tmp")
        tmp.write_text(json.dumps(aulas, ensure_ascii=False, indent=1), encoding="utf-8")
        # antivírus/indexador do Windows às vezes segura o arquivo por um instante ("Acesso negado")
        for tentativa in range(10):
            try:
                tmp.replace(ARQ_ESTADO)
                break
            except PermissionError:
                if tentativa == 9:
                    raise
                time.sleep(0.3)


def gravar_erros():
    """ERROS.md na raiz de #CURSOS: título, link e motivo de cada aula que falhou (some quando recaptura com sucesso)."""
    try:
        with trava:
            falhas = [x for x in aulas.values() if x.get("status") == "erro"]
        arq = PASTA_CURSOS / "ERROS.md"
        if not falhas:
            if arq.exists():
                arq.unlink()
            return
        linhas = ["# Aulas que deram erro (abrir o link e capturar de novo)", ""]
        for x in falhas:
            m = x.get("meta", {})
            linhas.append(f"- [{m.get('titulo')}]({m.get('url')})")
            linhas.append(f"  {m.get('trilha') or ''} | {str(x.get('erro'))[:120]}")
        PASTA_CURSOS.mkdir(parents=True, exist_ok=True)
        arq.write_text(chr(10).join(linhas) + chr(10), encoding="utf-8")
    except Exception:
        traceback.print_exc()


def gravar_mapa():
    """MAPA.md na raiz de #CURSOS: tudo que já foi visto, por curso / seção / trilha, com status e link."""
    try:
        with trava:
            todas = list(aulas.values())
        grupos = {}
        for x in todas:
            m = x.get("meta", {})
            chave = " / ".join(p for p in (m.get("plataforma"), m.get("secao"), m.get("trilha")) if p) or "sem trilha"
            grupos.setdefault(chave, []).append(x)
        marca = {"legenda": "texto", "concluido": "transcrita", "baixado": "só áudio (falta transcrever)", "erro": "ERRO"}
        linhas = ["# Mapa do que já foi capturado", "", f"{len(todas)} aulas. Atualizado a cada captura.", ""]
        for chave in sorted(grupos):
            lista = grupos[chave]
            linhas.append(f"## {chave} ({len(lista)})")
            for x in sorted(lista, key=lambda a: a.get("criado_em", 0)):
                m = x.get("meta", {})
                linhas.append(f"- [{marca.get(x.get('status'), x.get('status'))}] [{m.get('titulo')}]({m.get('url')})")
            linhas.append("")
        PASTA_CURSOS.mkdir(parents=True, exist_ok=True)
        (PASTA_CURSOS / "MAPA.md").write_text(chr(10).join(linhas), encoding="utf-8")
    except Exception:
        traceback.print_exc()


def atualizar(aula_id, **campos):
    with trava:
        aulas[aula_id].update(campos)
    salvar_estado()
    if "status" in campos:
        gravar_erros()
        gravar_mapa()


def slug(texto, limite=80):
    texto = unicodedata.normalize("NFKD", str(texto or "")).encode("ascii", "ignore").decode()
    texto = re.sub(r"[^\w\s-]", "", texto).strip().lower()
    return re.sub(r"[\s_-]+", "-", texto)[:limite].strip("-") or "sem-nome"


def nome_pasta(texto, limite=100):
    """Nome legível pro Windows: mantém acentos, remove só caracteres proibidos."""
    texto = re.sub(r'[<>:"/\\|?*\x00-\x1f]', "-", str(texto or "")).strip(" .")
    return re.sub(r"\s+", " ", texto)[:limite].strip(" .") or "sem-nome"


def id_da_aula(a):
    meta = a.get("meta", {})
    chave = meta.get("video_id") or (a.get("stream") or {}).get("url", "").split("?")[0] or meta.get("url")
    return hashlib.sha1(f'{meta.get("plataforma")}|{chave}'.encode()).hexdigest()[:16]


def pasta_da_aula(meta):
    titulo = meta.get("titulo") or "aula"
    nome = f'{meta["data"]} - {titulo}' if meta.get("data") else titulo
    plataforma = meta.get("plataforma") or "outros"
    curso = CONFIG.get("cursos", {}).get(plataforma) or nome_pasta(plataforma)
    pasta = PASTA_CURSOS / curso
    # seção "Samer Agi / Curso X" = subpasta (professor da Década com vários cursos dentro)
    for parte in [*str(meta.get("secao") or "").split(" / "), meta.get("trilha")]:
        if parte:
            pasta /= nome_pasta(parte, 45)  # legível ("Módulo 002 - O Método…"), organizado por módulo
    return pasta / nome_pasta(nome, 55)


# "T - <pasta>" = aula sem legenda, com audio.m4a esperando o 02 - Transcribe.
# O transcritor só olha essas pastas e tira o "T - " quando termina.
PREFIXO_T = "T - "


def com_t(p):
    return p if p.name.startswith(PREFIXO_T) else p.with_name(PREFIXO_T + p.name)


def sem_t(p):
    return p.with_name(p.name[len(PREFIXO_T):]) if p.name.startswith(PREFIXO_T) else p


def pasta_atual(p):
    """A pasta da aula como está no disco agora (com ou sem "T - "), ou None se não existe."""
    p = sem_t(Path(p))
    return next((x for x in (com_t(p), p) if x.exists()), None)


def registrar(a):
    aula_id = id_da_aula(a)
    pasta = pasta_da_aula(a.get("meta", {}))
    with trava:
        existente = aulas.get(aula_id)
        # recaptura se deu erro ou se a pasta antiga sumiu (ex.: capturas de antes da mudança pro #CURSOS)
        if existente and existente["status"] != "erro" and pasta_atual(existente["pasta"]):
            return aula_id, False
        aulas[aula_id] = {
            "id": aula_id, "status": "na_fila", "progresso": 0, "erro": None,
            "meta": a.get("meta", {}), "stream": a.get("stream"),
            "materiais": [{"nome": m.get("nome"), "url": m.get("url")} for m in a.get("materiais", [])],
            "pasta": str(pasta_atual(pasta) or pasta),
            "criado_em": time.time(),
        }
    if (a.get("legenda") or {}).get("vtt"):
        legendas_recebidas[aula_id] = a["legenda"]
    salvar_estado()
    salvar_materiais(aula_id, a.get("materiais", []))
    fila.put(aula_id)
    return aula_id, True


def salvar_materiais(aula_id, materiais):
    """Grava os arquivos que a extensão já exportou (Google Docs -> PDF, Sheets -> XLSX, com o login
    do navegador) e sempre escreve materiais.md com todos os links (Miro etc. ficam só como link)."""
    if not materiais:
        return
    pasta = Path(aulas[aula_id]["pasta"]) / "materiais"
    pasta.mkdir(parents=True, exist_ok=True)
    linhas = ["# Materiais de apoio", ""]
    for m in materiais:
        nome = m.get("nome") or "material"
        situacao = "só link"
        if m.get("base64"):
            arquivo = nome_pasta(m.get("arquivo") or nome, 60)
            try:
                (pasta / arquivo).write_bytes(base64.b64decode(m["base64"]))
                situacao = f"arquivo: `{arquivo}`"
            except Exception as e:
                log(f"material '{arquivo}' não salvo: {e}")
        linhas.append(f"- **{nome}**: {m.get('url')} ({situacao})")
    (pasta / "materiais.md").write_text("\n".join(linhas) + "\n", encoding="utf-8")


def obter_legenda(aula_id, meta):
    recebida = legendas_recebidas.pop(aula_id, None)
    if recebida:
        return recebida
    panda = meta.get("panda") or {}
    if panda.get("biblioteca") and panda.get("video_id"):
        return legenda.baixar_panda(panda["biblioteca"], panda["video_id"], log=log)
    # outros players (Curseduca etc.): a legenda, se houver, vem como faixa dentro da master playlist
    stream = aulas[aula_id].get("stream") or {}
    if stream.get("url"):
        return legenda.baixar_hls(stream["url"], stream.get("headers"), log=log)
    return None


def salvar_legenda(pasta, meta, leg):
    """<título>.vtt (original, com tempos) e <título>.txt (texto limpo)."""
    nome = nome_pasta(meta.get("titulo") or "aula", 45)
    (pasta / f"{nome}.vtt").write_text(leg["vtt"], encoding="utf-8")
    (pasta / f"{nome}.txt").write_text(legenda.vtt_para_texto(leg["vtt"]), encoding="utf-8")
    return nome


def processar(aula_id):
    a = aulas[aula_id]
    meta = a["meta"]
    pasta = pasta_atual(a["pasta"]) or Path(a["pasta"])  # pode já estar com "T - "
    pasta.mkdir(parents=True, exist_ok=True)
    arq_audio = pasta / "audio.m4a"
    log(f"▶ {meta.get('trilha')} / {meta.get('titulo')}")
    # metadados da aula: o 02 - Transcribe monta o .md a partir deles
    (pasta / "aula.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")

    # 1. Legenda: já é a transcrição, dispensa o áudio
    if CONFIG.get("baixar_legenda", True):
        atualizar(aula_id, status="baixando_legenda", progresso=0)
        try:
            leg = obter_legenda(aula_id, meta)
        except Exception as e:  # qualquer falha na legenda cai pro áudio
            log(f"falha ao buscar legenda: {e}")
            leg = None
        if leg:
            nome = salvar_legenda(pasta, meta, leg)
            atualizar(aula_id, status="legenda", progresso=100, legenda=leg["idioma"],
                      concluido_em=time.time())
            log(f"✔ legenda {leg['idioma']} salva: {pasta / nome}.txt")
            return
        log("sem legenda: vou baixar o áudio")

    # 2. Sem legenda: áudio (checa DRM antes de baixar)
    if not (a.get("stream") or {}).get("url"):
        raise RuntimeError("a legenda não veio e não há vídeo pra baixar o áudio")

    # marca a pasta com "T - " (a não ser que já tenha sido transcrita antes)
    if not (pasta / "transcricao.md").exists() and pasta != com_t(pasta):
        if not com_t(pasta).exists():
            pasta.rename(com_t(pasta))
        pasta = com_t(pasta)
        atualizar(aula_id, pasta=str(pasta))
    arq_audio = pasta / "audio.m4a"

    ultimo = [0]

    def prog(p):
        if round(p * 100) != ultimo[0]:
            ultimo[0] = round(p * 100)
            atualizar(aula_id, progresso=ultimo[0])

    if not arq_audio.exists():
        atualizar(aula_id, status="baixando_audio", progresso=0)
        audio.extrair_audio(a["stream"]["url"], a["stream"].get("headers"), arq_audio,
                            progresso=prog, log=log)

    if not CONFIG.get("transcrever", True):
        atualizar(aula_id, status="baixado", progresso=100, concluido_em=time.time())
        log(f"✔ áudio salvo em {pasta}")
        return

    ultimo[0] = 0
    atualizar(aula_id, status="transcrevendo", progresso=0)
    segmentos, duracao = transcrever.transcrever(arq_audio, CONFIG, progresso=prog, log=log)
    (pasta / "transcricao.json").write_text(
        json.dumps({"meta": meta, "duracao": duracao, "segmentos": segmentos}, ensure_ascii=False),
        encoding="utf-8")
    (pasta / "transcricao.md").write_text(
        transcrever.montar_markdown({**meta, "url": meta.get("url")}, segmentos, duracao, CONFIG),
        encoding="utf-8")
    if not CONFIG.get("manter_audio", True):
        arq_audio.unlink(missing_ok=True)
    if pasta != sem_t(pasta) and not sem_t(pasta).exists():
        pasta = pasta.rename(sem_t(pasta))
    atualizar(aula_id, status="concluido", progresso=100, pasta=str(pasta), concluido_em=time.time())
    log(f"✔ salvo em {pasta}")


def trabalhador():
    while True:
        aula_id = fila.get()
        try:
            processar(aula_id)
        except Exception as e:
            traceback.print_exc()
            atualizar(aula_id, status="erro", erro=str(e)[:500])


# Quem pode falar com o servidor: a extensão Capta, a própria ponte, os scripts locais (sem Origin)
# e os sites de curso. Qualquer outra página aberta no navegador é recusada.
EXTENSAO = "chrome-extension://piimagdombffhodfnlifgehhhfpidaek"
SITES_DE_CURSO = re.compile(r"https://(((www|pro[\w-]*)\.subido|(www\.)?adecadamilionaria)\.com\.br|[\w-]+\.curseduca\.pro)")


class Handler(BaseHTTPRequestHandler):
    def _permitido(self):
        porta = CONFIG.get("porta", 8765)
        locais = (f"localhost:{porta}", f"127.0.0.1:{porta}")
        origem = self.headers.get("Origin")
        ok = self.headers.get("Host") in locais and (
            origem is None or origem == EXTENSAO or origem in [f"http://{x}" for x in locais]
            or bool(SITES_DE_CURSO.fullmatch(origem)))
        if not ok:
            log(f"pedido recusado (origem: {origem})")
            self.send_response(403)
            self.send_header("Content-Length", "0")
            self.end_headers()
        return ok

    def _cors(self):
        origem = self.headers.get("Origin")
        if origem:
            self.send_header("Access-Control-Allow-Origin", origem)
            self.send_header("Vary", "Origin")

    def _responder(self, codigo, corpo):
        dados = json.dumps(corpo, ensure_ascii=False).encode("utf-8")
        self.send_response(codigo)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self._cors()
        self.send_header("Content-Length", str(len(dados)))
        self.end_headers()
        self.wfile.write(dados)

    def do_OPTIONS(self):
        if not self._permitido():
            return
        self.send_response(204)
        self._cors()
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        if not self._permitido():
            return
        if self.path.startswith("/ponte"):
            # página aberta pela aba do site (window.open): recebe a coleta por postMessage e grava via /coleta,
            # porque o Chrome bloqueia fetch direto de um site pro localhost (acesso à rede local)
            dados = PONTE_HTML.encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(dados)))
            self.end_headers()
            self.wfile.write(dados)
            return
        if self.path.startswith("/coleta/"):
            nome = re.sub(r"[^\w.-]", "_", self.path.split("/coleta/", 1)[1])[:80]
            arq = PASTA_COLETAS / f"{nome}.json"
            if arq.exists():
                return self._responder(200, json.loads(arq.read_text(encoding="utf-8")))
            return self._responder(404, {"ok": False})
        if self.path.startswith("/web/"):
            raiz = (BASE / "web").resolve()
            arq = (raiz / self.path[5:].split("?")[0]).resolve()
            if arq.is_relative_to(raiz) and arq.is_file():
                dados = arq.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "text/javascript; charset=utf-8")
                self._cors()
                self.send_header("Content-Length", str(len(dados)))
                self.end_headers()
                self.wfile.write(dados)
                return
            return self._responder(404, {"ok": False})
        if self.path.startswith("/status"):
            with trava:
                lista = sorted(aulas.values(), key=lambda x: x["criado_em"], reverse=True)
                resumo = [{k: x.get(k) for k in ("id", "status", "progresso", "erro", "pasta")}
                          | {"titulo": x["meta"].get("titulo"), "trilha": x["meta"].get("trilha"), "url": x["meta"].get("url"), "secao": x["meta"].get("secao")}
                          for x in lista]
            return self._responder(200, {"ok": True, "cursos": str(PASTA_CURSOS),
                                         "transcrever": CONFIG.get("transcrever", True), "aulas": resumo})
        self._responder(404, {"ok": False})

    def do_POST(self):
        if not self._permitido():
            return
        try:
            corpo = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        except json.JSONDecodeError:
            return self._responder(400, {"ok": False, "erro": "JSON inválido"})
        if self.path == "/aulas":
            resultado = []
            for a in corpo.get("aulas", []):
                if not (a.get("stream") or {}).get("url") and not (a.get("legenda") or {}).get("vtt"):
                    resultado.append({"titulo": a.get("meta", {}).get("titulo"), "erro": "sem stream"})
                    continue
                aula_id, nova = registrar(a)
                resultado.append({"id": aula_id, "titulo": a["meta"].get("titulo"), "nova": nova})
            return self._responder(200, {"ok": True, "resultado": resultado})
        if self.path == "/coleta":
            nome = re.sub(r"[^\w.-]", "_", str(corpo.get("nome") or "coleta"))[:80]
            PASTA_COLETAS.mkdir(exist_ok=True)
            (PASTA_COLETAS / f"{nome}.json").write_text(
                json.dumps(corpo.get("dados"), ensure_ascii=False, indent=1), encoding="utf-8")
            return self._responder(200, {"ok": True, "arquivo": f"{nome}.json"})
        if self.path == "/desligar":
            # o que estiver pela metade volta pra fila no próximo início (ver main)
            self._responder(200, {"ok": True})
            threading.Thread(target=lambda: (time.sleep(0.3), os._exit(0)), daemon=True).start()
            return
        if self.path == "/reprocessar":
            aula_id = corpo.get("id")
            if aula_id in aulas:
                atualizar(aula_id, status="na_fila", erro=None, progresso=0)
                fila.put(aula_id)
                return self._responder(200, {"ok": True})
        self._responder(404, {"ok": False})

    def log_message(self, *args):
        pass


def main():
    # retoma o que ficou pela metade
    for aula_id, a in sorted(aulas.items(), key=lambda kv: kv[1]["criado_em"]):
        if a["status"] not in FINALIZADOS:
            a["status"] = "na_fila"
            fila.put(aula_id)
    gravar_erros()
    gravar_mapa()
    threading.Thread(target=trabalhador, daemon=True).start()
    porta = CONFIG.get("porta", 8765)
    log(f"Capta rodando em http://localhost:{porta}  |  cursos: {PASTA_CURSOS}")
    log(f"{fila.qsize()} aula(s) na fila")
    ThreadingHTTPServer(("127.0.0.1", porta), Handler).serve_forever()


if __name__ == "__main__":
    main()
