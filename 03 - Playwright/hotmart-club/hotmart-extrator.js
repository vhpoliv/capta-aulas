// Baixa a legenda pt-BR de várias aulas da Hotmart, dentro do navegador.
// Rodar numa aba que esteja em https://cf-embed.play.hotmart.com/embed/<qualquer-id>, aberta A PARTIR do Club
// (o player confere se você veio do Club; abrir direto dá 401). Passo a passo em LEIA.md.
//
// Antes: localStorage.setItem('__pares', 'cap-n:embedId,cap-n:embedId,...')  (sai do hotmart-listar-aulas.js)
//        localStorage.setItem('__banco', 'nome-do-curso')                    (vira o nome do banco no navegador)
// Rodar este arquivo inteiro. Guardar uma cópia em localStorage('__extrator') permite retomar depois de recarregar:
//   eval(localStorage.getItem('__extrator'))
// Progresso: window.__X  ·  No fim, exportar com o bloco EXPORTAR do LEIA.md.
(async () => {
  const BANCO = localStorage.getItem('__banco') || 'legendas';
  const db = () => new Promise((ok, ko) => { const q = indexedDB.open(BANCO, 1); q.onupgradeneeded = () => q.result.createObjectStore('aulas'); q.onsuccess = () => ok(q.result); q.onerror = ko; });
  const put = async (k, v) => { const d = await db(); await new Promise((ok, ko) => { const tx = d.transaction('aulas', 'readwrite'); tx.objectStore('aulas').put(v, k); tx.oncomplete = ok; tx.onerror = ko; }); };
  const chaves = async () => { const d = await db(); return new Promise(ok => { const r = d.transaction('aulas').objectStore('aulas').getAllKeys(); r.onsuccess = () => ok(r.result); }); };
  const wait = ms => new Promise(r => setTimeout(r, ms));
  document.querySelectorAll('video').forEach(v => v.pause());

  // junta os pedaços de 6 s em um VTT só, sem a frase repetida nas emendas
  const montar = out => { const cues = [], visto = new Set();
    for (const seg of out) for (const b of seg.split(/\n\n+/)) {
      const l = b.trim().split('\n'); const ti = l.findIndex(x => x.includes('-->')); if (ti < 0) continue;
      const time = l[ti].trim(), txt = l.slice(ti + 1).join(' ').trim(); if (!txt || visto.has(time + '|' + txt)) continue; visto.add(time + '|' + txt);
      const p = cues[cues.length - 1]; if (p && p.txt === txt) { p.time = p.time.split(' --> ')[0] + ' --> ' + time.split(' --> ')[1]; continue; }
      cues.push({ time, txt }); }
    return 'WEBVTT\n\n' + cues.map(c => c.time + '\n' + c.txt).join('\n\n') + '\n'; };

  const umaAula = async (chave, emb) => {
    // abre o player num quadro do mesmo domínio só para pegar o master.m3u8 assinado
    const fr = document.createElement('iframe'); fr.src = '/embed/' + emb + '?autoplay=false'; fr.style.cssText = 'width:320px;height:180px'; document.body.appendChild(fr);
    let master = null;
    for (let k = 0; k < 30 && !master; k++) { await wait(1000); try { fr.contentDocument.querySelectorAll('video').forEach(v => v.pause()); master = fr.contentWindow.performance.getEntriesByType('resource').map(e => e.name).find(n => /master.*\.m3u8/.test(n)); } catch (e) {} }
    fr.remove(); if (!master) { await put(chave, 'SEM_MASTER'); return; }
    // escolhe pt_br: em algumas aulas a trilha padrão é inglês (tradução automática)
    const trilhas = (await (await fetch(master)).text()).split('\n').filter(l => /TYPE=SUBTITLES/.test(l));
    const pt = trilhas.find(l => /LANGUAGE="pt_br"/i.test(l)) || trilhas.find(l => /LANGUAGE="pt/i.test(l));
    if (!pt) { await put(chave, 'SEM_LEGENDA'); return; }
    const uri = pt.match(/URI="([^"]+)"/)[1]; const plUrl = new URL(uri, master); if (!uri.includes('?')) plUrl.search = new URL(master).search;
    const segs = (await (await fetch(plUrl)).text()).split('\n').filter(l => l && !l.startsWith('#'));
    const out = new Array(segs.length); let i = 0;
    const w = async () => { while (i < segs.length) { const j = i++; const u = new URL(segs[j], plUrl); if (!segs[j].includes('?')) u.search = plUrl.search;
      let s = null; for (let a = 0; a < 3 && s === null; a++) { try { const r = await fetch(u); if (r.ok) s = await r.text(); } catch (e) {} } out[j] = s || ''; } };
    await Promise.all(Array.from({ length: 16 }, w));
    await put(chave, montar(out));
  };

  const pares = localStorage.getItem('__pares').split(',').map(p => p.split(':'));
  const feitas = new Set(await chaves()); const fila = pares.filter(([k]) => !feitas.has(k));
  window.__X = { feitos: pares.length - fila.length, total: pares.length, erros: [] };
  const trabalhador = async () => { while (fila.length) { const [k, e] = fila.shift(); try { await umaAula(k, e); } catch (err) { window.__X.erros.push(k + ':' + err.message); } window.__X.feitos++; } };
  await Promise.all([trabalhador(), trabalhador(), trabalhador()]);
  window.__X.fim = true;
})();
