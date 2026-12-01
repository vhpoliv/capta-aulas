// Capta — service worker: detecta streams na rede, coleta dados da página (incl. legenda) e envia ao servidor local.
const SERVIDOR = 'http://localhost:8765';
const ADAPTADORES = ['adaptadores/base.js', 'adaptadores/subido.js', 'adaptadores/universo.js', 'adaptadores/decada.js',
  'adaptadores/curseduca.js'];

// ---------- 1. Detecção genérica: qualquer .m3u8 / .mp4 que o player pedir ----------
chrome.webRequest.onBeforeRequest.addListener(
  (d) => { if (d.tabId >= 0) chrome.storage.session.remove(`streams_${d.tabId}`); },
  { urls: ['<all_urls>'], types: ['main_frame'] }
);

chrome.webRequest.onBeforeSendHeaders.addListener(
  async (d) => {
    if (d.tabId < 0) return;
    const caminho = new URL(d.url).pathname;
    if (!/\.(m3u8|mp4)$/i.test(caminho)) return;
    const h = Object.fromEntries((d.requestHeaders || []).map((x) => [x.name.toLowerCase(), x.value]));
    const chave = `streams_${d.tabId}`;
    const lista = (await chrome.storage.session.get(chave))[chave] || [];
    if (lista.some((s) => s.url === d.url)) return;
    lista.push({ url: d.url, headers: { Referer: h.referer, Origin: h.origin }, quando: Date.now() });
    await chrome.storage.session.set({ [chave]: lista.slice(-15) });
  },
  { urls: ['<all_urls>'] },
  ['requestHeaders', 'extraHeaders']
);

async function streamDaRede(tabId) {
  const chave = `streams_${tabId}`;
  const lista = (await chrome.storage.session.get(chave))[chave] || [];
  const ultimo = (re) => [...lista].reverse().find((s) => re.test(new URL(s.url).pathname));
  // master playlist primeiro (tem todas as qualidades); depois qualquer m3u8; por fim mp4
  return ultimo(/(playlist|master|index)\.m3u8$/i) || ultimo(/\.m3u8$/i) || ultimo(/\.mp4$/i) || null;
}

// ---------- 2. Execução dos adaptadores na página ----------
const esperar = (ms) => new Promise((r) => setTimeout(r, ms));

// A Década Milionária (Next.js): os dados das aulas só existem nas props do React, que o mundo isolado
// da extensão não enxerga. Roda no mundo da página e deixa um JSON em <html data-capta-decada> pro
// adaptadores/decada.js. Nos outros sites volta na hora.
async function dadosDecada() {
  if (!/(^|\.)adecadamilionaria\.com\.br$/.test(location.hostname)) return;
  const m = location.pathname.match(/^\/curso\/([\w-]+)\/conteudos\/aula\/([\w-]+)/);
  if (!m) return;
  const [, cid, aid] = m;
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
  const props = (d, chave) => {
    for (const el of d.querySelectorAll('h1,h2,h3,h4,p,img')) {
      const k = Object.keys(el).find((x) => x.startsWith('__reactFiber'));
      let f = k && el[k];
      for (let i = 0; i < 25 && f; i++, f = f.return) {
        const p = f.memoizedProps;
        if (p && typeof p === 'object' && chave in p) return p;
      }
    }
    return null;
  };
  // alguns cursos não têm `currentClassId` nas props: vale a aula estar na lista do módulo
  const pronta = (p) => p && p.classroom && p.classroom.some((c) => c.id === aid) &&
    (p.currentClassId === undefined || p.currentClassId === aid);
  let p = null;
  for (let t = 0; t < 20; t++) {
    p = props(document, 'classMaterials');
    if (pronta(p)) break;
    await pausa(250);
  }
  if (!pronta(p)) return;
  const aula = p.classroom.find((c) => c.id === aid) || {};
  // ordem dos módulos: só na página do curso; abre num iframe escondido uma vez por curso e guarda
  const chave = `capta_decada2_${cid}`; // 2: mapa ganhou temaN
  let mapa = null;
  try { mapa = JSON.parse(localStorage.getItem(chave) || 'null'); } catch (e) {}
  if (!mapa || !mapa[aula.module_id]) {
    const f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
    f.style.cssText = 'width:1280px;height:900px;position:fixed;left:-6000px;top:0';
    f.src = `/curso/${cid}/conteudos`;
    document.body.appendChild(f);
    let pt = null;
    for (let t = 0; t < 120 && !pt; t++) {
      await pausa(250);
      try { pt = f.contentDocument && props(f.contentDocument, 'themes'); } catch (e) {}
    }
    f.remove();
    if (pt) {
      mapa = {};
      const temas = [...pt.themes].sort((a, b) => a.order - b.order);
      // número da trilha como no site; trilha sem ordem aparece no fim como "Conteúdo Extra"
      const comOrdem = temas.filter((t) => t.order != null);
      for (const t of temas) {
        const temaN = t.order == null ? 'Extra' : comOrdem.indexOf(t) + 1;
        [...t.modules].sort((a, b) => a.order - b.order).forEach((mod, i) => {
          mapa[mod.id] = { n: i + 1, titulo: mod.title, tema: t.title, temaN, nTemas: temas.length };
        });
      }
      try { localStorage.setItem(chave, JSON.stringify(mapa)); } catch (e) {}
    }
  }
  document.documentElement.dataset.captaDecada = JSON.stringify({
    cid, aid, moduleName: p.moduleName, modulo: mapa ? mapa[aula.module_id] || null : null,
    aulas: [...p.classroom].sort((a, b) => a.order - b.order).map((c) => ({ id: c.id, title: c.title })),
    aula: { title: aula.title, description: aula.description || '', panda_video_code: aula.panda_video_code, player: aula.player },
    materiais: (p.classMaterials || []).map((x) => ({ nome: x.title, url: x.url })),
  });
}

// Curseduca (<site>.curseduca.pro, Next.js): módulos e aulas do curso estão na prop `structure` do React.
// Roda no mundo da página e deixa um JSON em <html data-capta-curseduca> pro adaptadores/curseduca.js.
// Não lê o iframe do player (o endereço dele leva uma api_key).
async function dadosCurseduca() {
  if (!/\.curseduca\.pro$/.test(location.hostname) || !location.pathname.startsWith('/m/lessons/')) return;
  const pausa = (ms) => new Promise((r) => setTimeout(r, ms));
  const estrutura = () => {
    const el = document.querySelector('main') || document.body;
    const k = el && Object.keys(el).find((x) => x.startsWith('__reactFiber'));
    let f = k && el[k];
    if (!f) return null;
    while (f.return) f = f.return;
    const pilha = [f]; let melhor = null;
    while (pilha.length) {
      const x = pilha.pop(); const p = x.memoizedProps;
      if (p && Array.isArray(p.structure) && p.structure.length &&
          p.structure.every((e) => e && (e.type === 'MODULE' || e.type === 'LESSON') && e.data)) {
        if (!melhor || p.structure.length > melhor.length) melhor = p.structure;
      }
      if (x.child) pilha.push(x.child);
      if (x.sibling) pilha.push(x.sibling);
    }
    return melhor;
  };
  let s = null;
  for (let t = 0; t < 20 && !(s = estrutura()); t++) await pausa(250);
  if (!s) return;
  const aulas = [];
  let modN = 0, soltas = 0;
  for (const e of s) {
    if (e.type === 'MODULE') {
      modN++;
      let pos = 0;
      const dentro = (lista) => lista.forEach((x) => (x.type === 'MODULE' ? dentro(x.data.structure || [])
        : aulas.push({ ...x.data, modN, modulo: e.data.title, moduloId: e.data.id, pos: ++pos })));
      dentro(e.data.structure || []);
    } else {
      aulas.push({ ...e.data, modN: 0, modulo: '', moduloId: null, pos: ++soltas });
    }
  }
  const q = new URLSearchParams(location.search);
  const classe = Number(q.get('classId')), modulo = Number(q.get('moduleId'));
  // sem classId o site mostra a 1ª aula (do módulo, se tiver moduleId)
  const atual = (aulas.find((a) => a.id === classe) || aulas.find((a) => modulo && a.moduloId === modulo && a.videoId) ||
    aulas.find((a) => a.videoId) || {}).id || null;
  const curso = [...document.querySelectorAll('header h1, header h2, h1, h2')].map((x) => x.innerText.trim()).find((x) => x) || '';
  document.documentElement.dataset.captaCurseduca = JSON.stringify({
    slug: location.pathname.split('/')[3], curso, atual,
    aulas: aulas.map((a) => ({ id: a.id, titulo: a.title, videoId: a.videoId || null, descricao: a.description || '',
      modN: a.modN, modulo: a.modulo, pos: a.pos })),
  });
}

// Player em iframe que só pede o vídeo quando toca (Curseduca): dá play mudo em todos os <video> da aba,
// inclusive dentro dos iframes, pro detector de .m3u8 pegar o endereço.
async function tocarVideos(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId, allFrames: true },
    func: () => document.querySelectorAll('video').forEach((v) => { v.muted = true; v.play().catch(() => {}); }),
  }).catch(() => {});
}

async function naPagina(tabId, func, ...args) {
  await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: dadosDecada }).catch(() => {});
  await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', func: dadosCurseduca }).catch(() => {});
  await chrome.scripting.executeScript({ target: { tabId }, files: ADAPTADORES });
  const [r] = await chrome.scripting.executeScript({ target: { tabId }, func, args });
  return r?.result;
}

async function coletarUmaVez(tabId, opcoes) {
  const info = await naPagina(tabId, (o) => window.__transcritor.coletar(o), opcoes);
  if (!info) return null;
  const rede = await streamDaRede(tabId);
  info.stream = info.panda ? { url: info.panda.url, headers: info.panda.headers } : rede;
  info.video_id = info.panda?.video_id || info.video_id || null;
  return info;
}

// Tenta algumas vezes: SPAs demoram pra montar o player
async function coletarAba(tabId, { tentativas = 4, materiais = true } = {}) {
  let info = null;
  for (let i = 0; i < tentativas; i++) {
    try {
      info = (await coletarUmaVez(tabId, { materiais })) || info;
      if (info?.stream || info?.legenda) return info;
    } catch (e) {
      info = info || { erro: String(e.message || e) };
    }
    if (i === 1) await tocarVideos(tabId); // ainda sem vídeo: o player pode estar esperando o play
    await esperar(800);
  }
  return info;
}

function paraAula(info, sobrescrever = {}) {
  const valor = (k) => (sobrescrever[k] ? sobrescrever[k] : info[k]);
  return {
    meta: {
      plataforma: info.plataforma,
      secao: valor('secao'),
      trilha: valor('trilha'),
      titulo: valor('titulo'),
      data: valor('data'),
      url: info.url,
      video_id: info.video_id,
      descricao: info.descricao || undefined,
      // o servidor usa pra buscar a legenda de novo se a da extensão não chegar
      panda: info.panda ? { biblioteca: info.panda.biblioteca, video_id: info.panda.video_id } : null,
    },
    stream: info.stream,
    legenda: info.legenda || null,
    materiais: info.materiais || [],
  };
}

// ---------- 3. Materiais ----------
// Links do Google viram arquivos exportados (com o login do navegador); o resto fica só como link.
function exportavel(url) {
  let m;
  if ((m = url.match(/docs\.google\.com\/document\/d\/([\w-]+)/)))
    return { url: `https://docs.google.com/document/d/${m[1]}/export?format=pdf`, ext: '.pdf' };
  if ((m = url.match(/docs\.google\.com\/spreadsheets\/d\/([\w-]+)/)))
    return { url: `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=xlsx`, ext: '.xlsx' };
  if ((m = url.match(/docs\.google\.com\/presentation\/d\/([\w-]+)/)))
    return { url: `https://docs.google.com/presentation/d/${m[1]}/export/pdf`, ext: '.pdf' };
  if ((m = url.match(/drive\.google\.com\/file\/d\/([\w-]+)/)))
    return { url: `https://drive.google.com/uc?export=download&id=${m[1]}`, ext: '' };
  if (/\.pdf($|[?#])/i.test(url)) return { url, ext: '.pdf' };
  return null;
}

function b64(buffer) {
  const bytes = new Uint8Array(buffer);
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function baixarMateriais(lista) {
  const saida = [];
  for (const m of lista) {
    const exp = exportavel(m.url);
    if (!exp) { saida.push(m); continue; }
    try {
      const r = await fetch(exp.url, { credentials: 'include' });
      const tipo = r.headers.get('content-type') || '';
      if (!r.ok || tipo.includes('text/html')) throw new Error('sem acesso'); // caiu na tela de login
      const buf = await r.arrayBuffer();
      saida.push(buf.byteLength < 40e6 ? { ...m, arquivo: `${m.nome}${exp.ext}`, base64: b64(buf) } : m);
    } catch (e) {
      saida.push(m);
    }
  }
  return saida;
}

// ---------- 4. Envio ao servidor ----------
async function enviar(aulas) {
  for (const a of aulas) a.materiais = await baixarMateriais(a.materiais || []);
  const r = await fetch(`${SERVIDOR}/aulas`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ aulas }),
  });
  if (!r.ok) throw new Error(`servidor respondeu ${r.status}`);
  return r.json();
}

// ---------- 5. Trilha inteira ----------
// As aulas do Subido não têm link: abre a página numa aba muda em segundo plano
// e clica em cada aula da lista, esperando o vídeo trocar.
const normalizar = (s) => String(s || '').toLowerCase().replace(/[–—-]/g, '-').replace(/\s+/g, ' ').trim();

// Espera o servidor terminar a aula (legenda salva ou áudio baixado) antes de abrir a próxima:
// o endereço do vídeo pode expirar se ficar muito tempo na fila (Curseduca).
async function esperarServidor(id, limiteMin = 40) {
  const fim = Date.now() + limiteMin * 60000;
  while (Date.now() < fim) {
    await esperar(3000);
    try {
      const r = await fetch(`${SERVIDOR}/status`).then((x) => x.json());
      const a = r.aulas.find((x) => x.id === id);
      if (!a || ['concluido', 'baixado', 'legenda', 'erro'].includes(a.status)) return a;
    } catch (e) { /* servidor ocupado: tenta de novo */ }
  }
  return null;
}

// Vários cursos pedidos seguidos (Curseduca: "Capturar curso inteiro" em cada curso) entram numa fila
// e rodam um depois do outro.
let filaTrilhas = Promise.resolve();
let naFila = 0;
function enfileirarTrilha(msg) {
  naFila++;
  chrome.storage.session.set({ trilhasNaFila: naFila });
  filaTrilhas = filaTrilhas.then(() => capturarTrilha(msg)).catch(() => {}).finally(() => {
    naFila--;
    chrome.storage.session.set({ trilhasNaFila: naFila });
  });
}

async function capturarTrilha({ url, aulas, secao, trilha, cursoInteiro = false }) {
  const estado = { ativo: true, total: aulas.length, feitas: 0, atual: '', erros: [], nome: cursoInteiro ? secao : trilha };
  const salvar = () => chrome.storage.session.set({ trilha: estado });
  await salvar();
  const aba = await chrome.tabs.create({ url, active: false });
  await chrome.tabs.update(aba.id, { muted: true });
  try {
    await esperarCarregar(aba.id);
    let anterior = null;
    for (const item of aulas) {
      estado.atual = item.titulo;
      await salvar();
      try {
        // passa a aula inteira (índice + url); se a página recarregar no meio, o executeScript falha: tudo bem
        await naPagina(aba.id, (i) => window.__transcritor.abrirAula(i), item).catch(() => {});
        // espera a página mostrar a aula pedida com um vídeo novo
        let info = null;
        for (let t = 0; t < 25; t++) {
          await esperar(800);
          const rapido = await coletarUmaVez(aba.id, { materiais: false }).catch(() => null);
          // curso inteiro: cada aula abre recarregando a página, então o stream detectado é sempre o dela
          if (rapido?.stream && normalizar(rapido.titulo) === normalizar(item.titulo) &&
              (cursoInteiro || rapido.video_id !== anterior || !rapido.video_id)) {
            info = await coletarUmaVez(aba.id, { materiais: true });
            break;
          }
          if (t === 4 || t === 12) await tocarVideos(aba.id); // player que só pede o vídeo no play
        }
        if (!info?.stream) throw new Error('a aula não carregou o vídeo a tempo');
        anterior = info.video_id;
        // curso inteiro: seção/trilha vêm de cada aula (curso / módulo); senão, as do popup valem pra todas
        const r = await enviar([paraAula(info, cursoInteiro ? {} : { secao, trilha })]);
        const res = r?.resultado?.[0];
        if (cursoInteiro && res?.id && res.nova) {
          const fim = await esperarServidor(res.id);
          if (fim?.status === 'erro') estado.erros.push(`${item.titulo}: ${fim.erro || 'erro no servidor'}`);
        }
      } catch (e) {
        estado.erros.push(`${item.titulo}: ${e.message || e}`);
      }
      estado.feitas++;
      await salvar();
    }
  } finally {
    estado.ativo = false;
    estado.atual = '';
    await salvar();
    chrome.tabs.remove(aba.id).catch(() => {});
  }
}

function esperarCarregar(tabId) {
  return new Promise((resolve) => {
    const fim = setTimeout(pronto, 30000);
    function ouvinte(id, mud) { if (id === tabId && mud.status === 'complete') pronto(); }
    function pronto() {
      clearTimeout(fim);
      chrome.tabs.onUpdated.removeListener(ouvinte);
      setTimeout(resolve, 2000); // SPA: dá tempo do conteúdo renderizar
    }
    chrome.tabs.onUpdated.addListener(ouvinte);
  });
}

// ---------- Mensagens do popup ----------
// Recaptura aulas pelo link (as que deram erro): abre cada uma numa aba em segundo plano e envia de novo.
async function capturarPorLink(itens) {
  const estado = { ativo: true, total: itens.length, feitas: 0, atual: '', erros: [], nome: 'Recaptura por link' };
  const salvar = () => chrome.storage.session.set({ trilha: estado });
  await salvar();
  const aba = await chrome.tabs.create({ url: 'about:blank', active: false });
  await chrome.tabs.update(aba.id, { muted: true });
  try {
    for (const item of itens) {
      estado.atual = item.titulo;
      await salvar();
      try {
        await chrome.tabs.update(aba.id, { url: item.url });
        await esperarCarregar(aba.id);
        let info = null;
        for (let t = 0; t < 25; t++) {
          await esperar(800);
          const rapido = await coletarUmaVez(aba.id, { materiais: false }).catch(() => null);
          if (rapido?.stream) { info = await coletarUmaVez(aba.id, { materiais: true }); break; }
          if (t === 4 || t === 12) await tocarVideos(aba.id);
        }
        if (!info?.stream) throw new Error('a aula não carregou o vídeo a tempo');
        await enviar([paraAula(info, { secao: item.secao || info.secao, trilha: item.trilha || info.trilha })]);
      } catch (e) {
        estado.erros.push(`${item.titulo}: ${e.message || e}`);
      }
      estado.feitas++;
      await salvar();
    }
  } finally {
    estado.ativo = false;
    estado.atual = '';
    await salvar();
    chrome.tabs.remove(aba.id).catch(() => {});
  }
}

// ---------- Automação do Subido PRO (Replays) ----------
// Para cada Turma do filtro: aplica, lê todos os cards (grupo + link da aula) e captura os que ainda não vieram.
async function lerTurmaSubido(turma) {
  const esp = (ms) => new Promise((r) => setTimeout(r, ms));
  const clique = (el) => { for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) el.dispatchEvent(new MouseEvent(t, { bubbles: true, cancelable: true, button: 0 })); };
  const btn = (txt) => [...document.querySelectorAll('button')].find((b) => b.innerText.trim().startsWith(txt));
  const esc = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  if (turma === '__listar__') {
    clique(btn('Turma')); await esp(600);
    const nomes = [...document.querySelectorAll('[role=menuitem]')].map((x) => x.innerText.trim());
    esc(); return nomes;
  }
  esc(); await esp(300);
  clique(btn('Limpar tudo')); await esp(900);
  clique(btn('Turma')); await esp(600);
  const item = [...document.querySelectorAll('[role=menuitem]')].find((x) => x.innerText.trim() === turma);
  if (!item) return { erro: `turma "${turma}" não achada` };
  clique(item); await esp(400);
  esc(); await esp(300);
  clique(btn('Aplicar'));
  let ultimo = -1;
  for (let i = 0; i < 20; i++) {           // espera a lista parar de crescer
    await esp(1000);
    const n = document.querySelectorAll('a[href*="/player/"]').length;
    if (n > 0 && n === ultimo) break;
    ultimo = n;
  }
  const marcas = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && /^\d+ conte[úu]dos?$/.test(e.innerText?.trim() || ''));
  const aulas = [];
  for (const m of marcas) {
    let sec = m;
    for (let i = 0; i < 8 && sec.parentElement; i++) { sec = sec.parentElement; if (sec.querySelector('a[href*="/player/"]')) break; }
    const grupo = (sec.innerText.split('\n')[0] || '').trim();
    for (const a of sec.querySelectorAll('a[href*="/player/"]')) aulas.push({ url: a.href, grupo });
  }
  return { aulas };
}

async function lerCardsAtuais() {
  const esp = (ms) => new Promise((r) => setTimeout(r, ms));
  let ultimo = -1;
  for (let i = 0; i < 15; i++) {            // rola até o fim pra carregar tudo
    window.scrollTo(0, document.body.scrollHeight);
    document.querySelectorAll('*').forEach((e) => { if (e.scrollHeight > e.clientHeight + 50 && getComputedStyle(e).overflowY !== 'visible') e.scrollTop = e.scrollHeight; });
    await esp(900);
    const n = document.querySelectorAll('a[href*="/player/"]').length;
    if (n > 0 && n === ultimo) break;
    ultimo = n;
  }
  window.scrollTo(0, 0);
  const marcas = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && /^\d+ conte[úu]dos?$/.test(e.innerText?.trim() || ''));
  const aulas = [];
  for (const m of marcas) {
    let sec = m;
    for (let i = 0; i < 8 && sec.parentElement; i++) { sec = sec.parentElement; if (sec.querySelector('a[href*="/player/"]')) break; }
    const grupo = (sec.innerText.split(String.fromCharCode(10))[0] || '').trim();
    for (const a of sec.querySelectorAll('a[href*="/player/"]')) aulas.push({ url: a.href, grupo });
  }
  if (!aulas.length) {  // sem grupos: pega todo link de aula da página
    for (const a of document.querySelectorAll('a[href*="/player/"]')) aulas.push({ url: a.href, grupo: 'Geral' });
  }
  return { aulas, filtro: [...document.querySelectorAll('button')].map((x) => x.innerText.trim()).filter((t) => /^Turma|^Categoria/.test(t)).join(' ') };
}

async function automatizarSubido({ turmas, tabIdOrigem } = {}) {
  const estado = { ativo: true, total: 0, feitas: 0, atual: 'lendo as turmas…', erros: [], nome: 'Subido PRO automático' };
  const salvar = () => chrome.storage.session.set({ trilha: estado });
  await salvar();
  const aba = await chrome.tabs.create({ url: 'https://pro-v5.subido.com.br/replays', active: false });
  await chrome.tabs.update(aba.id, { muted: true });
  try {
    await esperarCarregar(aba.id);
    await esperar(2500);
    const exec = async (turma) => {
      await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ADAPTADORES }).catch(() => {});
      const [r] = await chrome.scripting.executeScript({ target: { tabId: aba.id }, func: lerTurmaSubido, args: [turma] });
      return r?.result;
    };
    const fila = new Map();
    if (tabIdOrigem) {
      estado.atual = 'lendo os cards da página aberta…'; await salvar();
      const [r0] = await chrome.scripting.executeScript({ target: { tabId: tabIdOrigem }, func: lerCardsAtuais });
      const lidos = r0?.result?.aulas || [];
      if (!lidos.length) throw new Error('não achei nenhum card de aula na página aberta (abra /replays e aplique o filtro)');
      for (const a of lidos) {
        const chave = a.url.split('?')[0];
        if (!fila.has(chave)) fila.set(chave, { url: a.url, secao: 'Replays', trilha: a.grupo });
      }
    }
    const lista = tabIdOrigem ? [] : (turmas?.length ? turmas : await exec('__listar__'));
    for (const turma of lista) {
      estado.atual = `lendo ${turma}…`; await salvar();
      const r = await exec(turma);
      if (r?.erro) { estado.erros.push(r.erro); continue; }
      for (const a of r?.aulas || []) {
        const chave = a.url.split('?')[0];
        if (!fila.has(chave)) fila.set(chave, { url: a.url, secao: 'Replays', trilha: `${a.grupo} - ${turma}` });
      }
    }
    // o que o servidor já tem
    let ja = new Set();
    try {
      const st = await fetch('http://localhost:8765/status').then((x) => x.json());
      ja = new Set(st.aulas.filter((x) => x.status !== 'erro' && x.url).map((x) => x.url.split('?')[0]));
    } catch { throw new Error('servidor desligado: ligue o servidor e tente de novo'); }
    const itens = [...fila.values()].filter((x) => !ja.has(x.url.split('?')[0]));
    estado.total = itens.length; estado.feitas = 0; await salvar();
    for (const item of itens) {
      estado.atual = `${item.trilha}`; await salvar();
      try {
        await chrome.tabs.update(aba.id, { url: item.url });
        await esperarCarregar(aba.id);
        let info = null;
        for (let t = 0; t < 25; t++) {
          await esperar(800);
          const rapido = await coletarUmaVez(aba.id, { materiais: false }).catch(() => null);
          if (rapido?.stream) { info = await coletarUmaVez(aba.id, { materiais: true }); break; }
          if (t === 4 || t === 12) await tocarVideos(aba.id);
        }
        if (!info?.stream) throw new Error('a aula não carregou o vídeo a tempo');
        info.url = item.url;
        await enviar([paraAula(info, { secao: item.secao, trilha: item.trilha })]);
      } catch (e) {
        estado.erros.push(`${item.trilha}: ${e.message || e}`);
      }
      estado.feitas++; await salvar();
    }
  } catch (e) {
    estado.erros.push(`FALHA GERAL: ${e.message || e}`);
  } finally {
    estado.ativo = false; estado.atual = ''; await salvar();
    chrome.tabs.remove(aba.id).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, _sender, responder) => {
  (async () => {
    try {
      if (msg.tipo === 'coletar') {
        const info = await coletarAba(msg.tabId);
        // o popup só precisa saber se tem legenda; o VTT inteiro fica pra hora de enviar
        if (info?.legenda) info.legenda = { idioma: info.legenda.idioma, tamanho: info.legenda.vtt.length };
        return responder(info);
      }
      if (msg.tipo === 'enviar') {
        const info = await coletarAba(msg.tabId, { tentativas: 2 });
        if (!info?.stream && !info?.legenda) throw new Error('nenhum vídeo detectado nesta página (dê play e tente de novo)');
        return responder(await enviar([paraAula(info, msg.campos)]));
      }
      if (msg.tipo === 'automatizarSubido') {
        filaTrilhas = filaTrilhas.then(() => automatizarSubido(msg)).catch(() => {});
        return responder({ ok: true });
      }
      if (msg.tipo === 'porLink') {
        filaTrilhas = filaTrilhas.then(() => capturarPorLink(msg.itens)).catch(() => {});
        return responder({ ok: true });
      }
      if (msg.tipo === 'trilha') {
        enfileirarTrilha(msg); // segue em segundo plano; o popup acompanha pelo storage
        return responder({ ok: true });
      }
      responder({ ok: false, erro: 'mensagem desconhecida' });
    } catch (e) {
      responder({ ok: false, erro: String(e.message || e) });
    }
  })();
  return true;
});
