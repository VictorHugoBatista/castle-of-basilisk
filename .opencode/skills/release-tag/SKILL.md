---
name: Tag de release
description: Cria e envia a tag anotada vX.Y.Z no commit de origin/master (a main), conferindo que a versão do Cargo.toml na main bate e sem mover tag existente. Só o dono do repo roda esta skill, e só por pedido explícito.
metadata:
  opencode/autoinvoke: false
---

# Tag de release

## Quem pode rodar

Esta skill é exclusiva do dono do repo. Um agente não a executa por conta
própria — nem depois de um merge verde, nem para "fechar a versão", nem porque
a tag está faltando. Ela só roda quando o dono pede na conversa ("cria a tag",
"tagueia a 0.30.0", "publica a tag da main"). Se ele não disser a versão, o
script usa a do `Cargo.toml` na main e mostra antes de criar.

`metadata.opencode/autoinvoke: false` mantém a skill fora da lista automática
do modelo: ela só carrega quando o dono chama `@release-tag`.

## O que a skill faz — e o que não faz

Cria uma tag **anotada** `vX.Y.Z` no commit de `origin/master` e envia só essa
tag para o remoto. Ela não faz merge, não faz deploy, não cria GitHub Release e
não escreve changelog. Tag não é release: esses passos continuam exigindo
pedido explícito do dono.

A tag nasce no commit de `origin/master`, não no `HEAD`. Se o bump acabou de
sair numa branch, ele precisa estar mergeado na main antes — a versão que a tag
carrega é a que estiver no `Cargo.toml` desse commit.

## Antes de rodar

1. O merge que entrega a versão já está na main e o CI dele está verde.
2. Rode a prévia, que faz o fetch, resolve o commit da main e confere a versão,
   sem criar nada:

   ```bash
   node .opencode/skills/release-tag/scripts/tag-release.mjs --dry-run
   ```

3. Confira a linha que o script imprime: `tag vX.Y.Z -> <sha curto> (origin/master)`.
   Se o número não for o esperado, pare — provavelmente falta mergear o bump.

## Criar a tag

```bash
node .opencode/skills/release-tag/scripts/tag-release.mjs
```

O script recusa tag que já exista no local ou no remoto. Ele nunca move,
sobrescreve (`--force`) nem apaga tag publicada. Se a tag estiver errada, o
conserto é decisão do dono, à mão.

Depois, confira o resultado:

```bash
git ls-remote --tags origin refs/tags/vX.Y.Z
git show vX.Y.Z
```

## O script

`scripts/tag-release.mjs`, Node puro, sem dependências:

- `--tag vX.Y.Z` exige que a tag bata com a versão do `Cargo.toml` da main;
  sem a flag, a tag é `v<versão>`;
- `--branch master` e `--remote origin` mudam o ref de origem (a main deste
  repo é `master`);
- `--dry-run` faz todas as checagens e não cria nem envia;
- `--root <dir>` aponta para outro checkout (útil para testar o script);
- se o push falha, a tag local recém-criada é removida — o retry não fica
  preso numa tag que nunca chegou ao remoto;
- falha alto se não for um repo git, se o `Cargo.toml` da main não for o do
  `castle_of_basilisk`, se a versão não for `x.y.z` estável ou se a tag já
  existir.

O push é `git push origin refs/tags/vX.Y.Z` — só a tag, nunca um branch.
