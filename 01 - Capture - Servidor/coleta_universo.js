// Coleta do Universo Subido feita pelo Claude Code no Chrome logado (sem a extensão).
// Não é carregado pela extensão: o Claude cola este arquivo inteiro na aba (javascript_tool) e depois:
//   1. clica no botão verde "Capta: abrir ponte" (computer left_click: window.open precisa de clique de verdade)
//      -> abre http://localhost:8765/ponte, que grava o que a aba manda em coletas/<nome>.json
//   2. roda  __captaColetar({ cursos: ['<id do curso>', ...] })  (ids no endereço do curso)
//      (a aba congela depois de ~250 aulas na mesma página: por isso lotes de `limite` aulas, padrão 150;
//       com fase 'lote', recarregar a aba, colar de novo, clicar na ponte e chamar de novo — ele retoma)
//      opções: retomar (padrão true: lê coletas/fila.json + progresso.json pela ponte e pula o que já foi),
//              filtro: (aula) => bool (ex.: só um módulo: (q) => q.modN === 3), trabalhadores (padrão 3)
//   3. acompanha com  __capta.situacao()  e, quando terminar cada curso, no terminal:
//      enviar_coleta.py coletas\coleta_<8 primeiros do id>.json [--so-novas]
//
// Como funciona: a aba NÃO navega; cada aula abre num iframe escondido (mesma origem, com sandbox pra
// alerta/"sair da página?" do site não travarem a aba). As esperas usam um Web Worker porque o Chrome
// quase para os setTimeout da aba quando ela fica escondida. Fetch da aba pro localhost é bloqueado pelo
// Chrome (acesso à rede local), por isso a ponte por postMessage.
(() => {
  const RAIZ = '/cst/a7f2ebbd-d42f-450c-a596-950ae9d4de4c/conteudos/';
  const PONTE = 'http://localhost:8765';
  const C = (window.__capta = window.__capta || { oks: [], erros: [], res: {} });
  if (!C.ouvindo) {
    C.ouvindo = true;
    C.esperando = {};
    addEventListener('message', (ev) => {
      if (ev.origin !== PONTE) return;
      const m = ev.data || {};
      if (m.tipo === 'capta-ponte-pronta') C.pronta = true;
      if (m.tipo === 'capta-ok') C.oks.push(m.nome);
      if (m.tipo === 'capta-erro') C.erros.push(m);
      if (m.tipo === 'capta-dados' && C.esperando[m.nome]) { C.esperando[m.nome](m.dados); delete C.esperando[m.nome]; }
    });
  }
  if (!C.win || C.win.closed) {
    const b = document.createElement('button');
    b.textContent = 'Capta: abrir ponte';
    b.style.cssText = 'position:fixed;left:0;top:0;width:300px;height:120px;z-index:2147483647;background:#0a7;color:#fff;font-size:20px';
    b.onclick = () => { C.win = window.open(PONTE + '/ponte', 'capta_ponte', 'width=500,height=300'); b.remove(); };
    document.body.appendChild(b);
  }

  // esperas que não são freadas com a aba escondida
  const wk = new Worker(URL.createObjectURL(new Blob(['onmessage=e=>setTimeout(()=>postMessage(e.data.id),e.data.ms)'], { type: 'text/javascript' })));
  const pend = {}; let seq = 0;
  wk.onmessage = (e) => { const r = pend[e.data]; delete pend[e.data]; r && r(); };
  const w = (ms) => new Promise((r) => { const id = ++seq; pend[id] = r; wk.postMessage({ id, ms }); });

  const tx = (e) => (e ? (e.innerText || e.textContent || '') : '').replace(/\s+/g, ' ').trim();
  const vis = (e) => !!(e && e.getClientRects().length && e.offsetParent !== null);
  const enviar = (nome, dados) => C.win.postMessage({ tipo: 'capta-coleta', nome, dados }, PONTE);
  const ler = (nome) => new Promise((r) => { C.esperando[nome] = r; C.win.postMessage({ tipo: 'capta-ler', nome }, PONTE); setTimeout(() => r(null), 20000); });
  const novoFrame = () => {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
    f.style.cssText = 'width:1280px;height:900px;position:fixed;left:-6000px;top:0';
    document.body.appendChild(f);
    return f;
  };
  const carregar = async (f, caminho, pronto, max = 80) => {
    f.src = caminho; await w(1200);
    for (let t = 0; t < max; t++) { const d = f.contentDocument; if (d && d.location.pathname === caminho && pronto(d)) return d; await w(250); }
    return f.contentDocument;
  };

  async function montarFila(cursos, f) {
    const fila = [];
    C.conf = [];
    for (const cid of cursos) {
      const d = await carregar(f, RAIZ + cid, (d) => d.querySelectorAll('a[href*="/modulo/"]').length > 0, 60);
      const nome = tx(d.querySelector('h1,h2,h3'));
      const mods = [...d.querySelectorAll('a[href]')].filter((a) => /\/modulo\//.test(a.pathname))
        .map((a) => ({ id: a.pathname.split('/').pop(), url: a.pathname, t: tx(a) }));
      for (const [k, m] of mods.entries()) {
        // texto do card: "N Nome do módulo QTD 40%"
        const pm = m.t.match(/^(\d+)\s+(.*?)\s+(\d+)(?:\s+\d+%)?$/) || [null, k + 1, m.t, '?'];
        f.src = m.url; await w(2000);
        let links = [], antes = -1;
        for (let t = 0; t < 40; t++) {  // espera a lista parar de crescer
          const dd = f.contentDocument;
          links = dd && dd.location.pathname.endsWith(m.id) ? [...dd.querySelectorAll('a[href]')].filter((a) => /\/aula\/[\w-]+$/.test(a.pathname)) : [];
          if (links.length && links.length === antes) break;
          antes = links.length; await w(500);
        }
        const vistos = new Set();
        for (const a of links) {
          const id = a.pathname.split('/').pop();
          if (vistos.has(id)) continue;
          vistos.add(id);
          fila.push({ cid, curso: nome, modN: +pm[1], mod: pm[2], pos: vistos.size, id, rotulo: tx(a).slice(0, 150) });
        }
        C.conf.push([nome.slice(0, 20), +pm[1], pm[3], vistos.size]);  // [curso, módulo, esperado, achado]
      }
    }
    return fila;
  }

  async function aula(f, id) {
    const d = await carregar(f, RAIZ + 'aula/' + id, (d) => d.querySelector('h2') && [...d.querySelectorAll('iframe')].some((x) => /pandavideo|tango/.test(x.src)));
    const p = [...d.querySelectorAll('iframe')].find((x) => /pandavideo/.test(x.src));
    const u = p ? new URL(p.src) : null;
    const info = { titulo: tx(d.querySelector('h2')), v: u && u.searchParams.get('v'), lib: u && (u.hostname.match(/^player-(vz-[\w-]+)\./) || [])[1] };
    // aula em partes (acordeão Radix, uma aberta por vez): abre cada uma e guarda vídeo/guia/texto
    const col = d.querySelector('h2') && d.querySelector('h2').closest('div.transition-all');
    const acc = col ? [...col.querySelectorAll('h3 > button[data-state]')].filter(vis) : [];
    if (acc.length) {
      info.partes = [];
      for (const b of acc) {
        if (b.getAttribute('data-state') === 'closed') b.click();
        let reg = null, fr = [];
        for (let t = 0; t < 12; t++) {
          await w(250);
          reg = d.getElementById(b.getAttribute('aria-controls')) || b.closest('h3').nextElementSibling;
          fr = reg ? [...reg.querySelectorAll('iframe,video')].map((x) => x.src).filter(Boolean) : [];
          if (fr.length) break;
        }
        info.partes.push({ t: tx(b), srcs: fr, links: reg ? [...reg.querySelectorAll('a[href]')].map((a) => ({ nome: tx(a), url: a.href })) : [], txt: reg ? tx(reg).slice(0, 3000) : '' });
      }
    }
    const aba = [...d.querySelectorAll('button')].find((b) => tx(b) === 'Downloads' && vis(b));
    if (aba) { aba.click(); await w(1200); }
    const chave = (a) => (a.href.match(/docs\.google\.com\/\w+\/d\/([\w-]+)/) || [])[1] || a.href;  // /copy e /edit = mesmo doc
    const vistos = new Set();
    info.materiais = [...d.querySelectorAll('a[href]')]
      .filter((a) => vis(a) && !a.closest('footer') && !/subido\.com\.br$/.test(a.hostname))
      .filter((a) => !vistos.has(chave(a)) && vistos.add(chave(a)))
      .map((a) => ({ nome: tx(a), url: a.href }));
    if (!p) info.semVideo = [...d.querySelectorAll('iframe,video')].map((x) => x.src).join(' ');
    return info;
  }

  C.situacao = () => JSON.stringify({ fase: C.fase, erro: C.erro, fila: (C.fila || []).length, feitas: Object.keys(C.res).length,
    faltam: (C.fila || []).filter((q) => !C.res[q.id]).length, oks: C.oks.length, erros: C.erros.length,
    ponte: !!C.win && !C.win.closed, difs: (C.conf || []).filter((c) => String(c[2]) !== String(c[3])) });

  window.__captaColetar = async ({ cursos, retomar = true, filtro = null, trabalhadores = 3, limite = 150 } = {}) => {
    C.fase = 'preparando';
    try {
      let fila = retomar ? await ler('fila') : null;
      if (fila && cursos && !cursos.every((c) => fila.some((q) => q.cid === c))) fila = null;
      if (!fila) {
        C.fase = 'levantamento';
        const f0 = novoFrame();
        fila = await montarFila(cursos, f0);
        f0.remove();
        enviar('fila', fila);
      }
      if (cursos) fila = fila.filter((q) => cursos.includes(q.cid));
      if (filtro) fila = fila.filter(filtro);
      C.fila = fila;
      if (retomar) {
        Object.assign(C.res, (await ler('progresso')) || {});
        try { Object.assign(C.res, JSON.parse(sessionStorage.getItem('capta_res') || '{}')); } catch (e) {}
      }
      const pendentes = fila.filter((q) => !C.res[q.id] || C.res[q.id].erro);
      C.fase = 'aulas';
      let k = 0, feitas = 0;
      const salvar = () => { enviar('progresso', C.res); try { sessionStorage.setItem('capta_res', JSON.stringify(C.res)); } catch (e) {} };
      const fechaCurso = (cid) => {
        if (!fila.some((q) => q.cid === cid && !C.res[q.id])) enviar('coleta_' + cid.slice(0, 8), fila.filter((q) => q.cid === cid).map((q) => ({ ...q, ...C.res[q.id] })));
      };
      [...new Set(fila.map((q) => q.cid))].forEach(fechaCurso);  // cursos que já estavam completos
      const trabalhador = async () => {
        const f = novoFrame();
        while (k < pendentes.length && !C.parar && k < limite) {
          const q = pendentes[k++];
          try { C.res[q.id] = await aula(f, q.id); } catch (e) { C.res[q.id] = { erro: String(e) }; }
          if (++feitas % 10 === 0) salvar();
          fechaCurso(q.cid);
        }
        f.remove();
      };
      await Promise.all(Array.from({ length: trabalhadores }, trabalhador));
      salvar();
      C.fase = k < pendentes.length ? 'lote' : 'fim';
    } catch (e) { C.fase = 'erro'; C.erro = String(e); }
  };
})();
