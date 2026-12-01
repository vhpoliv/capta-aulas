// Adaptador do Universo Subido (www.subido.com.br). Mapeado em 2026-11-01.
// Página da aula: /cst/<id>/conteudos/aula/<id-da-aula>   (player Panda, mesma biblioteca do Subido PRO)
//   - título:  h2                          ("1 | Os 12 conceitos universais do tráfego pago" -> "01 - Os 12 ...")
//   - curso:   1º h3                       ("CURSO SUBIDO DE TRÁFEGO")            -> seção
//   - módulo:  p "Módulo 002 | O Método…"  (cabeçalho da lista de aulas)          -> trilha
//   - abas da lateral: <button>Vídeos</button> / <button>Downloads</button> (click comum funciona;
//     existem cópias escondidas pro celular, por isso só vale o botão visível)
//   - aulas:   na aba Vídeos, a[href*="/aula/<id>"] com query string, texto "1 Os 12 conceitos…"
//              (ao contrário do Subido PRO, cada aula TEM link)
//   - materiais: na aba Downloads, links pros PDFs (comunidade-subido.s3…); o <footer> tem PDFs de
//     termos/política que NÃO são material
(() => {
  const T = window.__transcritor;
  if (T.adaptadores.some((a) => a.nome === 'universo-subido')) return;

  const esperar = (ms) => new Promise((r) => setTimeout(r, ms));
  const visivel = (el) => !!(el && el.offsetParent !== null && el.getClientRects().length);
  const botao = (nome) => [...document.querySelectorAll('button')].find((b) => T.texto(b) === nome && visivel(b));

  const linksDeAula = () =>
    [...document.querySelectorAll('a[href]')].filter(
      (a) => /\/conteudos\/aula\/[\w-]+$/.test(a.pathname) && a.search && visivel(a));

  // "1 | Os 12 conceitos" ou "1 Os 12 conceitos" -> "01 - Os 12 conceitos" (ordena certo na pasta)
  const numerar = (texto) => {
    const m = String(texto || '').match(/^\s*(\d+)\s*\|?\s*(.+)$/s);
    return m ? `${m[1].padStart(2, '0')} - ${m[2].replace(/\s+/g, ' ').trim()}` : String(texto || '').trim();
  };

  // "CURSO SUBIDO DE TRÁFEGO" -> "Curso Subido de Tráfego"
  const capitalizar = (s) => {
    if (s !== s.toUpperCase()) return s;
    const pequenas = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'a', 'o', 'para', 'com', 'em']);
    return s.toLowerCase().split(' ').map((p, i) => (i && pequenas.has(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(' ');
  };

  const abrirAba = async (nome, pronto) => {
    if (pronto()) return true;
    botao(nome)?.click();
    for (let t = 0; t < 30; t++) {
      await esperar(100);
      if (pronto()) return true;
    }
    return false;
  };

  // url guardada: mais adiante no módulo a lateral só mostra 3-4 links, então a troca de aula usa o endereço
  const lerLista = () =>
    linksDeAula().map((a, indice) => ({
      indice,
      titulo: numerar(T.texto(a)),
      url: a.href,
      atual: a.pathname === location.pathname,
    }));

  // A descrição costuma ter o mesmo Google Doc duas vezes (/copy e /edit): conta pelo id do documento
  const chave = (a) => a.href.match(/docs\.google\.com\/\w+\/d\/([\w-]+)/)?.[1] || a.href;

  const lerMateriais = () => {
    const vistos = new Set();
    return [...document.querySelectorAll('a[href]')]
      .filter((a) => visivel(a) && !a.closest('footer') && !/subido\.com\.br$/.test(a.hostname))
      .filter((a) => !vistos.has(chave(a)) && vistos.add(chave(a)))
      .map((a) => ({ nome: T.texto(a) || decodeURIComponent(a.pathname.split('/').pop()), url: a.href }));
  };

  T.adaptadores.push({
    nome: 'universo-subido',
    combina: (loc) => /^(www\.)?subido\.com\.br$/.test(loc.hostname) && /\/conteudos\/aula\//.test(loc.pathname),

    async coletar({ materiais = true } = {}) {
      await abrirAba('Vídeos', () => linksDeAula().length > 0);
      const modulo = [...document.querySelectorAll('p')].map(T.texto).find((t) => /^Módulo \d+\s*\|/.test(t));
      const info = {
        plataforma: 'universo-subido',
        titulo: numerar(T.texto(document.querySelector('h2'))),
        secao: capitalizar(T.texto(document.querySelector('h3'))),
        trilha: modulo || T.texto([...document.querySelectorAll('h3')][1]),
        data: '',
        aulas: lerLista(),
      };

      if (materiais) {
        // a aba Downloads pode estar vazia: espera um pouco e segue sem material
        await abrirAba('Downloads', () => linksDeAula().length === 0);
        await esperar(600);
        info.materiais = lerMateriais();
        await abrirAba('Vídeos', () => linksDeAula().length > 0); // devolve a página como estava
      }
      return info;
    },

    // Troca de aula: clica no link da aula se ele estiver na lateral (sem recarregar);
    // senão abre o endereço dela (a lateral não mostra todas as aulas)
    async abrirAula(item) {
      await abrirAba('Vídeos', () => linksDeAula().length > 0);
      const alvo = item?.url ? new URL(item.url).pathname : null;
      const link = alvo ? linksDeAula().find((a) => a.pathname === alvo) : linksDeAula()[item?.indice ?? item];
      if (link) {
        link.click();
        return true;
      }
      if (!item?.url) return false;
      location.href = item.url;
      return true;
    },
  });
})();
