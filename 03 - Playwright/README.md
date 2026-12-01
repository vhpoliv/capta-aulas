# Playwright: o Capta sem abrir aula por aula

A extensão do Gustavo trabalha no seu Chrome, em cima da aula que você abriu. Para um curso inteiro, ou
para um replay que roda na Hotmart, entram estes scripts. Eles abrem um navegador próprio com o Playwright,
entram nas aulas com o seu login e **entregam ao mesmo servidor do Capta**.

## Quem faz o quê

| Situação | Extensão | Playwright |
|---|---|---|
| Uma aula que você está assistindo | um clique | não precisa |
| Replays do Subido PRO no Panda | "Capturar todos os replays", no seu Chrome | `subido-replays.mjs`, em navegador próprio e sem janela |
| Replays do Subido PRO na **Hotmart** | não faz | `subido-replays.mjs` puxa a legenda de dentro do player |
| Curso do Universo Subido | trilha por trilha, ou pelo Claude in Chrome | `universo.mjs` percorre os módulos do curso |
| Curso no **Hotmart Club** | não faz | os três scripts de [hotmart-club](hotmart-club/LEIA.md) |

## Como os dois se encaixam

1. **Mesma leitura da página.** O script carrega os adaptadores da própria extensão
   (`01 - Capture/adaptadores`). Título, seção, trilha e identificador saem do mesmo código.
2. **Mesmo destino.** A aula vai para o servidor do Capta, que salva na `#CURSOS`, atualiza o `MAPA.md` e,
   se não houver legenda, deixa o áudio na pasta `T - ` para o transcritor.
3. **Sem repetir.** Antes de abrir uma aula, o script pergunta ao servidor o que já existe. Você pode usar a
   extensão num dia e o script no outro.
4. **A Hotmart entra junto.** No replay da Hotmart, a legenda vem separada do vídeo, picada em pedaços de
   poucos segundos. O script entra no player a partir da página do curso, escolhe a trilha em português,
   junta os pedaços e entrega o texto ao servidor. Aula sem legenda aparece na lista de falhas.

No **Panda** é mais direto: o player mostra o identificador do vídeo, e a legenda tem endereço próprio.
Nenhum dos dois caminhos precisa dar play na aula inteira.

## Preparar (uma vez)

Precisa do [Node.js](https://nodejs.org) 20 ou mais novo, além do que o Capta já pede. O navegador usado é o
Edge, que já vem no Windows (para usar o Chrome, acrescente `--navegador chrome` em cada comando).

```
cd "03 - Playwright"
npm install
node login.mjs
```

No `login.mjs` você entra na sua conta e fecha a janela. Para o Universo Subido, que tem outro endereço:

```
node login.mjs https://www.subido.com.br/ptBR/login
```

O login fica em `~/.cache/perfil-capta`, no seu computador. Não compartilhe essa pasta: ela dá acesso à sua
conta.

## Usar

Ligue o servidor do Capta (ícone da extensão, ou `iniciar.bat`). Depois:

```
node subido-replays.mjs --limite 3
node subido-replays.mjs
node subido-replays.mjs --filtrar
node universo.mjs "<endereço do curso>" --limite 3
```

Comece com `--limite 3` e confira o resultado na `#CURSOS` antes de rodar tudo. O `--filtrar` abre a janela
para você escolher a turma antes de começar. O `--ver` mostra o navegador trabalhando.

Se aparecer aviso de login expirado, rode o `login.mjs` de novo.

## Playwright CLI: o navegador na mão do Claude

[microsoft/playwright-cli](https://github.com/microsoft/playwright-cli) é a ferramenta oficial da Microsoft para
o Claude Code (ou outro agente de código) comandar o navegador por linha de comando: abrir página, clicar, ler a
tela e rodar JavaScript. Segundo a própria documentação, gasta menos contexto que o Playwright MCP.

Aqui ele serve para o que os scripts prontos não cobrem: investigar uma aula que falhou, quando o site mudar,
ou conduzir os passos do [Hotmart Club](hotmart-club/LEIA.md). Os scripts desta pasta não dependem dele.

```
npm install -g @playwright/cli@latest
playwright-cli install --skills
playwright-cli open https://pro-v5.subido.com.br/replays --headed --persistent
```

Rode o `install --skills` na pasta principal do Capta, para o Claude Code aprender os comandos. Na janela que
abrir, a senha é digitada por você. Com `--persistent`, o login fica salvo no seu computador. Os comandos
atualizados estão no [repositório oficial](https://github.com/microsoft/playwright-cli).

## Pelo Claude Code

Com o Claude Code aberto na pasta principal, peça: "prepara o Playwright e traz 3 replays do Subido PRO para
eu conferir". A senha continua sendo digitada por você.
