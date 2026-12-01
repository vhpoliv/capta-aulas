// Coleta de um professor (curso) de A Década Milionária feita pelo Claude Code no Chrome logado (sem a extensão).
// Mesmo esquema do coleta_universo.js: o Claude cola este arquivo na aba do curso
// (https://adecadamilionaria.com.br/curso/<id>/conteudos) e depois:
//   1. clica no botão verde "Capta: abrir ponte" (window.open precisa de clique de verdade)
//   2. roda  __captaDecada({ professor: 'Rafael Kiso' })
//   3. acompanha com  __capta.situacao();  no fim a ponte grava coletas/decada_<8 do id>.json e, no terminal:
//      enviar_decada.py coletas\decada_<8>.json [--so-novas]
//
// O site (Next.js) não tem link nas aulas, mas os dados estão nas props do React:
//   - página do curso: prop `themes` = trilhas -> módulos -> aulas (id, título, ordem)
//   - página da aula (/curso/<id>/conteudos/aula/<id>): prop `classroom` = aulas do módulo com
//     panda_video_code, description, subClasses; `classMaterials` = materiais da aula atual (PDFs no S3)
// Cada aula abre num iframe escondido (sandbox, esperas por Web Worker), como no Universo.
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
  const novoFrame = () => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
    f.style.cssText = 'width:1280px;height:900px;position:fixed;left:-6000px;top:0';
    document.body.appendChild(f);
    return f;
  };

  // sobe a árvore do React a partir dos elementos de texto até achar as props que têm `chave`
  const props = (d, chave, sel = 'h1,h2,h3,h4,p') => {
    for (const el of d.querySelectorAll(sel)) {
      const k = Object.keys(el).find((x) => x.startsWith('__reactFiber'));
      let f = k && el[k];
      for (let i = 0; i < 25 && f; i++, f = f.return) {
        const p = f.memoizedProps;
        // `themes` também existe no provedor de tema claro/escuro (['light','dark']): esse não serve
        if (p && typeof p === 'object' && chave in p && !(Array.isArray(p[chave]) && typeof p[chave][0] === 'string')) return p;
      }
    }
    return null;
  };

  async function aula(f, cid, id) {
    const caminho = `/curso/${cid}/conteudos/aula/${id}`;
    f.src = caminho; await w(1500);
    let p = null;
    // a aula pode levar mais de 20 s pra montar; alguns cursos não têm `currentClassId` nas props
    const pronta = (p) => p && p.classroom && p.classroom.some((c) => c.id === id) &&
      (p.currentClassId === undefined || p.currentClassId === id);
    for (let t = 0; t < 240; t++) {
      const d = f.contentDocument;
      p = d && d.location.pathname === caminho ? props(d, 'classMaterials') : null;
      if (pronta(p)) break;
      await w(250);
    }
    if (!pronta(p)) return { erro: 'sem dados da aula' };
    const it = p.classroom.find((c) => c.id === id) || {};
    const ifr = [...f.contentDocument.querySelectorAll('iframe')].map((x) => x.src);
    const panda = ifr.find((s) => /pandavideo/.test(s));
    return {
      titulo: it.title, ordem: it.order, player: it.player, v: it.panda_video_code || null,
      lib: panda ? (new URL(panda).hostname.match(/^player-(vz-[\w-]+)\./) || [])[1] : null,
      descricao: it.description || '', abc: !!it.is_abc,
      partes: (it.subClasses || []).map((s) => ({ titulo: s.title, v: s.panda_video_code || null, player: s.player, descricao: s.description || '' })),
      materiais: (p.classMaterials || []).map((m) => ({ nome: m.title, url: m.url })),
      iframes: ifr.filter((s) => !/pandavideo/.test(s)),
    };
  }

  C.situacao = () => JSON.stringify({ fase: C.fase, erro: C.erro, fila: (C.fila || []).length,
    feitas: Object.keys(C.res).length, comErro: Object.values(C.res).filter((r) => r.erro).length, oks: C.oks.length, erros: C.erros.length, ponte: !!C.win && !C.win.closed });

  // Professor grande (Samer Agi: 802 aulas) em lotes: de/ate = posição na fila (a aba congela com muitas aulas);
  // cada lote vira coletas/decada_<8>_<de>.json. Entre um lote e outro, recarregar a página e colar de novo.
  window.__captaDecada = async ({ professor, trabalhadores = 3, de = 0, ate = Infinity } = {}) => {
    C.fase = 'levantamento';
    try {
      const cid = location.pathname.split('/')[2];
      const pt = props(document, 'themes', 'h1,h2,h3,h4,p,img');
      if (!pt) throw new Error('sem a lista de módulos: abrir a página do curso (…/conteudos)');
      const temas = [...pt.themes].sort((a, b) => a.order - b.order);
      const fila = [];
      for (const [ti, t] of temas.entries()) {
        for (const [mi, m] of [...t.modules].sort((a, b) => a.order - b.order).entries()) {
          for (const [ai, a] of [...m.classes].sort((a, b) => a.order - b.order).entries()) {
            fila.push({ cid, professor, tema: t.title, temaN: ti + 1, nTemas: temas.length, bonus: !!t.is_bonus,
              modN: mi + 1, mod: m.title, modId: m.id, pos: ai + 1, nAulas: m.classes.length, id: a.id, rotulo: a.title });
          }
        }
      }
      const lote = de > 0 || ate < fila.length;
      fila.splice(0, fila.length, ...fila.slice(de, ate));
      C.fila = fila;
      C.parar = false;
      // um curso por vez: vários ao mesmo tempo deixam o site lento e as aulas estouram o tempo
      for (const passada of [1, 2]) {  // a 2ª passada refaz as que deram erro
        C.fase = 'aulas ' + passada;
        const pendentes = fila.filter((q) => !C.res[q.id] || C.res[q.id].erro);
        let k = 0;
        const trabalhador = async () => {
          const f = novoFrame();
          while (k < pendentes.length && !C.parar) {
            const q = pendentes[k++];
            try { C.res[q.id] = await aula(f, cid, q.id); } catch (e) { C.res[q.id] = { erro: String(e) }; }
          }
          f.remove();
        };
        await Promise.all(Array.from({ length: trabalhadores }, trabalhador));
      }
      enviar('decada_' + cid.slice(0, 8) + (lote ? '_' + String(de).padStart(3, '0') : ''), fila.map((q) => ({ ...q, ...C.res[q.id] })));
      C.fase = 'fim';
    } catch (e) { C.fase = 'erro'; C.erro = String(e); }
  };
})();
