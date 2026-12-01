# Curso inteiro no Hotmart Club

Para curso que fica no Hotmart Club (não é o replay dentro do Subido PRO: esse o `subido-replays.mjs` já faz).
São três scripts. Os dois primeiros rodam **dentro da página**, num navegador logado: pelo Claude com o
Playwright, pelo Claude in Chrome ou colando no console. O terceiro roda no terminal.

Foi assim que rodou em outubro de 2026, em cursos com centenas de aulas. Esta cópia teve o curso e o filtro
trocados por campos para você preencher, e ainda não foi testada depois disso: confira as primeiras aulas.

| Script | Onde roda | O que faz |
|---|---|---|
| `hotmart-listar-aulas.js` | aba do Club | lista as aulas e o player de cada uma, e baixa essa lista |
| `hotmart-extrator.js` | aba do player | puxa a legenda em português de várias aulas e retoma de onde parou |
| `vtt-para-md.mjs` | terminal | transforma o resultado em um `transcricao.md` por aula |

## Passo a passo

1. **Entre no Club** com a sua conta no navegador que vai rodar os scripts.
2. **Liste as aulas:** em `hotmart-listar-aulas.js`, preencha `SLUG` e `PRODUTO` com os valores que aparecem no
   endereço do Club (`/club/<slug>/products/<produto>`) e rode o arquivo numa aba do Club. Ele usa o seu login
   sem mostrar nem copiar a chave de sessão.
3. **Entre no player a partir do Club:** abra uma aula e, de dentro dela, vá para
   `https://cf-embed.play.hotmart.com/embed/<id>?autoplay=false`. Aberto direto, o player recusa o acesso.
4. **Rode o extrator:** antes, defina
   `localStorage.setItem('__pares', window.__pares)` (copie o valor da aba do Club) e
   `localStorage.setItem('__banco', 'nome-do-curso')`. Depois rode `hotmart-extrator.js`. O andamento fica em
   `window.__X`.
5. **Exporte** com o bloco abaixo, na aba do player:

```js
const d=await new Promise(ok=>{const q=indexedDB.open(localStorage.getItem('__banco'),1);q.onsuccess=()=>ok(q.result);});
const o=await new Promise(ok=>{const r={};const c=d.transaction('aulas').objectStore('aulas').openCursor();c.onsuccess=()=>{const x=c.result;if(x){r[x.key]=x.value;x.continue();}else ok(r);};});
const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(o)],{type:'application/json'}));a.download='vtts.json';a.click();
```

6. **Converta**, a partir desta pasta:

```
node vtt-para-md.mjs <lista.json> <vtts.json> "../../#CURSOS/<curso>" "<nome do curso>"
```

## Quando travar

- **Aula com vídeo do próprio Club** (a lista marca `midiaPropria`): o player pede uma chave por aula. Abra a
  aula no Club e entre no player pelo endereço do quadro que já está na página, uma por vez.
- **O ritmo caiu:** o navegador freia a página escondida. Deixe a janela à vista, ou recarregue passando pelo
  Club e rode o extrator de novo. O que foi feito está salvo.
- **`SEM_LEGENDA`:** o player só tem áudio e vídeo. Essa aula fica sem texto por este caminho.

**Use só nos cursos que você comprou, para o seu estudo.**
