// Mapeamento de uma área de membros da Curseduca (ex.: Comunicadores Magnéticos, comunicadoresmagneticos.curseduca.pro)
// feito pelo Claude Code no Chrome logado (sem a extensão). Mesmo esquema do coleta_decada.js:
//   1. abrir a página inicial (/m/courses), colar este arquivo na aba
//   2. clicar no botão verde "Capta: abrir ponte" (window.open precisa de clique de verdade)
//   3. rodar  __captaCurseduca()   e acompanhar com  __capta.situacao()
//   4. a ponte grava coletas/curseduca_<subdomínio>.json
//
// O site (Next.js) monta a lista de aulas pelas props do React: na página de um curso (/m/lessons/<slug>)
// a prop `structure` = [{type:'MODULE', data:{id,title,structure:[{type:'LESSON', data:{...}}]}}, {type:'LESSON',...}].
// Aula: id, uuid, type (20 = vídeo, 1 = texto), videoId (player.curseduca.com/embed/<videoId>), title,
// description (HTML; os materiais de apoio são links do Notion aqui), filePath (arquivo anexo).
// O endereço do player leva uma api_key: o roteiro NÃO lê o iframe do player.
(() => {
  const PONTE = 'http://localhost:8765';
  const C = (window.__capta = window.__capta || { oks: [], erros: [], res: {} });
  if (!C.ouvindo) {
    C.ouvindo = true;
    addEventListener('message', (ev) => {
      if (ev.origin !== PONTE) return;
      const m = ev.data || {};
      if (m.tipo === 'capta-ponte-pronta') C.pronta = true;
      if (m.tipo === 'capta-ok') C.oks.push(m.nome);
      if (m.tipo === 'capta-erro') C.erros.push(m);
    });
  }
  if (!C.win || C.win.closed) {
    const b = document.createElement('button');
    b.textContent = 'Capta: abrir ponte';
    b.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:120px;z-index:2147483647;background:#0a7;color:#fff;font-size:20px';
    b.onclick = () => { C.win = window.open(PONTE + '/ponte', 'capta_ponte', 'width=500,height=300'); b.remove(); };
    document.body.appendChild(b);
  }

  const wk = new Worker(URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data.id),e.data.ms)'], { type: 'text/javascript' })));
  const pend = {}; let seq = 0;
  wk.onmessage = (e) => { const r = pend[e.data]; delete pend[e.data]; r && r(); };
  const w = (ms) => new Promise((r) => { const id = ++seq; pend[id] = r; wk.postMessage({ id, ms }); });
  const enviar = (nome, dados) => C.win.postMessage({ tipo: 'capta-coleta', nome, dados }, PONTE);

  const fibra = (el) => { const k = el && Object.keys(el).find((x) => x.startsWith('__reactFiber')); return k && el[k]; };
  // procura na árvore inteira do React a maior prop `structure` (lista de MODULE/LESSON)
  const estrutura = (d) => {
    let f = fibra(d.querySelector('main') || d.body);
    if (!f) return null;
    while (f.return) f = f.return;
    const pilha = [f]; let melhor = null;
    while (pilha.length) {
      const x = pilha.pop(); const p = x.memoizedProps;
      if (p && Array.isArray(p.structure) && p.structure.length && p.structure.every((e) => e && (e.type === 'MODULE' || e.type === 'LESSON') && e.data)) {
        const n = JSON.stringify(p.structure.map((e) => e.data.id)).length + p.structure.length;
        if (!melhor || n > melhor.n) melhor = { n, s: p.structure };
      }
      if (x.child) pilha.push(x.child);
      if (x.sibling) pilha.push(x.sibling);
    }
    return melhor && melhor.s;
  };
  const semQuery = (u) => (typeof u === 'string' && /^https?:/.test(u) ? u.split('?')[0] : u);
  const aula = (d) => ({
    id: d.id, uuid: d.uuid, tipo: d.type, videoId: d.videoId || null, titulo: d.title, descricao: d.description || '',
    arquivo: d.filePath || null, situacao: d.situation, status: d.status, disponivelEm: d.availableAt || null,
    imagem: semQuery(d.image),
  });
  const converter = (lista) => lista.map((e) => (e.type === 'MODULE'
    ? { modulo: e.data.id, titulo: e.data.title, descricao: e.data.description || '', imagem: semQuery(e.data.image), itens: converter(e.data.structure || []) }
    : aula(e.data)));

  // cartões da página inicial (/m/courses), na ordem, com a seção (título do carrossel)
  const cartoes = () => {
    const out = [];
    for (const a of document.querySelectorAll('a[href]')) {  // a página inicial não tem <main>
      const u = new URL(a.href);
      if (!u.pathname.startsWith('/m/lessons/') && !/notion\.site$/.test(u.host)) continue;
      if (a.closest('aside, nav')) continue;  // menu lateral
      let secao = '';
      for (let p = a.parentElement; p && p !== document.body; p = p.parentElement) {
        const h = [...p.querySelectorAll('h1,h2,h3,h4,p,span')].find((x) => x.childElementCount === 0 && !a.contains(x) && x.innerText.trim().length > 2);
        if (h && p.querySelectorAll('a[href]').length > 1) { secao = h.innerText.trim(); break; }
      }
      out.push({ secao, titulo: a.innerText.trim().replace(/\s+/g, ' ').replace(/ ?Ver conteúdo.*$/, ''),
        host: u.host, caminho: u.pathname, moduleId: u.searchParams.get('moduleId') });
    }
    return out;
  };

  C.situacao = () => JSON.stringify({ fase: C.fase, erro: C.erro, cursos: Object.keys(C.res).length,
    comErro: Object.values(C.res).filter((r) => r.erro).length, oks: C.oks.length, erros: C.erros.length, ponte: !!C.win && !C.win.closed });

  // Abre a busca (clicar em "Pesquisar..." antes) e roda vários termos; junta os caminhos dos resultados em C.busca.
  window.__captaBusca = async (termos) => {
    const inp = [...document.querySelectorAll('input')].find((i) => /Pesquise/.test(i.placeholder));
    if (!inp) throw new Error('abrir a busca (Pesquisar... / ⌘K) antes');
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    C.busca = C.busca || {};
    for (const t of termos) {
      set.call(inp, t); inp.dispatchEvent(new Event('input', { bubbles: true })); await w(2200);
      for (const a of (inp.closest('[role=dialog]') || document.body).querySelectorAll('a[href]')) C.busca[a.pathname] = (C.busca[a.pathname] || 0) + 1;
    }
    return Object.keys(C.busca).filter((p) => p.startsWith('/m/lessons/')).map((p) => p.split('/')[3]);
  };

  // A página inicial NÃO mostra todos os cursos: versões antigas, desafio, lives etc. só aparecem na busca (⌘K),
  // que devolve no máximo ~30 resultados por termo. `extras` = slugs achados na busca (ver __captaBusca).
  window.__captaCurseduca = async ({ extras = [] } = {}) => {
    C.fase = 'cartões';
    try {
      const cards = cartoes();
      const slugs = [...new Set(cards.filter((c) => c.host === location.host && c.caminho.startsWith('/m/lessons/')).map((c) => c.caminho.split('/')[3]).concat(extras))];
      const f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
      f.style.cssText = 'width:1280px;height:900px;position:fixed;left:-6000px;top:0';
      document.body.appendChild(f);
      for (const slug of slugs) {
        C.fase = 'curso ' + slug;
        const caminho = '/m/lessons/' + slug;
        f.src = caminho; await w(2000);
        let s = null;
        for (let t = 0; t < 160 && !s; t++) {
          const d = f.contentDocument;
          s = d && d.location.pathname === caminho ? estrutura(d) : null;
          if (!s) await w(250);
        }
        const d = f.contentDocument;
        const cab = d && [...d.querySelectorAll('header h1, header h2, h1, h2')].map((x) => x.innerText.trim()).find((x) => x);
        C.res[slug] = s ? { slug, curso: cab || '', estrutura: converter(s) } : { slug, erro: 'sem estrutura' };
      }
      f.remove();
      enviar('curseduca_' + location.host.split('.')[0] + (extras.length ? '_tudo' : ''), { site: location.origin, coletadoEm: new Date().toISOString(), cartoes: cards, cursos: slugs.map((s) => C.res[s]) });
      C.fase = 'fim';
    } catch (e) { C.fase = 'erro'; C.erro = String(e); }
  };
})();
