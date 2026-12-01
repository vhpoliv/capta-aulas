// Driver da Biblioteca do Subido PRO: recebe a lista [{cat,titulo,id}] em localStorage.__bibLista e captura cada aula por iframe.
(() => {
  const SRV = 'http://localhost:8765';
  const esp = (ms) => new Promise((r) => setTimeout(r, ms));
  const E = (window.__capb = window.__capb || {});
  Object.assign(E, { ativo: false, total: 0, feitas: 0, puladas: 0, erros: [], outros: [], parar: false });
  let SRC = null;
  const lim = (p, ms, msg) => Promise.race([p, new Promise((_, ko) => setTimeout(() => ko(new Error(msg || 'tempo esgotado')), ms))]);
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
      } catch (e) { out.push(m); }
    }
    return out;
  }
  async function coletar(item) {
    const src = await fontes();
    const url = location.origin + (item.path || '/biblioteca/player/' + item.id);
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
        if (!w.__transcritor.panda() && fora) {
          const h = new URL(fora).hostname;
          return { outro: { tipo: /hotmart/.test(h) ? 'hotmart' : /vimeo/.test(h) ? 'vimeo' : /you/.test(h) ? 'youtube' : h, src: fora }, titulo: item.titulo, url };
        }
        if (w.__transcritor.panda() && w.document.querySelector('main h1, main h2')) {
          const info = await w.__transcritor.coletar({ materiais: true });
          info.url = url;
          if (!info.titulo || /^Conte[úu]do\s*\|/.test(info.titulo)) info.titulo = item.titulo;
          info.titulo = item.titulo || info.titulo;
          return info;
        }
      }
      throw new Error('player nao carregou');
    } finally { f.remove(); }
  }
  async function enviar(info, cat) {
    const aula = {
      meta: { plataforma: 'subido', secao: E.secao || 'Biblioteca', trilha: cat, titulo: info.titulo, data: info.data, url: info.url, video_id: info.panda ? info.panda.video_id : null,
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
    E.ativo = true; E.parar = false; E.fim = null;
    const { chave = '__bibLista', secao = 'Biblioteca' } = opc || {};
    E.secao = secao;
    try {
      const lista = JSON.parse(localStorage.getItem(chave) || '[]').filter((x) => x.id || x.path);
      const st = await (await fetch(SRV + '/status')).json();
      const ja = new Set(st.aulas.filter((x) => x.status !== 'erro' && x.url).map((x) => x.url.split('?')[0]));
      const fila = lista.filter((x) => !ja.has(location.origin + (x.path || '/biblioteca/player/' + x.id)));
      E.puladas = lista.length - fila.length; E.total = fila.length; E.feitas = 0;
      for (const item of fila) {
        if (E.parar) break;
        E.atual = item.cat + ' / ' + item.titulo;
        try {
          const info = await lim(coletar(item), 90000, 'coleta passou de 90 s');
          if (info.outro) E.outros.push({ grupo: item.cat, titulo: info.titulo, url: info.url, tipo: info.outro.tipo, embed: info.outro.src });
          else await lim(enviar(info, item.cat), 120000, 'envio passou de 120 s');
        } catch (e) { E.erros.push(item.titulo.slice(0, 40) + ': ' + (e.message || e)); }
        E.feitas++;
      }
    } catch (e) { E.erros.push('FALHA GERAL: ' + (e.message || e)); }
    if (E.outros.length) { try { await fetch(SRV + '/coleta', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nome: 'biblioteca_fora_do_panda', dados: E.outros }) }); } catch (e) { /* segue */ } }
    E.ativo = false; E.atual = ''; E.fim = new Date().toISOString();
  };
})();
