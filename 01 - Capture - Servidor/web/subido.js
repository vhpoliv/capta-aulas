// Adaptador da área de membros do Subido (pro-v5.subido.com.br). Mapeado em 2026-10-01.
// Página da aula: /replays/<id>/player/<id>/<id>
//   - título:  main h2.text-2xl            ("Máquina de Clientes – 27/08/2026")
//              ATENÇÃO: o primeiro <h1> é o menu ("Conteúdo | Replays"), nunca é o título.
//              Sem o h2, usa o último <h1> que não seja o menu (ex.: "Palestra - Fernando Miranda").
//   - seção:   main h1                     ("Conteúdo | Replays" -> último trecho)
//   - abas (Radix): [role=tab][id$=-trigger-content] e [id$=-trigger-materials];
//     só o painel da aba ativa existe no HTML ([id$=-content-content] / [id$=-content-materials])
//   - trilha:  [id$=-content-content] h2   ("Consultorias")
//   - aulas:   [id$=-content-content] ul > li  (SEM href: troca de aula é pelo <button> do li;
//              aula atual tem span.text-links)
//   - materiais: [id$=-content-materials] ul > li > a[href]  (Google Docs/Sheets, Miro…)
(() => {
  const T = window.__transcritor;
  if (T.adaptadores.some((a) => a.nome === 'subido')) return;

  const painelConteudo = () => document.querySelector('[id$="-content-content"]');
  const painelMateriais = () => document.querySelector('[id$="-content-materials"]');

  // Radix seleciona a aba no mousedown (não no click), então dispara a sequência completa
  const clicarAba = (nome) => {
    const aba = document.querySelector(`[role="tab"][id$="-trigger-${nome}"]`);
    if (!aba || aba.getAttribute('aria-selected') === 'true') return;
    for (const tipo of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      aba.dispatchEvent(new MouseEvent(tipo, { bubbles: true, cancelable: true, button: 0 }));
    }
    aba.focus();
    aba.click();
  };

  const esperarEl = async (achar, ms = 3000) => {
    for (let t = 0; t < ms; t += 100) {
      const el = achar();
      if (el) return el;
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  };

  const lerTitulo = () => {
    const h2 = T.texto(document.querySelector('main h2.text-2xl'));
    if (h2) return h2;
    const h1s = [...document.querySelectorAll('main h1, h1')].map(T.texto).filter((t) => t && !t.includes('|'));
    return h1s[h1s.length - 1] || document.title.split('|')[0].trim();
  };

  const lerLista = (painel) =>
    [...painel.querySelectorAll('ul > li')].map((li, indice) => ({
      indice,
      titulo: T.texto(li.querySelector('span')),
      atual: !!li.querySelector('span.text-links'),
    }));

  T.adaptadores.push({
    nome: 'subido',
    combina: (loc) => /^pro[\w-]*\.subido\.com\.br$/.test(loc.hostname), // www.subido.com.br = universo.js

    async coletar({ materiais = true } = {}) {
      clicarAba('content');
      const conteudo = await esperarEl(painelConteudo);
      const partesH1 = T.texto(document.querySelector('main h1')).split('|');
      const titulo = lerTitulo();
      const info = {
        plataforma: 'subido',
        titulo,
        secao: partesH1[partesH1.length - 1].trim(),
        trilha: T.texto(conteudo?.querySelector('h2')),
        data: T.dataBR(titulo),
        aulas: conteudo ? lerLista(conteudo) : [],
      };

      if (materiais) {
        clicarAba('materials');
        const painel = await esperarEl(painelMateriais, 2500);
        info.materiais = painel
          ? [...painel.querySelectorAll('ul > li')]
              .map((li) => ({ nome: T.texto(li.querySelector('span')), url: li.querySelector('a[href]')?.href }))
              .filter((m) => m.url)
          : [];
        clicarAba('content'); // devolve a página como estava
        await esperarEl(painelConteudo, 1500);
      }
      return info;
    },

    // Troca de aula: clica no botão da aula N da lista (não há link)
    async abrirAula(item) {
      const indice = item?.indice ?? item;
      clicarAba('content');
      const painel = await esperarEl(painelConteudo);
      const botao = painel?.querySelectorAll('ul > li')[indice]?.querySelector('button');
      if (!botao) return false;
      botao.click();
      return true;
    },
  });
})();
