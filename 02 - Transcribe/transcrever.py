"""Transcreve em lote os áudios das aulas usando faster-whisper (local, GPU).

Uso:
    python transcrever.py "..\\#CURSOS"     (ou dois cliques em transcrever.bat)
    python transcrever.py <pasta> --saida "C:\\MeuVault\\Aulas"   # copia as notas para o vault
    python transcrever.py <pasta> --modelo large-v3                # mais preciso, mais lento

Só olha as pastas que começam com "T - " (o Capta marca assim as aulas sem legenda, que têm
áudio pra transcrever). Gera transcricao.md dentro da própria pasta e, ao terminar, tira o
"T - " do nome. Dá para interromper e rodar de novo: o que já foi feito perdeu o "T - ".
"""
import argparse
import glob
import json
import os
import re
import sys
import time
from pathlib import Path

# Disponibiliza as DLLs CUDA instaladas via pip (cuBLAS / cuDNN) para o ctranslate2
for _bin in glob.glob(os.path.join(sys.prefix, "Lib", "site-packages", "nvidia", "*", "bin")):
    os.add_dll_directory(_bin)
    os.environ["PATH"] = _bin + os.pathsep + os.environ["PATH"]

os.environ.setdefault("HF_HUB_DISABLE_SYMLINKS_WARNING", "1")

from faster_whisper import BatchedInferencePipeline, WhisperModel  # noqa: E402

EXTENSOES = {".m4a", ".mp3", ".wav", ".mp4", ".webm", ".ogg", ".aac"}
PREFIXO_T = "T - "        # pasta com áudio esperando transcrição (marcada pelo servidor do Capta)
PAUSA_PARAGRAFO = 2.0     # segundos de silêncio que abrem um novo parágrafo
MAX_PARAGRAFO = 90.0      # duração máxima de um parágrafo, em segundos


def hms(segundos: float) -> str:
    s = int(segundos)
    return f"{s // 3600:d}:{s % 3600 // 60:02d}:{s % 60:02d}"


def nome_seguro(texto: str) -> str:
    return re.sub(r'[<>:"/\\|?*]', "-", texto).strip()


def ler_metadados(pasta: Path) -> dict:
    arq = pasta / "aula.json"
    if arq.exists():
        try:
            return json.loads(arq.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"titulo": pasta.name.removeprefix(PREFIXO_T)}


def montar_markdown(meta: dict, paragrafos: list, duracao: float, modelo: str) -> str:
    titulo = meta.get("titulo") or "Aula"
    linhas = ["---"]
    for chave in ("titulo", "plataforma", "secao", "trilha", "data", "url"):
        if meta.get(chave):
            valor = str(meta[chave]).replace('"', '\\"')
            linhas.append(f'{chave}: "{valor}"')
    linhas += [
        f'duracao: "{hms(duracao)}"',
        f"transcrito_com: faster-whisper {modelo}",
        "tags: [aula, transcricao]",
        "---",
        "",
        f"# {titulo}",
        "",
    ]
    for inicio, texto in paragrafos:
        linhas.append(f"**[{hms(inicio)}]** {texto}")
        linhas.append("")
    return "\n".join(linhas)


def transcrever(modelo: BatchedInferencePipeline, audio: Path, nome_modelo: str, lote: int) -> tuple[str, float]:
    # aulas são em português; o aula.json do YouTube diz o idioma do vídeo ("auto" = o modelo descobre)
    idioma = ler_metadados(audio.parent).get("idioma") or "pt"
    segmentos, info = modelo.transcribe(
        str(audio),
        language=None if idioma == "auto" else idioma,
        batch_size=lote,                    # processa vários trechos em paralelo na GPU
        beam_size=5,
        vad_filter=True,                    # ignora silêncios (mais rápido, menos alucinação)
        condition_on_previous_text=False,   # evita loops de repetição em áudios longos
    )
    paragrafos, atual, inicio_par, fim_ant = [], [], None, 0.0
    ultimo_print = 0.0
    for seg in segmentos:
        texto = seg.text.strip()
        if not texto:
            continue
        if atual and (seg.start - fim_ant > PAUSA_PARAGRAFO or seg.start - inicio_par > MAX_PARAGRAFO):
            paragrafos.append((inicio_par, " ".join(atual)))
            atual = []
        if not atual:
            inicio_par = seg.start
        atual.append(texto)
        fim_ant = seg.end
        if time.time() - ultimo_print > 15:
            pct = 100 * seg.end / info.duration if info.duration else 0
            print(f"    {hms(seg.end)} / {hms(info.duration)}  ({pct:.0f}%)", flush=True)
            ultimo_print = time.time()
    if atual:
        paragrafos.append((inicio_par, " ".join(atual)))
    return montar_markdown(ler_metadados(audio.parent), paragrafos, info.duration, nome_modelo), info.duration


def main():
    ap = argparse.ArgumentParser(description="Transcrição em lote de aulas com faster-whisper")
    ap.add_argument("pasta", help="pasta raiz com as aulas (busca recursiva)")
    ap.add_argument("--saida", help="pasta extra (ex.: vault do Obsidian) para copiar as notas")
    ap.add_argument("--modelo", default="large-v3-turbo",
                    help="large-v3-turbo (padrão), large-v3, medium, small...")
    ap.add_argument("--lote", type=int, default=8,
                    help="trechos em paralelo na GPU (padrão 8; reduza para 4 se faltar memória)")
    ap.add_argument("--cpu", action="store_true", help="força rodar na CPU")
    ap.add_argument("--refazer", action="store_true", help="retranscreve mesmo se já existir")
    ap.add_argument("--listar", action="store_true", help="só lista as pastas \"T - \" pendentes, sem transcrever")
    args = ap.parse_args()

    raiz = Path(args.pasta)
    pastas_t = sorted(d for d in raiz.rglob(f"{PREFIXO_T}*") if d.is_dir())
    pendentes = []
    for pasta in pastas_t:
        if (pasta / "transcricao.md").exists() and not args.refazer:
            print(f"(já transcrita, só tirando o \"{PREFIXO_T}\") {pasta.name}")
            try:
                pasta.rename(pasta.with_name(pasta.name[len(PREFIXO_T):]))
            except OSError:
                pass
            continue
        audio = next((p for p in sorted(pasta.iterdir()) if p.suffix.lower() in EXTENSOES
                      and ".parcial" not in p.name), None)
        if audio:
            pendentes.append(audio)
        else:
            print(f"(sem áudio, pulando) {pasta.name}")
    print(f"{len(pendentes)} aula(s) com \"{PREFIXO_T}\" pra transcrever.")
    if args.listar:
        for audio in pendentes:
            print(f"  - {audio.parent.relative_to(raiz)}")
        return
    if not pendentes:
        return

    if args.cpu:
        whisper = WhisperModel(args.modelo, device="cpu", compute_type="int8")
    else:
        try:
            whisper = WhisperModel(args.modelo, device="cuda", compute_type="int8_float16")
        except Exception as e:
            print(f"GPU indisponível ({e}); usando CPU.")
            whisper = WhisperModel(args.modelo, device="cpu", compute_type="int8")
    modelo = BatchedInferencePipeline(model=whisper)

    saida = Path(args.saida) if args.saida else None
    if saida:
        saida.mkdir(parents=True, exist_ok=True)

    for i, audio in enumerate(pendentes, 1):
        print(f"\n[{i}/{len(pendentes)}] {audio.parent.name}", flush=True)
        t0 = time.time()
        try:
            md, duracao = transcrever(modelo, audio, args.modelo, args.lote)
        except Exception as e:
            print(f"    ERRO: {e}")
            continue
        destino = audio.parent / "transcricao.md"
        tmp = destino.with_suffix(".md.parcial")
        tmp.write_text(md, encoding="utf-8")
        tmp.replace(destino)
        nome_final = audio.parent.name[len(PREFIXO_T):]
        if saida:
            (saida / f"{nome_seguro(nome_final)}.md").write_text(md, encoding="utf-8")
        gasto = time.time() - t0
        print(f"    OK em {hms(gasto)} ({duracao / gasto:.1f}x tempo real)", flush=True)
        # transcrita: tira o "T - " (se a pasta estiver aberta no Explorer, pode falhar; fica marcada)
        try:
            audio.parent.rename(audio.parent.with_name(nome_final))
        except OSError as e:
            print(f"    (não consegui tirar o \"{PREFIXO_T}\" da pasta: {e})")


if __name__ == "__main__":
    main()
