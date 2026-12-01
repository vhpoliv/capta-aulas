// Driver do Capta pelo Claude in Chrome: roda DENTRO da pagina /replays do Subido PRO.
// Le os cards (grupo + link), abre cada aula num iframe da mesma origem, usa os adaptadores da extensao e manda pro servidor.
(() => {
  const SRV = 'http://localhost:8765';
  const esp = (ms) => new Promise((r) => setTimeout(r, ms));
  const E = (window.__cap = window.__cap || {});
  Object.assign(E, { outros: (()=>{try{return JSON.parse(localStorage.getItem('__capOutros')||'[]')}catch(e){return []}})(), ativo: false, total: 0, feitas: 0, puladas: 0, erros: [], atual: '', parar: false });
  let SRC = null;
  const limite = (p, ms, msg) => Promise.race([p, new Promise((_, ko) => setTimeout(() => ko(new Error(msg || 'tempo esgotado')), ms))]);
  const fetchT = (url, opts, ms) => { const c = new AbortController(); const t = setTimeout(() => c.abort(), ms || 20000); return fetch(url, { ...(opts || {}), signal: c.signal }).finally(() => clearTimeout(t)); };

  async function fontes() {
    if (!SRC) SRC = { base: await (await fetch(SRV + '/web/base.js')).text(), subido: await (await fetch(SRV + '/web/subido.js')).text() };
    return SRC;
  }

  function exportavel(url) {
    let m;
    if ((m = url.match(/docs\.google\.com\/document\/d\/([\w-]+)/))) return { url: 'https://docs.google.com/document/d/' + m[1] + '/export?format=pdf', ext: '.pdf' };
    if ((m = url.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/))) return { url: 'https://docs.google.com/spreadsheets/d/' + m[1] + '/export?format=xlsx', ext: '.xlsx' };
    if ((m = url.match(/docs\.google\.com\/presentation\/d\/([\w-]+)/))) return { url: 'https://docs.google.com/presentation/d/' + m[1] + '/export/pdf', ext: '.pdf' };
    if (/\.pdf($|[?#])/i.test(url)) return { url, ext: '.pdf' };
    return null;
  }
  const b64 = (buf) => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
  async function materiais(lista) {
    const out = [];
    for (const m of lista) {
      const exp = exportavel(m.url);
      if (!exp) { out.push(m); continue; }
      try {
        const r = await fetchT(exp.url, { credentials: 'include' }, 15000);
        if (!r.ok || (r.headers.get('content-type') || '').includes('text/html')) throw 0;
        const buf = await r.arrayBuffer();
        out.push(buf.byteLength < 40e6 ? { ...m, arquivo: m.nome + exp.ext, base64: b64(buf) } : m);
      } catch (e) { out.push(m); } // CORS do Google ou sem acesso: fica so o link
    }
    return out;
  }

  async function listarCards() {
    let ultimo = -1;
    for (let i = 0; i < 15; i++) {
      window.scrollTo(0, document.body.scrollHeight);
      document.querySelectorAll('*').forEach((e) => { if (e.scrollHeight > e.clientHeight + 50 && getComputedStyle(e).overflowY !== 'visible') e.scrollTop = e.scrollHeight; });
      await esp(900);
      const n = document.querySelectorAll('a[href*="/player/"]').length;
      if (n > 0 && n === ultimo) break;
      ultimo = n;
    }
    window.scrollTo(0, 0);
    const marcas = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && /^\d+ conte[úu]dos?$/.test((e.innerText || '').trim()));
    const aulas = [];
    for (const m of marcas) {
      let sec = m;
      for (let i = 0; i < 8 && sec.parentElement; i++) { sec = sec.parentElement; if (sec.querySelector('a[href*="/player/"]')) break; }
      const grupo = (sec.innerText.split(String.fromCharCode(10))[0] || '').trim();
      for (const a of sec.querySelectorAll('a[href*="/player/"]')) aulas.push({ url: a.href, grupo });
    }
    if (!aulas.length) for (const a of document.querySelectorAll('a[href*="/player/"]')) aulas.push({ url: a.href, grupo: 'Geral' });
    const vistos = new Set();
    return aulas.filter((a) => { const k = a.url.split('?')[0]; if (vistos.has(k)) return false; vistos.add(k); return true; });
  }

  async function coletar(url) {
    const src = await fontes();
    const f = document.createElement('iframe');
    f.style.cssText = 'position:fixed;left:-9999px;top:0;width:1280px;height:900px;border:0';
    f.src = url;
    document.body.appendChild(f);
    try {
      await new Promise((r) => { f.onload = r; setTimeout(r, 20000); });
      const w = f.contentWindow;
      w.eval(src.base); w.eval(src.subido);
      for (let t = 0; t < 30; t++) {
        await esp(800);
        const fora = [...w.document.querySelectorAll('iframe')].map((i) => i.src).find((x) => /hotmart|youtube|youtu\.be|vimeo|wistia|loom/i.test(x));
        if (!w.__transcritor.panda() && fora && w.document.querySelector('main h2.text-2xl')) {
          const h = new URL(fora).hostname;
          return { outro: { tipo: /hotmart/.test(h) ? 'hotmart' : /vimeo/.test(h) ? 'vimeo' : /you/.test(h) ? 'youtube' : h, src: fora }, titulo: w.document.querySelector('main h2.text-2xl').innerText.trim(), url };
        }
        if (w.__transcritor.panda() && w.document.querySelector('main h2.text-2xl, main h1')) {
          const info = await w.__transcritor.coletar({ materiais: true });
          info.url = url;
          return info;
        }
      }
      throw new Error('player nao carregou (panda=' + !!w.__transcritor.panda() + ', titulo=' + !!w.document.querySelector('main h2.text-2xl, main h1') + ', iframes=' + w.document.querySelectorAll('iframe').length + ', url=' + w.location.pathname.split('/').length + ')');
    } finally { f.remove(); }
  }

  async function enviar(info, trilha) {
    const aula = {
      meta: { plataforma: 'subido', secao: 'Replays', trilha, titulo: info.titulo, data: info.data, url: info.url, video_id: info.panda ? info.panda.video_id : null,
        panda: info.panda ? { biblioteca: info.panda.biblioteca, video_id: info.panda.video_id } : null },
      stream: info.panda ? { url: info.panda.url, headers: info.panda.headers } : null,
      legenda: info.legenda || null,
      materiais: await materiais(info.materiais || []),
    };
    const r = await fetch(SRV + '/aulas', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aulas: [aula] }) });
    if (!r.ok) throw new Error('servidor ' + r.status);
    return r.json();
  }

  E.run = async (opc) => {
    const { sufixo = '', limite: maxAulas = 0 } = opc || {};
    const meu = (E.id = (E.id || 0) + 1);   // uma execução por vez: a anterior para ao ver o id mudar
    E.ativo = true; E.parar = false; E.fim = null;
    try {
      const cards = await listarCards();
      const st = await (await fetch(SRV + '/status')).json();
      const ja = new Set(st.aulas.filter((x) => x.status !== 'erro' && x.url).map((x) => x.url.split('?')[0]));
      E.outros.forEach((o) => ja.add(o.url.split('?')[0]));
      let fila = cards.filter((c) => !ja.has(c.url.split('?')[0]));
      E.puladas = cards.length - fila.length;
      if (maxAulas) fila = fila.slice(0, maxAulas);
      E.total = fila.length; E.feitas = 0;
      for (const c of fila) {
        if (E.parar || E.id !== meu) break;
        E.ultimo = Date.now();
        E.atual = c.grupo;
        try {
          const info = await limite(coletar(c.url), 90000, 'coleta passou de 90 s');
          if (info.outro) { E.outros.push({ grupo: c.grupo + sufixo, titulo: info.titulo, url: info.url, tipo: info.outro.tipo, embed: info.outro.src }); try { localStorage.setItem('__capOutros', JSON.stringify(E.outros)); } catch (e) { /* segue */ } }
          else await limite(enviar(info, c.grupo + sufixo), 120000, 'envio passou de 120 s');
        }
        catch (e) { E.erros.push(c.grupo + ' [' + c.url.split('?')[0].slice(-12) + ']: ' + (e.message || e)); }
        E.feitas++;
      }
    } catch (e) { E.erros.push('FALHA GERAL: ' + (e.message || e)); }
    if (E.outros.length) { try { await fetch(SRV + '/coleta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: 'subido_fora_do_panda', dados: E.outros }) }); } catch (e) { /* segue */ } }
    if (E.id === meu) { E.ativo = false; E.atual = ''; E.fim = new Date().toISOString(); }
  };
})();
