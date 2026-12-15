# ITENS.md — o catálogo do saque

> Catálogo único de todo item do jogo grande: arma, armadura, relíquia
> comum, relíquia rara, o Ferro carregável e drop. Os números são a régua
> medida com bench (o [`prd-extracao-saqueadores-vida.md`](prd-extracao-saqueadores-vida.md)
> guarda o histórico do balanceamento); o comportamento de cada grupo que
> dropa é canon em
> [`worldbuilding/SAQUEADORES.md`](worldbuilding/SAQUEADORES.md); todo
> texto de tela segue o tabu de `LORE.md` §9.3.
>
> Status: implementado até a fase 9 (o catálogo acompanha o wasm atual).
> Glifo de drop, attr e evento id definitivos entram no commit que os cria
> (AGENTS §3/§5).

---

## 1. regras comuns (todo item obedece)

- **Itens são tiles**: `[char][attr]` no grid; pegar = virar `T_FLOOR`
  ao pisar (`src/flow.rs`, mecânica provada de `§`/`¤`). Zero alocação.
- **Modo debug**: o konami (**↑↑↓↓←→←→B A**) → ESCOLHA DE ANDAR → **D**
  abre a mesa; **ENTER** começa a run com qualquer combinação de arma,
  armadura, relíquia por tipo, Fragmento e Coroa, sem passar pela estante; a
  estante não é lida nem absorvida no desfecho.
- **Não há moeda**: o valor do saque é a **estante** (origem, na tela de
  loadout) e o **códice** (lore lida). Valor, aqui, não é número — quanto mais
  fundo o andar de origem, mais raro o spawn e mais funda a história.
- **Sacola**: cada **tipo de relíquia comum tem contador próprio** (o pegar
  de um tipo nunca trava o outro — a mudança do dono: o poço único de 4
  travava o pegar depois da primeira). O teto físico da sacola é **16**
  relíquias — o pegar falha no teto (baque surdo, evento 26; o `¢` fica no
  tile). Cada 2 relíquias carregadas = passo **+1 de raio** (o jingle das
  moedas; teto +2). Arma e armadura não gastam moeda; a coroa e o
  fragmento também não — pagam no debuff. A CARGA que a estante empresta
  na tela de loadout segue limitada a 4 (a régua "não carrega mais que a
  estante forneceu").
- **Morte queima tudo que estava em cima** (loadout + sacola). Só o
  extraído em runs anteriores persiste (`localStorage` no JS).
- **Extração**: o portão `<` do térreo aceita a sacola com qualquer saque,
  a rara lida na run **ou uma peça de arma/armadura que não seja o próprio
  do ladrão** na mão/corpo. O próprio (mãos, estilete, roupas de ladrão)
  não paga a saída; a peça que paga volta para a estante no absorve e o
  desfecho a nomeia, mesmo quando a sacola ou a rara também saiu.
- **HUD**: §/¤ e as relíquias comuns abrem o quadro da placa; a arma/
  armadura equipada entra depois da primeira lore do tipo (fase 6) — as
  peças do próprio ladrão (estilete + roupas) já nascem conhecidas e
  aparecem desde a primeira run. O nome chega pela lore, o glifo é o nome
  em jogo.

## 2. armas (melee, fase 2; drops na fase 3)

Golpe: 1 tile na direção olhada, bit de ataque 128 em `pfb_step`.
Cooldown padrão 2 ticks. A vida é régua por grupo: ladrão 4 · Cova 4 ·
Guarda 5 · Devoto 3 · Beira-rio 4 (`NPC_HP` em `consts.rs`).

| arma | dano | alcance | ruído do golpe | especial | origem | legenda da estante |
|---|---|---|---|---|---|---|
| Estilete de ladrão | 1 | 1 | r6 | golpe nas costas mata de uma vez (ruído de passo; "dormindo" espera um estado de descanso que nenhum grupo tem) | loadout inicial | `feito para o que nao se conta.` |
| Mãos | 1 | 1 | r0 (só o passo) | sempre disponível | — | `o que sobra quando tudo falta.` |
| Pá dos Cova | 2 | 1 | r12 | empurra o osso do acervo (`¥`/`¶`) do caminho | drop dos Cova | `pa de cova. cava e empurra o osso.` |
| Foice dos Devotos | 1 | 1 | r8 | cooldown 1 tick (golpe rápido) | drop dos Devotos | `foice de procissao. colhe o que nao e trigo.` |
| Sabre da Guarda Afogada | 2 | **2** | r10 | o único de alcance 2 | drop da Guarda | `sabre de guarda. alcance de quem nao chega perto.` |
| Clava dos Beira-rio | 3 | 1 | r14 | alvo atordoado +2 ticks | drop dos Beira-rio | `clava de beira. o atordoado para dois passos.` |

Trade de cada uma: a pá mata o cova em 2 golpes e anuncia o tile para o
andar; o estilete é quase silencioso e exige colar nas costas — no
escuro, onde um olhar mata, isso é jogada de pânico. A troca de frente
agora pesa o que está na mão: de dano 1 (mãos, estilete), quatro golpes
contra o cova não chegam antes do segundo aço dele; de dano 2, o cova
cai em dois golpes com o ladrão de pé. A clava esmaga (3) e derruba até a
Guarda em dois, paga no ouvido r14: cada golpe é o convite mais alto do
andar.
Lore em texto de tela sem acento (o glifo É o nome; a frase é a voz da
cabeça, LORE §9.2). A **primeira pega do tipo** abre o exame de duas
páginas do id 9..14 em
`src/lore.rs`; a legenda acima é a do menu, que aparece sozinha e por
isso fecha a frase. Depois, o glifo da peça equipada fica na placa do HUD
(fase 6). O estilete e as roupas de ladrão são as peças PRÓPRIAS do
ladrão: ele nasce com elas, então não têm primeira pega — já entram no
códice e no HUD desde o boot (`CODEX_DEFAULT`). No códice, `+` marca o
próprio (sempre com ele), `*` a peça que está na estante e a ausência de
marca é só a história: a arma lida numa run perdida não é posse.

## 3. armaduras (fase 2; drops na fase 3)

| peça | absorção | custo | origem | legenda da estante |
|---|---|---|---|---|
| Roupas de ladrão | 0 | nenhum | loadout inicial + corpo do Beira-rio | `roupa de ladrao. seca. silenciosa.` |
| Manto dos Cova | 1 | nenhum | drop dos Cova | `manto de terra. cheira a cova vazia.` |
| Túnica dos Devotos | 1 | **armadura social**: os Devotos te lerem como irmão (não te caçam, te deixam na procissão); atacar quebra o disfarce para sempre | drop dos Devotos | `tunica palida. os irmaos nao olham duas vezes.` |
| Couraça Afogada | 2 | passos **+1 de raio**, sempre | drop da Guarda | `couraca afogada. pesa o peito e o passo.` |

A couraça é a única de absorção 2 e paga no ouvido — o jogo inteiro é
ouvir. A túnica é social: conserva vida na descida, jamais contra ELA
(com ela vestida, o toque e o olhar matam igual — ela nunca poupa). O
exame da primeira pega abre o texto de duas páginas do id 15..18 em
`src/lore.rs`; a legenda da estante acima é a do menu.

## 4. relíquias comuns (fase 1; a lore entrou na fase 6)

Um tipo por tema, spawn na geração (raridade cresce com a
profundidade), 1 slot, glifo `¢` com attr âmbar do tema. A **primeira**
pega de cada tipo abre a lore no códice (o códice persiste entre runs; a
próxima pega do mesmo tipo já entra calada).

| relíquia | andar | lore de tela (códice, 3 páginas) |
|---|---|---|
| Moeda velha | 1 | `o rei gravado na moeda morreu faz tempo. nem sabia o que o olhava das profundezas enquanto defendia um reino que ja estava condenado.` |
| Insígnia de cela | 2–3 | `a insignia nao tem numero: a cela nao tinha nome. o nome era o dia que corria na parede, e o dia acabava quando a racao nao vinha.` |
| Cunha de chumbo | 4–5 | `a cunha carimba um oficio que ninguem vivo sabe ler. a guarda ainda confere o selo na porta, como se a ordem antiga pudesse acordar com o barulho.` |
| Botão de osso | 6–8 | `o botao e de osso, do tamanho de um dedo. a roupa ficou sem dono porque o dono ajoelhou, e a procissao nao espera quem para no meio do caminho.` |

A moeda velha é a pílula candidata 2 de `SAQUEADORES.md` §5 — o mesmo
adiantado do ladrão, pago a quem desceu antes (a lacuna 9 fica de pé:
quem pagou, o jogo nunca diz).

## 5. relíquias raras (fase 6)

1–2 por run, andar sorteado por seed (molde do spawn do `¤`), **2 slots
de spawn** (até dois andares; a rara não ocupa a sacola — o valor é o
códice), glifo `*` com pulso pálido próprio (lore não é pensamento; o
exame abre pela linha da voz, 3–4 páginas, **sem pausar o tick**). Textos
seguem a regra de pílula: confirma imagem, jamais mecanismo — e cada
um sustenta leituras vivas. Ela não ocupa a sacola nem a estante — o
objeto fica; o que sai com você é a história lida, e uma rara lida na
run já basta para o portão do térreo abrir.

| rara | andar | exame (texto, páginas) | fonte da imagem |
|---|---|---|---|
| A insígnia do capitão da porta | 1 | `o capitao da porta largou a insignia no degrau. / o alfinete ficou aberto, como quem nao tinha pressa, / e a porta ficou aberta tempo demais / para quem tinha jurado fecha-la ate o fim.` (4) | nova — leituras: (a) morreu no portão; (b) deixou-a de propósito ao sair, como quem larga o cargo junto da cama |
| A colher de ração | 2–3 | `a colher de racao e de bronze, sem marca de boca. / na cela, a racao era contada em voz baixa, / para que o prisioneiro seguinte nao soubesse / que a fome ja tinha chegado antes dele.` (4) | nova — leituras: (a) a fome veio antes da primeira refeição; (b) quem a usou nunca a sujou porque nunca comeu da mão de outro |
| O sino sem badalo | 4–5 | `o sino de procissao nao tem badalo e nunca vai ter. / quem o pendurou no canal quis que ele nao soasse mais, / e agora os devotos param embaixo para escutar o nada.` (3) | pílula 3 de `SAQUEADORES.md` §5 |
| A pá quebrada | 8 | `a pa quebrou no ponto exato em que o dono parou. / a saida era trinta metros de pedra acima, / e os riscos de unha na parede continuam para baixo.` (3) | pílula 1 de `SAQUEADORES.md` §5 |

A pá quebrada é relíquia, não arma: quebrou onde o dono parou — e não
há corpo em lugar nenhum (a fábrica de ausência, `LORE.md` §3). As
raras **nascem no mapa, nunca em corpos** — nem os dela, nem de NPC.

## 6. o Ferro carregável (o debuff da fase 7)

| item | glifo | slot | o que faz | o que custa |
|---|---|---|---|---|
| Coroa pequena de ferro velo | `§` | 0 | **vitória** — sair pelo portão do térreo com ela; brilho forte, halo âmbar | caçada eterna pelo cheiro; **ping da posição exata a cada ~45 ticks** (por ~30 ticks), e entre os pulsos ela procura onde você estava. Imóvel na sombra, o ping se apaga |
| Fragmento sombrio | `¤` | 0 | o pulso no peito: radar de mão única da distância até ela | **ping da sua posição para ela a cada ~90 ticks** (por ~30 ticks) e o coração galopa junto — o material errado custa dos dois lados. A sombra NÃO cala o fragmento |

O Ferro não é saque: é a peça final. Brilha como a coroa porque é da
mesma régua de ferro velo — o jogo nunca diz; quem vê juntar sozinho
(`LORE.md` §5, lacunas 15 e 17).

## 7. drops e corpos (fase 3/4)

| o que | glifo | attr | regra |
|---|---|---|---|
| Arma no chão | `!` | cor do grupo de origem | pisar troca a arma (a anterior de DROP cai no tile; o estilete, que é o próprio do ladrão, não vira item) |
| Armadura no chão | `]` | cor do grupo de origem | idem — trocar é dropar (peças 1..3; as roupas do próprio não) |
| Saqueador morto | `¶` | attr do grupo | saqueável UMA vez (o drop nasce ao lado); depois vira decoração do acervo |
| Oferenda devoto | `ª` (glifo definitivo desde a fase 3; `o` está tomado pelo fantasma e não pode) | pálido | nasce ao lado do devoto vivo e morre com ele; saqueá-la com túnica quebra o disfarce. EXCEÇÃO da fase 4: no assentamento (o devoto morto POR ELA, ajoelhado) ela FICA ao lado do `¶` — a cena do canon |

Corpo morto por ELA: drop comum apenas (`!`/`]` na cor do grupo) —
relíquia rara em corpo de NPC mataria a decisão de lutar, que já é a
pior decisão possível.

## 8. eventos reservados (ring buffer, ids 25+; hoje vão até 38)

| id | evento | fase |
|---|---|---|
| 25 | relíquia comum pegue (o `¢` entra na sacola) | 1 |
| 26 | sacola cheia (o pegar falha — o item fica) | 1 |
| 27 | golpe acerta | 2 |
| 28 | golpe erra | 2 |
| 29 | a armadura amortece o golpe (cede a cada golpe absorvido; nunca quebra) | 3 |
| 30 | morte de NPC (qualquer causa; o assentamento do devoto tem id próprio) | 3 |
| 31 | o assentamento (o devoto morre em silêncio — o oposto do stinger) | 4 ✓ |
| 32 | exame abre (a lore pálida começa) | 6 ✓ |
| 33 | página virada | 6 ✓ |
| 34 | livre (a pá dos Cova saiu do passo) | 3 |
| 35 | passada de couraça (a Guarda) | 3 |
| 36 | o sino da fé tocada (a procissão inteira responde) | 3 |
| 37 | o grito de fuga (os Beira-rio correm r15) | 3 |
| 38 | o ping do que chia (o fragmento/coroa entrega a posição exata) | 7 |

Payload simples: o id é `u32`; dados extras (qual arma, qual página)
passam por STATS — a janela aditiva é o contrato, não o buffer de
eventos.

## 9. os objetos da queda (fase 9)

O `?` no chão é um dos cinco objetos da história; **não vai para a sacola e
não paga a saída**. Pisar abre o exame e o texto entra no códice (como a
rara). **Um a dois por run**, em andares sorteados (1..5); os andares 6..8
(o acervo dela) não têm objeto humano.

| glifo | objeto | andar | id do código | lore de tela (primeira página) |
|---|---|---|---|---|
| `?` | Taça do brinde | 1 | 19 | `a mesa so sai quando a paz estiver assinada.` |
| `?` | Lista do servo | 2 | 20 | `a lista de lugares caiu no corredor de servico.` |
| `?` | Folha do tratado | 3 | 21 | `tres assinaturas. um espaco em branco.` |
| `?` | Coroa de festa | 4 | 22 | `a coroa de ouro pesa menos que a de ferro.` |
| `?` | Prego de quilha | 5 | 23 | `o prego segurava a quilha de um navio que nao voltou.` |

- **A lista do servo** é o item que ele deixou cair: a lista de lugares do
  banquete, com as casas, o rei que mudou os lugares e a saída marcada
  quando a água parou. A última das quatro páginas é a lenda de que **a
  coroa ainda está no castelo** — a fonte da lenda que põe o ladrão na
  pedra.
- Os objetos **não entram na estante/BAG**; a história é o saque. O código
  guarda nome + texto inteiro, como as raras.
- Texto ASCII sem acento, 54 colunas, 3–4 páginas; o `assert!` de
  `src/lore.rs` quebra o build se uma página passar da régua.

## 10. o que este catálogo não fecha

- **o valor relativo entre raras** — sem moeda, raro vale história; se
  o jogador sentir peso desigual, a régua da fase 8 decide com bench;
- **a oferenda devoto** — attr e o que ela vale para a fé
  (SAQUEADORES.md §6: o que ela faz com a oferenda é lacuna 15);
- **o códice guarda nome + texto inteiro** (a tela lista só o lido e
  mostra as páginas do selecionado, até 4; o exame paginado da run continua
  sendo a cena — no título a leitura é memória).
