// REPLAYS DO SUBIDO PRO EM LOTE, sem abrir aula por aula.
// Lista os replays da página, abre cada um com o seu login e entrega ao Capta:
//   Panda   -> o servidor do Capta salva a legenda (ou o áudio, se não tiver legenda)
//   Hotmart -> o script puxa a legenda pt-BR de dentro do player (a extensão não faz esses)
// Pula o que o Capta já tem. Pode parar e rodar de novo.
// uso: node subido-replays.mjs [--url https://pro-v5.subido.com.br/replays] [--limite 5] [--filtrar] [--ver]
//   --filtrar  abre a janela para você aplicar o filtro (turma, categoria) e apertar Enter aqui
import { createInterface } from 'node:readline/promises';
import { abrirNavegador, exigirLogin, aulasNoCapta, enviar, lerAula, paraCapta, esperarPlayer, legendaHotmart, opcao, flag } from './comum.mjs';

exigirLogin();
const ja = new Set((await aulasNoCapta()).filter((a) => a.status !== 'erro' && a.url).map((a) => a.url.split('?')[0]));
const LISTA = opcao('url', 'https://pro-v5.subido.com.br/replays');
const LIMITE = Number(opcao('limite', 0));

const ctx = await abrirNavegador({ visivel: flag('ver') || flag('filtrar') });
const page = ctx.pages()[0] || (await ctx.newPage());
await page.goto(LISTA, { waitUntil: 'domcontentloaded', timeout: 60000 });
await page.waitForSelector('a[href*="/player/"]', { timeout: 30000 }).catch(() => {});
if (flag('filtrar')) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  await rl.question('Aplique o filtro na janela e aperte Enter aqui. ');
  rl.close();
}

// rola até o fim e lê os cards, com o nome do grupo de cada um (mesma leitura do "Capturar todos os replays")
async function listarCards() {
  let antes = -1;
  for (let i = 0; i < 20; i++) {
    await page.evaluate(() => {
      window.scrollTo(0, document.body.scrollHeight);
      document.querySelectorAll('*').forEach((e) => { if (e.scrollHeight > e.clientHeight + 50 && getComputedStyle(e).overflowY !== 'visible') e.scrollTop = e.scrollHeight; });
    });
    await page.waitForTimeout(1000);
    const n = await page.locator('a[href*="/player/"]').count();
    if (n > 0 && n === antes) break;
    antes = n;
  }
  return page.evaluate(() => {
    const marcas = [...document.querySelectorAll('*')].filter((e) => e.children.length === 0 && /^\d+ conte[úu]dos?$/.test((e.innerText || '').trim()));
    const aulas = [];
    for (const m of marcas) {
      let sec = m;
      for (let i = 0; i < 8 && sec.parentElement; i++) { sec = sec.parentElement; if (sec.querySelector('a[href*="/player/"]')) break; }
      const grupo = (sec.innerText.split('\n')[0] || '').trim();
      for (const a of sec.querySelectorAll('a[href*="/player/"]')) aulas.push({ url: a.href, grupo });
    }
    if (!aulas.length) for (const a of document.querySelectorAll('a[href*="/player/"]')) aulas.push({ url: a.href, grupo: 'Geral' });
    const vistos = new Set();
    return aulas.filter((a) => { const k = a.url.split('?')[0]; if (vistos.has(k)) return false; vistos.add(k); return true; });
  });
}

const cards = await listarCards();
if (!cards.length) {
  console.error('Não achei replay na página. Se o login expirou, rode: node login.mjs');
  await ctx.close();
  process.exit(1);
}
let fila = cards.filter((c) => !ja.has(c.url.split('?')[0]));
console.log(`${cards.length} replays na página · ${cards.length - fila.length} já estão no Capta · ${fila.length} por fazer`);
if (LIMITE) fila = fila.slice(0, LIMITE);

const falhas = [];
for (const [i, c] of fila.entries()) {
  const aula = await ctx.newPage();
  const n = `[${i + 1}/${fila.length}]`;
  try {
    await aula.goto(c.url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const player = await esperarPlayer(aula);
    if (!player) throw new Error('não achei player do Panda nem da Hotmart');
    await aula.waitForTimeout(1500);
    const info = await lerAula(aula, 'subido.js');
    Object.assign(info, { url: c.url, secao: 'Replays', trilha: c.grupo });
    if (player.tipo === 'panda') {
      await enviar(paraCapta(info));
      console.log(`${n} Panda   ${info.titulo}${info.legenda ? ' · com legenda' : ''}`);
    } else {
      const r = await legendaHotmart(aula, player.codigo);
      if (r.erro) throw new Error(r.erro);
      const pacote = paraCapta({ ...info, panda: null, legenda: null }, { video_id: player.codigo });
      await enviar({ ...pacote, legenda: { idioma: 'pt_br', vtt: r.vtt } });
      console.log(`${n} Hotmart ${info.titulo} · com legenda`);
    }
  } catch (e) {
    falhas.push(`${c.url}  ${e.message.slice(0, 140)}`);
    console.log(`${n} FALHOU  ${c.grupo}: ${e.message.slice(0, 140)}`);
  }
  await aula.close();
}
await ctx.close();
console.log(`\nFim: ${fila.length - falhas.length} enviadas ao Capta, ${falhas.length} falhas.${falhas.length ? '\n' + falhas.join('\n') : ''}`);
console.log('O servidor salva na #CURSOS em segundo plano. Aula sem legenda fica em pasta "T - " para transcrever.');
