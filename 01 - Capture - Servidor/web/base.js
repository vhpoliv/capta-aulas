// Núcleo injetado na página: helpers, detecção do Panda Video (vídeo + legenda) e adaptador genérico.
// Cada site ganha um arquivo em adaptadores/ que registra seu adaptador em T.adaptadores.
(() => {
  const T = (window.__transcritor = window.__transcritor || { adaptadores: [] });

  T.texto = (el) => (el ? (el.innerText || el.textContent || '') : '').replace(/\s+/g, ' ').trim();

  // "Máquina de Clientes – 27/08/2026" -> "2026-08-27"
  T.dataBR = (s) => {
    const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/);
    return m ? `${m[3]}-${m[2]}-${m[1]}` : '';
  };

  // Panda Video: player-vz-XXX.../embed/?v=ID  ->  b-vz-XXX.../ID/playlist.m3u8 (não precisa dar play)
  // biblioteca = "vz-XXX" (usada também no endereço da legenda)
  T.panda = () => {
    for (const f of document.querySelectorAll('iframe[src*="pandavideo.com"]')) {
      try {
        const u = new URL(f.src);
        const id = u.searchParams.get('v');
        const host = u.hostname.match(/^player-(vz-[\w-]+)\.tv\.(pandavideo\.com(?:\.br)?)$/);
        if (id && host) {
          return {
            video_id: id,
            biblioteca: host[1],
            url: `https://b-${host[1]}.tv.${host[2]}/${id}/playlist.m3u8`,
            headers: { Referer: `${u.origin}/`, Origin: u.origin },
          };
        }
      } catch (e) { /* iframe com src estranho: ignora */ }
    }
    return null;
  };

  // Legenda do Panda: pública (CORS *), roda daqui de dentro da página do curso, sem Referer.
  // Tenta pt-BR, pt-br, pt. Devolve { idioma, url, vtt } ou null.
  T.legendaPanda = async (panda) => {
    if (!panda?.biblioteca) return null;
    for (const idioma of ['pt-BR', 'pt-br', 'pt']) {
      const url = `https://subtitles.tv.pandavideo.com.br/${panda.biblioteca}/${panda.video_id}/${idioma}.vtt`;
      try {
        const r = await fetch(url, { credentials: 'omit' });
        if (!r.ok) continue;
        const vtt = await r.text();
        if (vtt.replace(/^﻿/, '').startsWith('WEBVTT')) return { idioma, url, vtt };
      } catch (e) { /* rede: tenta o próximo idioma */ }
    }
    return null;
  };

  T.materiais = () => {
    const vistos = new Set();
    return [...document.querySelectorAll('a[href]')]
      .filter((a) => /\.pdf($|[?#])/i.test(a.href) || a.hasAttribute('download'))
      .filter((a) => !vistos.has(a.href) && vistos.add(a.href))
      .map((a) => ({
        nome: T.texto(a) || decodeURIComponent(a.href.split('?')[0].split('/').pop()),
        url: a.href,
      }));
  };

  T.generico = {
    nome: 'generico',
    combina: () => true,
    coletar: () => {
      const h1 = document.querySelector('h1');
      const titulo = T.texto(h1) || document.title;
      return {
        plataforma: location.hostname.replace(/^www\./, ''),
        titulo, secao: '', trilha: '', data: T.dataBR(titulo), aulas: [],
      };
    },
  };

  T.adaptador = () => T.adaptadores.find((a) => a.combina(location)) || T.generico;

  // opcoes.materiais = false: coleta rápida (usada enquanto espera a troca de aula); também pula a legenda
  T.coletar = async (opcoes = {}) => {
    const ad = T.adaptador();
    const info = await ad.coletar(opcoes);
    const panda = T.panda();
    const rapido = opcoes.materiais === false;
    return {
      adaptador: ad.nome, url: location.href, panda,
      ...info,
      materiais: info.materiais ?? (rapido ? [] : T.materiais()),
      legenda: rapido ? null : await T.legendaPanda(panda),
    };
  };

  T.abrirAula = async (item) => { // item = { indice, titulo, url? } da lista da trilha
    const ad = T.adaptador();
    return ad.abrirAula ? ad.abrirAula(item) : false;
  };
})();
