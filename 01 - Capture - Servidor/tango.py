"""Guias do Tango (app.tango.us/app/embed/<id>) -> passo a passo em Markdown com as imagens.

Algumas aulas ABC do Universo Subido não têm vídeo: são guias do Tango (print de cada passo com o clique
destacado). A página do embed é pública e traz o guia inteiro em HTML (<article data-testid="workflow-procedure">).

Uso: .venv\\Scripts\\python.exe tango.py "<pasta da aula>" <url_do_tango> [<url> ...]
     -> <pasta>/passo-a-passo.md + <pasta>/telas/P1-01.png …  (P = parte, quando a aula tem várias)
"""
import html
import re
import sys
import urllib.request
from html.parser import HTMLParser
from pathlib import Path

UA = {"User-Agent": "Mozilla/5.0"}


def baixar(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
        return r.read()


class Guia(HTMLParser):
    """Lê o <article> do Tango: h1 = título, h2 = seção, li/h3 = passo, p = observação, img = print."""

    def __init__(self):
        super().__init__()
        self.dentro = 0
        self.itens = []  # (tipo, texto ou url)
        self.tag = None
        self.buf = []
        self.link = None

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "article" and a.get("data-testid") == "workflow-procedure":
            self.dentro = 1
            return
        if not self.dentro:
            return
        if tag == "article":
            self.dentro += 1
        if tag in ("h1", "h2", "h3", "p"):
            self.tag, self.buf, self.link = tag, [], None
        elif tag == "a" and self.tag:
            self.link = a.get("href")
        elif tag == "img" and a.get("src"):
            self.itens.append(("img", html.unescape(a["src"])))

    def handle_endtag(self, tag):
        if not self.dentro:
            return
        if tag == "article":
            self.dentro -= 1
        if tag == self.tag:
            texto = re.sub(r"\s+", " ", "".join(self.buf)).strip()
            if texto:
                if self.link and self.link not in texto:
                    texto += f" ({self.link})"
                self.itens.append((tag, texto))
            self.tag = None

    def handle_data(self, data):
        if self.dentro and self.tag:
            self.buf.append(data)


def guia(url):
    p = Guia()
    p.feed(baixar(url).decode("utf-8", "replace"))
    return p.itens


def montar(pasta, urls, titulo=None):
    pasta = Path(pasta)
    telas = pasta / "telas"
    telas.mkdir(parents=True, exist_ok=True)
    L = [f"# Passo a passo — {titulo or pasta.name}", "",
         "> Guia do Tango (prints de cada passo, com o clique destacado) que a aula mostra no lugar do vídeo.", ""]
    total = 0
    for k, url in enumerate(urls, 1):
        prefixo = f"P{k}-" if len(urls) > 1 else ""
        n = 0
        for tipo, valor in guia(url):
            if tipo == "h1":
                L += [f"## {valor}" if len(urls) > 1 else f"**{valor}**", "", f"Fonte: {url}", ""]
            elif tipo == "h2":
                L += [f"### {valor}", ""]
            elif tipo == "h3":
                L += [f"**{valor}**", ""]
            elif tipo == "p":
                L += [valor, ""]
            elif tipo == "img" and "images.tango.us" in valor:
                n += 1
                nome = f"{prefixo}{n:02d}.png"
                try:
                    (telas / nome).write_bytes(baixar(valor))
                    L += [f"![passo {n}](telas/{nome})", ""]
                except Exception as e:
                    L += [f"_(imagem não baixou: {e})_ {valor}", ""]
        total += n
    (pasta / "passo-a-passo.md").write_text("\n".join(L), encoding="utf-8")
    return total


if __name__ == "__main__":
    print(f"✔ {montar(sys.argv[1], sys.argv[2:])} imagens", flush=True)
