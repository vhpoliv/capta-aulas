// Lista as aulas de um curso do Hotmart Club com o player de cada uma.
// Colar no console (ou javascript_tool da extensão) numa aba do Club, logado, ex.:
//   https://hotmart.com/pt-BR/club/<slug>/products/<produto>
// Ajuste SLUG, PRODUTO e FILTRO. Baixa um JSON [{cap, mod, n, hash, nome, embeds}].
// O token de sessão sai do localStorage da própria página e não é exibido.
(async () => {
  const SLUG = 'SLUG-DO-CLUB', PRODUTO = 'ID-DO-PRODUTO';   // saem do endereço do seu Club
  const FILTRO = () => true;   // quais módulos entram (ex.: m => /Módulo 1/.test(m.name))
  let todos = [];
  const capDe = m => String(todos.indexOf(m) + 1).padStart(2, '0');   // número do módulo: a chave da aula é módulo-posição

  const k = Object.keys(localStorage).find(k => k.startsWith('oidc.user:'));
  const tok = JSON.parse(localStorage.getItem(k)).access_token;
  const api = p => fetch('https://api-club-course-consumption-gateway-ga.cb.hotmart.com' + p,
    { headers: { Authorization: 'Bearer ' + tok, slug: SLUG, 'x-product-id': PRODUTO } }).then(r => r.json());

  const nav = await api('/v1/navigation');
  todos = nav.modules;
  const tarefas = [];
  for (const m of nav.modules.filter(FILTRO))
    m.pages.forEach((p, i) => tarefas.push({ cap: capDe(m), mod: m.name.trim(), n: String(i + 1).padStart(2, '0'), hash: p.hash, nome: p.name.replace(/\s+/g, ' ').trim() }));

  let i = 0;
  const w = async () => { while (i < tarefas.length) { const t = tarefas[i++]; try {
    const j = await api('/v2/web/lessons/' + t.hash);
    t.embeds = [...new Set((j.content || '').match(/cf-embed\.play\.hotmart\.com\/embed\/[A-Za-z0-9]+/g) || [])].map(s => s.split('/').pop());
    t.midiaPropria = !!j.hasMedia;   // aula com vídeo do próprio Club (ex.: encontros ao vivo): exige token por aula, ver LEIA.md
  } catch (e) { t.embeds = []; } } };
  await Promise.all(Array.from({ length: 6 }, w));

  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(tarefas)], { type: 'application/json' }));
  a.download = `${SLUG}-lista.json`; document.body.appendChild(a); a.click(); a.remove();
  console.log(tarefas.length, 'aulas;', tarefas.filter(t => !t.embeds.length).length, 'sem player embutido');
  window.__pares = tarefas.filter(t => t.embeds.length).map(t => `${t.cap}-${t.n}:${t.embeds[0]}`).join(',');
})();
