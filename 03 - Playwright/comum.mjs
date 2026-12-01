// O que os scripts de Playwright dividem: o navegador com o seu login e a conversa com o servidor do Capta.
// Eles leem a página com os MESMOS adaptadores da extensão e entregam ao MESMO servidor: tudo cai na #CURSOS
// com o mesmo identificador, então o que a extensão já pegou não duplica.
import { chromium } from 'playwright';
import { readFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const AQUI = dirname(fileURLToPath(import.meta.url));
const ADAPTADORES = join(AQUI, '..', '01 - Capture', 'adaptadores');
const CONFIG = JSON.parse(readFileSync(join(AQUI, '..', '01 - Capture - Servidor', 'config.json'), 'utf8'));
export const SERVIDOR = `http://localhost:${CONFIG.porta || 8765}`;
// O login fica nesta pasta do seu computador, fora do repositório.
export const PERFIL = process.env.CAPTA_PERFIL || join(homedir(), '.cache', 'perfil-capta');

export const opcao = (nome, padrao) => { const i = process.argv.indexOf(`--${nome}`); return i >= 0 ? process.argv[i + 1] : padrao; };
export const flag = (nome) => process.argv.includes(`--${nome}`);

export async function abrirNavegador({ visivel = flag('ver') } = {}) {
  mkdirSync(PERFIL, { recursive: true });
  return chromium.launchPersistentContext(PERFIL, {
    channel: opcao('navegador', 'msedge'), headless: !visivel, viewport: { width: 1280, height: 800 },
  });
}

export function exigirLogin() {
  if (!existsSync(PERFIL)) { console.error('Falta entrar na sua conta: node login.mjs'); process.exit(1); }
}

export async function aulasNoCapta() {
  try { return (await (await fetch(`${SERVIDOR}/status`)).json()).aulas; }
  catch { console.error(`O servidor do Capta está desligado (${SERVIDOR}). Ligue pelo ícone da extensão ou pelo iniciar.bat.`); process.exit(1); }
}

export async function enviar(aula) {
  const r = await fetch(`${SERVIDOR}/aulas`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aulas: [aula] }) });
  if (!r.ok) throw new Error(`servidor do Capta respondeu ${r.status}`);
  const res = (await r.json()).resultado?.[0];
  if (res?.erro) throw new Error(res.erro);
  return res;
}

// Roda dentro da página da aula os adaptadores da extensão (título, seção, trilha, materiais, vídeo e legenda do Panda).
export async function lerAula(page, adaptador) {
  const fontes = ['base.js', adaptador].map((a) => readFileSync(join(ADAPTADORES, a), 'utf8')).join('\n;\n');
  await page.evaluate(`(() => {\n${fontes}\n})()`);
  return page.evaluate(() => window.__transcritor.coletar({ materiais: true }));
}

export function paraCapta(info, extra = {}) {
  return {
    meta: {
      plataforma: info.plataforma, secao: info.secao, trilha: info.trilha, titulo: info.titulo, data: info.data,
      url: info.url, video_id: info.panda?.video_id || null,
      panda: info.panda ? { biblioteca: info.panda.biblioteca, video_id: info.panda.video_id } : null,
      ...extra,
    },
    stream: info.panda ? { url: info.panda.url, headers: info.panda.headers } : null,
    legenda: info.legenda || null,
    materiais: info.materiais || [],
  };
}

// Espera o player aparecer. Devolve { tipo: 'panda' }, { tipo: 'hotmart', codigo } ou null.
export async function esperarPlayer(page, segundos = 30) {
  for (let t = 0; t < segundos; t++) {
    const srcs = await page.$$eval('iframe', (fs) => fs.map((f) => f.src)).catch(() => []);
    if (srcs.some((s) => /pandavideo\.com/.test(s))) return { tipo: 'panda' };
    const codigo = srcs.map((s) => s.match(/cf-embed\.play\.hotmart\.com\/embed\/(\w+)/)?.[1]).find(Boolean);
    if (codigo) return { tipo: 'hotmart', codigo };
    await page.waitForTimeout(1000);
  }
  return null;
}

// HOTMART. O player só abre se vier da página do curso (confere o referer): por isso a troca de endereço é feita
// de dentro dela. Lá dentro, acha a master.m3u8, escolhe a trilha pt_br e junta os pedaços de 6 s da legenda.
// Não baixa o vídeo.
export async function legendaHotmart(page, codigo) {
  await page.evaluate((c) => { location.href = `https://cf-embed.play.hotmart.com/embed/${c}?autoplay=false`; }, codigo);
  await page.waitForURL(/cf-embed\.play\.hotmart\.com/, { timeout: 30000 });
  await page.waitForLoadState('domcontentloaded');
  return page.evaluate(async () => {
    const espera = (ms) => new Promise((r) => setTimeout(r, ms));
    let master = null;
    for (let k = 0; k < 40 && !master; k++) {
      await espera(1000);
      document.querySelectorAll('video').forEach((v) => v.pause());
      master = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /master.*\.m3u8/.test(n));
    }
    if (!master) return { erro: 'o player da Hotmart não entregou a lista do vídeo' };
    const trilhas = (await (await fetch(master)).text()).split('\n').filter((l) => /TYPE=SUBTITLES/.test(l));
    const pt = trilhas.find((l) => /LANGUAGE="pt_br"/i.test(l)) || trilhas.find((l) => /LANGUAGE="pt/i.test(l));
    if (!pt) return { erro: 'aula sem legenda em português na Hotmart' };
    const uri = pt.match(/URI="([^"]+)"/)[1];
    const lista = new URL(uri, master);
    if (!uri.includes('?')) lista.search = new URL(master).search;
    const pedacos = (await (await fetch(lista)).text()).split('\n').filter((l) => l && !l.startsWith('#'));
    const textos = new Array(pedacos.length);
    let i = 0, faltaram = 0;
    const trabalhador = async () => {
      while (i < pedacos.length) {
        const j = i++;
        const u = new URL(pedacos[j], lista);
        if (!pedacos[j].includes('?')) u.search = lista.search;
        let s = null;
        for (let a = 0; a < 3 && s === null; a++) { try { const r = await fetch(u); if (r.ok) s = await r.text(); } catch (e) { /* tenta de novo */ } }
        if (s === null) faltaram++;
        textos[j] = s || '';
      }
    };
    await Promise.all(Array.from({ length: 12 }, trabalhador));
    if (faltaram) return { erro: `faltaram ${faltaram} de ${pedacos.length} pedaços da legenda: rode de novo` };
    // junta num VTT só, sem o cabeçalho repetido e sem a fala duplicada nas emendas
    const vistos = new Set(), falas = [];
    for (const parte of textos) for (const bloco of parte.replace(/\r/g, '').split(/\n\n+/)) {
      const l = bloco.trim().split('\n');
      const t = l.findIndex((x) => x.includes('-->'));
      if (t < 0) continue;
      const fala = l.slice(t).join('\n');
      if (!vistos.has(fala)) { vistos.add(fala); falas.push(fala); }
    }
    return { vtt: `WEBVTT\n\n${falas.join('\n\n')}\n` };
  });
}
