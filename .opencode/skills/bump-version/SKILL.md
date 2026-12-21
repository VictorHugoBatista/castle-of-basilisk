---
name: Bump de versão
description: Sobe a versão semver do Castle of Basilisk em qualquer nível (major, minor ou patch), atualizando Cargo.toml e Cargo.lock e passando pelo gate. Só o dono do repo roda esta skill, e só por pedido explícito.
metadata:
  opencode/autoinvoke: false
---

# Bump de versão

## Quem pode rodar

Esta skill é exclusiva do dono do repo. Um agente não a executa por conta
própria — nem depois de um merge, nem para "fechar a release", nem porque o
número parece atrasado. Ela só roda quando o dono pede na conversa ("sobe a
versão", "bump minor", "fecha a 1.0.0"). Sem nível explícito, proponha o nível
pela política abaixo e espere a confirmação antes de tocar em qualquer arquivo.

`metadata.opencode/autoinvoke: false` mantém a skill fora da lista automática
do modelo: ela só carrega quando o dono chama `@bump-version`.

## Política de nível

O semver aqui é o do produto, não o do PR. A regra que a história do repo já
segue:

- `patch` — correção ou ajuste que não entrega capacidade nova: bug, tuning de
  gameplay, texto de tela que já existia.
- `minor` — capacidade nova para o jogador: mecânica, andar, tela, trilha,
  conteúdo de jogo.
- `major` — quebra de compatibilidade (save, ABI, formato de mapa) ou a
  decisão de produto de lançar `1.0.0`.
- `docs`, CI, refactor e ferramenta de teste **não** sobem versão sozinhos.

Na dúvida entre dois níveis, não infira: o dono decide.

## Antes de rodar

1. `git status` precisa estar limpo.
2. Vá para a linha que vai receber a release (`master` ou a linha de
   integração em uso) e atualize: `git checkout <linha> && git pull`.
3. Crie a branch de release: `git checkout -b release/v<X.Y.Z>`.
   (O `AGENTS.md` lista `release/<slug>` no naming.)

## Bump

4. Confira o número sem escrever:

   ```bash
   node .opencode/skills/bump-version/scripts/bump-version.mjs <major|minor|patch> --dry-run
   ```

5. Aplique:

   ```bash
   node .opencode/skills/bump-version/scripts/bump-version.mjs <major|minor|patch>
   ```

   O script atualiza o `Cargo.toml` e a entrada do próprio pacote no
   `Cargo.lock`, roda `./build.sh` (o wasm nasce com o número novo) e confere
   que o artefato carrega `vX.Y.Z`. Se o build falhar, ele restaura o
   manifesto e o lock. Recusa prerelease/build (esses exigem decisão manual).

6. Rode o gate:

   ```bash
   node scripts/smoke.mjs
   ```

   O wasm entra no mesmo commit. Se a checagem `versão no título` existir, ela
   tem que imprimir o número novo — a tela lê o `Cargo.toml` no build, sem
   string duplicada. Se você usou `--no-build`, rode `./build.sh` antes do
   smoke.

7. `git diff` só pode ter `Cargo.toml`, `Cargo.lock` e `web/wasm/`. Qualquer
   outro arquivo é colateral e sai do commit.

## Fechar

8. Commit em português, minúsculas, sem prefixo, dizendo o que a release
   entrega:

   ```text
   versao 0.30.0: <a capacidade nova em uma linha>; build e smoke verdes
   ```

9. Push, PR para a mesma linha base, `/review` e correção em commit novo.
   **Pare no PR**: o merge é do dono.
10. Tag, GitHub Release e deploy também só com pedido explícito dele.

## O script

`scripts/bump-version.mjs`, Node puro, sem dependências:

- argumento: `major`, `minor` ou `patch`;
- por padrão roda `./build.sh` e confere `vX.Y.Z` dentro do wasm (quando a
  linha tem a versão no título); se o build falhar, restaura manifesto e lock;
- `--dry-run` mostra `atual -> próxima` e não escreve (nem builda);
- `--no-build` pula o build (útil para testar o script);
- `--root <dir>` aponta para outro checkout (útil para testar o script);
- falha alto se o `Cargo.toml` não for o do `castle_of_basilisk`, se a versão
  não for `x.y.z` estável ou se o `Cargo.lock` não tiver a entrada do pacote.
