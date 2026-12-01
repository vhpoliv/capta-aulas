"""Transcrição fiel com faster-whisper: texto bruto, sem reescrita, com palavras duvidosas marcadas."""
import os
import subprocess
import sys
import types
from pathlib import Path

import numpy as np

import audio as audio_util

# Frase com hesitações: induz o Whisper a NÃO limpar a fala (modo literal).
PROMPT_LITERAL = "Então, é... tipo assim, né? Eh, a gente vai, vai falar sobre isso aqui, tá?"

_modelo = None


def _registrar_dlls_cuda():
    """No Windows, as DLLs do CUDA vêm dos pacotes pip nvidia-*; precisam estar no caminho de busca."""
    try:
        import nvidia
    except ImportError:
        return
    for raiz in nvidia.__path__:
        for pasta in Path(raiz).glob("*/bin"):
            os.add_dll_directory(str(pasta))
            os.environ["PATH"] = str(pasta) + os.pathsep + os.environ["PATH"]


def _contornar_pyav():
    """O Controle Inteligente de Aplicativos do Windows bloqueia a DLL do PyAV (não assinada).
    O faster-whisper só usa o PyAV pra decodificar arquivos; como entregamos o áudio já
    decodificado pelo ffmpeg (_carregar_audio), um módulo vazio no lugar basta."""
    try:
        import av  # noqa: F401
    except ImportError:
        sys.modules["av"] = types.ModuleType("av")


def _carregar_audio(caminho):
    """Decodifica com o ffmpeg para PCM 16 kHz mono float32 (o formato que o Whisper espera)."""
    ffmpeg = audio_util.achar_binario("ffmpeg")
    saida = subprocess.run(
        [ffmpeg, "-nostdin", "-loglevel", "error", "-i", str(caminho),
         "-f", "f32le", "-ac", "1", "-ar", "16000", "-"],
        capture_output=True, check=True, creationflags=audio_util.SEM_JANELA,
    ).stdout
    return np.frombuffer(saida, np.float32)


def carregar_modelo(nome, log=print):
    global _modelo
    if _modelo is not None:
        return _modelo
    _registrar_dlls_cuda()
    _contornar_pyav()
    from faster_whisper import WhisperModel
    try:
        _modelo = WhisperModel(nome, device="cuda", compute_type="int8_float16")
        log(f"modelo {nome} carregado na GPU")
    except Exception as e:
        log(f"GPU indisponível ({e}); usando CPU (bem mais lento)")
        _modelo = WhisperModel(nome, device="cpu", compute_type="int8")
    return _modelo


def transcrever(audio, config, progresso=lambda p: None, log=print):
    """Devolve (segmentos, duracao). Cada segmento: {inicio, fim, palavras: [{texto, inicio, fim, prob}]}."""
    modelo = carregar_modelo(config["modelo"], log)
    segmentos, info = modelo.transcribe(
        _carregar_audio(audio),
        language=config.get("idioma", "pt"),
        task="transcribe",
        beam_size=5,
        temperature=0.0,                    # sem "criatividade": modo mais conservador
        condition_on_previous_text=False,   # evita efeito bola de neve / loops
        vad_filter=True,                    # só manda trechos com voz (evita alucinação no silêncio)
        vad_parameters={"min_silence_duration_ms": 500, "speech_pad_ms": 400},
        word_timestamps=True,
        hallucination_silence_threshold=2.0,
        initial_prompt=PROMPT_LITERAL if config.get("modo") == "literal" else None,
        hotwords=", ".join(config.get("glossario", [])) or None,
    )
    resultado = []
    for seg in segmentos:
        resultado.append({
            "inicio": seg.start,
            "fim": seg.end,
            "palavras": [{"texto": w.word, "inicio": w.start, "fim": w.end, "prob": w.probability}
                         for w in (seg.words or [])],
        })
        if info.duration:
            progresso(min(seg.end / info.duration, 1.0))
    return resultado, info.duration


def _tempo(s):
    s = int(s)
    return f"{s // 3600:02d}:{s % 3600 // 60:02d}:{s % 60:02d}"


def montar_markdown(meta, segmentos, duracao, config):
    """Parágrafos com [hh:mm:ss]; palavras com confiança baixa viram [?palavra]; lista de dúvidas no fim."""
    limiar = config.get("limiar_confianca", 0.5)
    palavras = [p for s in segmentos for p in s["palavras"]]

    # quebra de parágrafo: pausa > 1,5 s, ou parágrafo > 45 s terminando em pontuação
    paragrafos, atual, fim_anterior = [], [], None
    for p in palavras:
        if atual and (p["inicio"] - fim_anterior > 1.5 or
                      (p["inicio"] - atual[0]["inicio"] > 45 and atual[-1]["texto"].rstrip()[-1:] in ".?!")):
            paragrafos.append(atual)
            atual = []
        atual.append(p)
        fim_anterior = p["fim"]
    if atual:
        paragrafos.append(atual)

    def render(p):
        t = p["texto"]
        if p["prob"] < limiar and t.strip():
            esp = t[: len(t) - len(t.lstrip())]
            return f"{esp}[?{t.strip()}]"
        return t

    corpo, duvidas = [], []
    for par in paragrafos:
        corpo.append(f"**[{_tempo(par[0]['inicio'])}]** " + "".join(render(p) for p in par).strip())
        for i, p in enumerate(par):
            if p["prob"] < limiar and p["texto"].strip():
                antes = "".join(x["texto"] for x in par[max(0, i - 5):i]).strip()
                depois = "".join(x["texto"] for x in par[i + 1:i + 6]).strip()
                duvidas.append(f"- **[{_tempo(p['inicio'])}]** …{antes} **[?{p['texto'].strip()}]** "
                               f"{depois}… _(confiança {round(p['prob'] * 100)}%)_")

    def campo(v):
        return str(v or "").replace('"', "'")

    from datetime import datetime
    linhas = [
        "---",
        f'titulo: "{campo(meta.get("titulo"))}"',
        f'plataforma: "{campo(meta.get("plataforma"))}"',
        f'secao: "{campo(meta.get("secao"))}"',
        f'trilha: "{campo(meta.get("trilha"))}"',
        f'data: "{campo(meta.get("data"))}"',
        f'url: "{campo(meta.get("url"))}"',
        f"duracao: {_tempo(duracao or 0)}",
        f'modelo: "faster-whisper {config["modelo"]} ({config.get("modo")})"',
        f"transcrito_em: {datetime.now():%Y-%m-%d %H:%M}",
        f"palavras_duvidosas: {len(duvidas)}",
        "---",
        "",
        f"# {meta.get('titulo') or 'Aula'}",
        "",
        "> Transcrição **bruta e literal**: não editar este arquivo. Lapidações e resumos vão em arquivos separados.",
        "> `[?palavra]` = o transcritor teve baixa confiança. Confira no `audio.m4a` pelo tempo do parágrafo.",
        "",
        "\n\n".join(corpo),
        "",
        "---",
        "",
        "## Trechos para conferir",
        "",
        "\n".join(duvidas) if duvidas else "_Nenhuma palavra abaixo do limiar de confiança._",
        "",
    ]
    return "\n".join(linhas)
