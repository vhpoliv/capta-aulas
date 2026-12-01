"""Ajudante de Native Messaging: o Chrome executa este script quando a extensão Capta pede pra ligar o servidor.

Protocolo do Chrome: mensagens JSON com 4 bytes de tamanho na frente, via stdin/stdout.
O servidor é iniciado desacoplado (sem janela e fora do "job" do Chrome), pra continuar
rodando mesmo depois que este ajudante termina.
"""
import json
import os
import socket
import struct
import subprocess
import sys
from pathlib import Path

BASE = Path(__file__).parent
PORTA = json.loads((BASE / "config.json").read_text(encoding="utf-8")).get("porta", 8765)


def ler():
    tamanho = sys.stdin.buffer.read(4)
    if len(tamanho) < 4:
        return {}
    return json.loads(sys.stdin.buffer.read(struct.unpack("<I", tamanho)[0]) or b"{}")


def responder(obj):
    dados = json.dumps(obj).encode("utf-8")
    sys.stdout.buffer.write(struct.pack("<I", len(dados)) + dados)
    sys.stdout.buffer.flush()


def ligado():
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", PORTA)) == 0


def ligar():
    if ligado():
        return {"ok": True, "ja_ligado": True}
    python = BASE / ".venv" / "Scripts" / "pythonw.exe"
    env = {**os.environ, "PYTHONUTF8": "1", "HF_HUB_DISABLE_SYMLINKS_WARNING": "1"}
    log = open(BASE / "servidor.log", "a", encoding="utf-8")
    base_flags = subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP | subprocess.CREATE_NO_WINDOW
    for flags in (base_flags | subprocess.CREATE_BREAKAWAY_FROM_JOB, base_flags):
        try:
            subprocess.Popen([str(python), "-u", str(BASE / "servidor.py")], cwd=BASE, env=env,
                             stdin=subprocess.DEVNULL, stdout=log, stderr=log, creationflags=flags)
            return {"ok": True}
        except OSError as e:
            erro = str(e)
    return {"ok": False, "erro": erro}


if __name__ == "__main__":
    msg = ler()
    try:
        responder(ligar() if msg.get("acao") == "ligar" else {"ok": False, "erro": "ação desconhecida"})
    except Exception as e:
        responder({"ok": False, "erro": str(e)})
