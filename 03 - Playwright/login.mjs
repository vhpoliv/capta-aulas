// Abre o navegador do Playwright para VOCÊ entrar na sua conta. A senha é digitada por você, na página do curso.
// O login fica guardado numa pasta do seu computador (~/.cache/perfil-capta) e os outros scripts reaproveitam.
// uso: node login.mjs [url]        (padrão: Subido PRO)        Feche a janela quando terminar.
import { abrirNavegador, PERFIL } from './comum.mjs';

const url = process.argv[2]?.startsWith('http') ? process.argv[2] : 'https://pro-v5.subido.com.br/replays';
const ctx = await abrirNavegador({ visivel: true });
const page = ctx.pages()[0] || (await ctx.newPage());
await page.goto(url, { waitUntil: 'domcontentloaded' }).catch(() => {});
console.log('Entre na sua conta e depois FECHE a janela.\nO login fica em: ' + PERFIL);
await new Promise((r) => ctx.on('close', r));
console.log('Pronto.');
