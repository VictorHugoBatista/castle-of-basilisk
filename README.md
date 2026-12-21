# CASTLE OF BASILISK

Roguelike de extração e **survival horror** com estética ASCII anos 80,
compilado para **WebAssembly**. Contra a coisa da bacia, **um toque mata e um
olhar mata**; a única defesa é **se esconder**. Contra os grupos que moram no
castelo há arma, armadura e uma vida curta para uma troca.

Você é um ladrão. O rei morreu há cem anos e o castelo apodrece, mas o guardião
continua rondando: um **basilisco** cego, gigante, paciente. Oito andares
separam você do saque: o **térreo do castelo**, a **Masmorra Assombrada**, os
**Canais Envenenados** —
a rede de esgoto imperial, a sala da frente do lar dela — e, por último, a
**Bocarra Diabólica**: o sistema bizarro de cavernas abaixo dos rios, um pouco
maior que os canais, de passagens completamente irregulares, úmida de 30 m de
leito por cima e repleta de **caveiras `¥` e corpos `¶`** trazidos pela
criatura. É a casa da casa: lá embaixo o medo está **sempre no máximo, com todas
as alucinações**, e ela é ainda mais perigosa. Roube **a coroa do rei morto**
(andar 8, no fundo do acervo, dormindo em **cama de corpo**) e **fuja pelo
portão** do térreo trinta metros acima — e ela continuará de caça até o fim.

Cada andar tem seu habitat e seu temperamento para ela: no térreo (fora do
habitat) quase dorme; nas masmorras é a caça paciente de sempre; nos esgotos é
um deus gargarejando nos canais; na Bocarra é o ofício dela a cada tick. E cada
lugar soa: vento no salão, silêncio
perturbador na masmorra, goteiras nas catacumbas molhadas — e na Bocarra o ping
gordo do fundo, com a respiração do acervo.

## como rodar

```
./build.sh             # compila Rust -> WASM (precisa do cargo + wasm32-unknown-unknown)
python3 -m http.server -d web 8000
# abra http://localhost:8000
```

Ou abra o `web/index.html` direto no navegador, se o `fetch` local do seu navegador
aceitar (Chrome bloqueia `file://`; use o servidor HTTP).

## controles

| tecla | ação |
|---|---|
| WASD ou setas | mover |
| ESPAÇO | esperar (ficar imóvel) |
| SHIFT | passada silenciosa (calar-se) |
| X ou K (as duas, sempre) | correr — o eco denuncia você |
| J ou Z (as duas, sempre) | golpe (1 tile na direção olhada — o eco do golpe chama ELA) |
| ENTER | confirmar no menu / começar / avançar a abertura (ESC pula tudo) |

Na **logo** (o cartão que abre a página): a marca **VHB** acende no centro do
breu e nada mais. Qualquer tecla/clique **desperta o som** — a trilha da
abertura já começa a tocar na logo, antes da intro — e sozinha o cartão
entrega a tela para a abertura.

Na abertura (a cutscene que roda antes do título): quatro vistas da pedra —
o castelo de cima, as beiras, o portão, os canais — em pixel-art sombreada,
com a história datilografada numa **caixa de diálogo** no rodapé. **ENTER**
(ou espaço) revela a página e vira a cena; **ESC** pula a abertura inteira.
As teclas só valem depois dos primeiros segundos (o clique de foco da aba
não mata a abertura). Ela roda uma vez por carregamento de página: morte e
reinício não a repetem.

Na tela de título: **W/S ou setas** escolhem entre **INICIAR**, **CONTROLES** e
**CODICE**, **ENTER** confirma. O INICIAR abre **A ESTANTE** — a tela de loadout
da fase 5 (detalhada em [a estante](#a-estante-o-que-sobrevive), abaixo). O
CODICE é a memória do que você leu (detalhada em
[relíquias raras e o códice](#relíquias-raras-e-o-códice)). A tela de
CONTROLES lista os comandos e permite escolher
jogar com **WASD** ou com **as setas** (A/D ou ←/→ alternam) — ambos os
esquemas de mover e os pares de teclas de correr e de golpe funcionam
sempre: o modo é só sua preferência guardada.
ESC volta ao menu. Abaixo da moldura, no rodapé da tela, aparece a versão do
jogo — a mesma do `Cargo.toml`, sem número duplicado no código.

E, nas CONTROLES, o código de sempre — **↑ ↑ ↓ ↓ ← → ← → B A** — abre a
**ESCOLHA DE ANDAR**: as oito fases num menu com cursor; **ENTER** nasce na
entrada do andar escolhido (as regras valem — descer ao acervo crava o medo
na entrada), **ESC** volta. Nada na tela anuncia o código: descoberta de quem
conhece a casa.

Na ESCOLHA DE ANDAR, **D** abre o **MODO DEBUG**: escolha o andar, a arma
(mãos, estilete, pá, foice, sabre, clava), a armadura (roupas, manto, túnica,
couraça), a sacola por tipo (moeda, insígnia, cunha, osso, até 16 no total),
o Fragmento e a Coroa. **W/S** anda pelos campos, **A/D** muda, **ENTER**
começa a run e **ESC** volta à lista. A composição entra direto na mão: o modo
não lê a estante e o desfecho (vitória ou extração) também não absorve nada
nela — validar uma combinação não altera a estante do jogador. O códice
continua como sempre: ler uma lore no debug ainda marca o texto como lido.

## como jogar (e sobreviver)

- **`B` = a cabeça do basilisco.** Se ele *puder ver você* a até 4–6 tiles (linha de
  visão aberta, raios de pilar/porta bloqueiam), o olhar mata — no esgoto, a 5
  (`GAZE_R + 1`); na Bocarra, o acervo dela, a 6 (`+ 2`).
- **`~` = o corpo dela.** Escamas do rastro que a serpente deixa ao andar — ~24 anéis
  que avançam com a cabeça. Ver o corpo é vislumbre, não morte: **o olhar que mata é
  o da cabeça**. Corpo em tela ganha sombra 3D, halo vermelho e um arrasto grave
  panlado (`14/15/16`); quando ela entra no seu campo de visão, o sinal "solta"
  (glitch de fatias por ~0.25 s) e o drone do castelo engorda.
- Se ele **tocar** você, as escamas matam. Não existe vida.
- `,` = **sombra**. Imóvel dentro dela, você é quase invisível (visão 2 tiles).
  Anda na sombra? 4 tiles. No claro? Ele te vê a 8.
- **Corredores escondem — se ele não te viu entrar.** Pisou no corredor sem
  testemunha (sem o olho dele neste passo nem no anterior — o dash de 2 tiles
  não livra de quem viu a corrida)? Lá dentro ele não te vê: sem raspa de
  perto, sem cone, sem olhar mortal — só o toque (ele EM CIMA de você) e o
  barulho te entregam. Entrou visto? O corredor não esconde nada: o olhar
  mata igual. Voltar para uma sala recomeça a prova. E com a coroa na mão
  não há escuridão que segure o cheiro: ele caminha direto até você.
- **`=` = água** (esgoto 4-5 e Bocarra 6-8). Caminhável por você — mas é o meio
  nativo dela: **na água ela apressa o passo**. Sob os pés, o passo respinga.
  Nos **canais imperiais** do esgoto, a água corre de cima a baixo (1–2,
  leito de 1 córrego fino
  a 5 de largura, flanqueado por **margens secas de alvenaria** — dá para
  andar na beira sem molhar o pé — e os lados ondulam), muitas vezes
  interrompidas: **desabamentos em montinho irregular** (bordas escalonadas
  linha a linha, cacos de `%` espalhados para fora) fecham margem e leito de
  uma vez, e cavernas secas cortam o rio (o vão da cisterna é a ponte).
  Na **Bocarra**, a água é a umidade do fundo: poças e línguas de `=` no chão
  da caverna — e são o meio dela nativo: o pé molhado acelera a besta.
- **`÷` = fundura**: a galeira inteira afunda nesse trecho (margem e leito) —
  água demais: não se passa, nem para ela. Vê-se através. Contorna pelo alto,
  pelo fundo ou pela caverna-ponte.
- **`|` = grade de cela** (masmorras): bloqueia passagem, MAS a luz passa —
  de através dela você vê o que vem (e ela vê você; o olhar segue valendo).
  Nas masmorras, portas de cela viram grade: "celas trancadas" para sempre.
- **`¥` = caveira** / **`¶` = corpo**: ossos e corpos que a criatura trouxe.
  Celas abertas da masmorra guardam os primeiros; a **Bocarra é o acervo
  INTEIRO** — e o chão conta a descida: nos andares 6-7 o osso ronda o chão
  a um-ro-quatro; no andar 8 a densidade CRESCE rumo à coroa até o monte —
  **a pista não contada** (a cama de corpos ao redor de `§` é a resposta).
  Caminháveis, decorados — e com voz: **cada passo sobre caveira `crack`**
  (o osso cede e rola) e **cada passo sobre corpo é um `mush` molhado e
  nojento** (a carne cede, o grude estopa). CORRER nesse chão é entrega:
  o craque e o mush gritam mais que a bota — coordenada exata para ela.
- Masmorra funda (andar 3): **poças rasas `=`** — mesmo glifo da água, MAS
  rasas: raso não é habitat, e a maré não acelera ela lá.
- Ele **ouve**: passos no claro (raio 5), na sombra (raio 3), portas abertas
  (raio 12 — cuidado ao se esconder atrás delas). Ouvidos por andar: no térreo
  ela demora a acordar; nos esgotos desperta na hora. O passo manso em
  corredor entrega só a BOCA — a sala mais próxima —, nunca o seu tile.
- **`§` = a coroa**: brilha FORTE (duas ondas de brilho que tocam perto do
  branco + halo ambar ao redor) — no monte de osso do acervo ela não se
  perde: o `¶` é estático e baixo, a coroa guarda a luz. A
  **coroa-fantasma** das alucinações desenha com o MESMO brilho (mesmo
  attr): a mentira segue o padrão — indistinguível do real, como sempre.
- **`¤` = o fragmento sombrio**: um pedaço bruto de metal antigo, quebrado
  pelo tempo, com uma marca que devia ter desaparecido — e não desaparece.
  **Brilha como a coroa** (o mesmo pulso de luz, o mesmo halo: a matéria é
  a mesma). **Um único fragmento vive no castelo inteiro por run**: ele
  brota UMA vez em algum andar da escada — raro no térreo (1/4), menos
  raro na masmorra (2/5 · 1/2) e, se nada brotou antes, o primeiro canal
  (andar 4) brota o dele SEM FALTA. Toda run sai do portão com o seu um
  em algum lugar de 1-4 — e só um: quem desce sem vê-lo não o encontra
  **repetido** nos andares de baixo; o andar que o brotou o re-draw do
  mesmo lugar a cada retorno (a run é determinística pelo seed). Pisa
  nele para pegar; quem o carrega sente o **próprio coração pulsar com a
  distância DELE até ela** — quanto
  mais forte e rápido o pulso, mais perto ela está (colo: ~0.6 s por
  pulso; e o batimento é **contínuo** — longe, nunca passa de ~1.7 s:
  é um coração descansado que nunca para, o cadenciador do castelo).
  Sem material nenhum, o
  peito fica calado: o pulso não é radar, é uma consequência de carregar
  a matéria errada — **e a coroa, quando sai da água, liga o mesmo
  pulso**. E o fragmento cobra dos dois lados: a cada ~90 ticks ele
  **chia e entrega a sua posição exata a ela** por ~30 ticks, e o coração
  galopa junto com o próprio traidor. A **sombra não cala o fragmento** —
  o material errado chia onde está.
- Ao pegar a **coroa** (`§` no acervo, andar 8, em cama de corpo), ele **grita**
  (15 ticks de
  atordoamento — sua chance de arrancar) e entra em caça eterna pelo cheiro.
  A caça eterna agora vem em **pings**: a posição exata a cada ~45 ticks
  (o dobro do fragmento — o topo do custo continua sendo a coroa), e entre
  eles ela procura onde você estava. Anda em sombra = farol. **Fica imóvel
  em sombra = o ping da coroa se apaga** — você volta a ser só um cheiro
  fraco e ela procura sua última posição, não a sua (o fragmento não tem
  esse alívio).
- Ouça o **sibilo** do basilisco: intervalo curto = ela está perto; pan = da
  direita/esquerda. Mas ele **só existe de perto** (raio 6 — longe dela é silêncio
  absoluto, sem radar) e às vezes ela **cala no meio da patrulha**: 1 sopro em ~3
  não sai — o silêncio dela também te avisa. Na caça com coroa, ela nunca cala.
- Ouça o **lugar**: vento lento no térreo — com uma trilha fria de dungeon
  synth nórdico correndo DEBAIXO dele (o vento manda, a música acompanha);
  na masmorra quase nada (e qualquer
  som soa abafado) — só o estalo de pedra e, por baixo, a trilha
  assombrada da cripta: o coração fundo batendo e sussurros que voltam
  de células diferentes; goteiras com eco no esgoto — que param de pingar quando
  ela está de caça perto (por baixo delas, a lenda aquática e estranha
  da trilha dos canais, com seu eco próprio e moderado); na Bocarra, o **ar de teto alto**: vento grave
  constante dentro de um eco de caverna que não acha parede nenhuma, a
  respiração do acervo a cada 8-20 s (que também prende quando ela caça) e
  uma **dissonância miúda e constante** (dois pares de senoides desafinadas,
  o batimento é o desconforto — perceptível, jamais forte) — e, por baixo
  do ar, a **trilha de guerra do acervo**: tambores de guerra sintetizados
  mandando no salão (referência: Vikorra Doom), com o corno antigo passando
  ao longe de vez em quando. Por cima de
  tudo, **o vento grande**: rajadas irregulares no nível do vento do térreo,
  e cada onda devolve eco de 0.38 s — é o tamanho da caverna falando (o
  rumble e a dissonância continuam audíveis por baixo; ELA caçando, a
  rajada não sai). A paleta da tela
  veste a cor do andar (âmbar de
  castelo / âmbar seco / verde-lodo / pedra-úmida de caverna). E os **fins têm
  música**: ao morrer (ou vencer), os motivos da tela de título voltam na tela —
  na derrota eles são engolidos (o pulso afunda, o sino racha, as paredes
  fecham) e na vitória resolvem em ré maior (o sol entra, os sinos tocam a
  tríade, o acorde maior assenta).

## o loop de extração (o saque)

Entrar e sair vivo vale alguma coisa, mesmo sem a coroa — a fuga parcial
é um desfecho próprio (o ladrão viveu; a vitória continua sendo SÓ a coroa).

- **`¢` = o saque comum**: um tipo por tema — a **moeda velha** no térreo, a
  **insígnia de cela** na masmorra, a **cunha de chumbo** nos canais e o
  **botão de osso** no acervo dela (âmbar do tema em tela). Pisa para pegar.
  Nasce em punhado por andar — **quanto mais fundo, mais saque** (3..7 por
  andar). Na **primeira** pega de cada tipo, a voz da cabeça abre a lore da
  relíquia; o códice lembra entre runs, então a próxima vez entra calada.
- **A sacola**: cada **tipo de moeda tem o próprio contador** no HUD (¢ na
  cor da origem: âmbar do tema, pálido, chumbo, osso — o pegar de um tipo
  nunca trava o outro). O pegar falha só no **teto físico de 16** (baque
  surdo) — o `¢` fica no tile: escolha o que deixar.
- **O jingle das moedas**: cada 2 relíquias carregadas = passo **+1 de raio**
  (teto +2) — você não anda calado carregado, não importa a cadência. Correr
  com a sacola é o dobro do convite.
- **O portão `<` do térreo**: com QUALQUER saque na sacola, com uma
  relíquia rara lida na run **ou com uma peça de arma/armadura que não seja
  o próprio do ladrão na mão/corpo**, pisar nele encerra a run em **extração
  parcial** (`VOCE SAIU VIVO.` — o saque segue seu). A rara não entra na
  sacola: o objeto fica, a história sai (a tela do desfecho diz isso). Sem
  saque, sem rara, sem peça e sem coroa, o portão não abre. E **morte não
  extrai**: morrer carregado é só morrer — o que queima na morte é tudo que
  estava em cima. A tela do desfecho **nomeia a peça** que saiu, além da
  sacola e da rara.
- No HUD, a placa abre com o **próprio equipamento** (estilete e roupas são
  conhecidos desde o boot) e cresce com a sacola: **um quadro por tipo de
  moeda com o contador dele** (¢ na cor da origem) e rótulo em cada régua
  (SOM · FOLEGO · MEDO · VIDA) — §/¤ continuam com os seus quadros. A
  **régua da vida** mora na placa desde a fase 2: cheia é o vermelho do
  sangue; a 1, pulsa.

## relíquias raras e o códice

- **`*` = a relíquia rara**: 1–2 por run, em andares sorteados pela semente,
  com um **pulso pálido** próprio (a lore não é pensamento nem fé). Pisar nela
  **abre o exame**: o texto chega em 3–4 páginas na linha da voz, uma de cada
  vez, **sem pausar o tick** — o mundo, ela e a casa continuam andando
  enquanto você lê. No fundo da Bocarra, ler é o gênero puro.
- **O exame paga em memória, não em moeda**: o texto lido entra no **códice**
  (nome + texto inteiro) — **morte não apaga o que você leu**. A rara não
  ocupa a sacola: o tile é consumido no exame, e o valor é a história — mas
  uma rara lida na run já paga a saída pelo portão do térreo.
- **`CODICE` no título** lista o que você conhece — o lido mais o próprio
  do ladrão (estilete e roupas, que ele já nasce sabendo), em duas colunas
  de 9 (uma janela de 18; quando o total passa de 18, **W/S** anda e a
  janela rola, com `^`/`v` nas bordas) — e mostra o texto do selecionado,
  até 4 páginas. O marcador `+` é o próprio do ladrão, `*` é a peça que
  está na **estante** agora, e **sem marca é só a história**: a clava lida
  e depois perdida/queimada continua no códice, mas não vira arma
  selecionável. **W/S** anda entre os textos, **ESC** volta. Ele mora no
  `localStorage` do navegador: uma relíquia lida numa run perdida continua
  no códice para sempre.
- **A primeira pega de uma arma/armadura dropada** abre o texto de duas
  páginas da peça; a legenda da estante continua uma frase fechada
  (`pa de cova. cava. corta. empurra o osso.`). Depois, o glifo da peça
  equipada fica na **placa do HUD** (`!`/`]` na cor do grupo) — o glifo é o
  nome em jogo, o texto é do códice. A pá é dos Cova, a foice dos Devotos, o
  sabre da Guarda (alcance 2) e a clava dos Beira-rio; o manto, a túnica, a
  couraça e as roupas gastas do Beira-rio vêm dos corpos.

### os objetos da queda (`?`)

- **`?` = um dos cinco objetos da história**, **1–2 por run**, em andares
  sorteados entre 1 e 5: a taça do
  brinde, a lista do servo, a folha do tratado, a coroa de festa e o prego de
  quilha. Pisar abre o exame e o texto entra no código; o objeto **não ocupa
  a sacola** e não paga a saída — como a rara, o valor é a história.
- **A `LISTA DO SERVO` (andar 2) é o item que ele deixou cair**: a lista de
  lugares do banquete, com as casas, o rei que mudou os lugares e a saída
  marcada quando a água parou. A última das quatro páginas é a lenda de que
  **a coroa ainda está no castelo** — a mesma que põe o ladrão na pedra.
- Os cinco objetos aparecem no **códice** junto das relíquias; a lista de 23
  textos rola na janela de 18 com **W/S**, e as setas `^`/`v` avisam quando
  há mais acima ou abaixo.

## o golpe (a vida do ladrão)

- **`J` ou `Z` golpeia**: 1 tile na direção olhada, cooldown 2 ticks; a arma na
  mão é o **estilete de ladrão** (dano 1, ruído r6 — o estilete de ladrão é
  quase silencioso). **Todo golpe é ruído: errar acorda igual** — o eco nasce
  no braço, não no alvo. E todo ruído alto é convite para ELA: lutar sem
  arma pesada na mão é a pior decisão possível.
- **A vida (HP 4)** rege SÓ o combate entre humanos: o toque e o olhar DELA não
  leem HP — com a vida cheia, ela mata igual. Ela nunca poupa.
- **A morte não reinicia mais**: ENTER na tela de morte volta ao **TÍTULO**. O
  loadout e a sacola queimam com os ossos; o que foi extraído em runs anteriores
  persiste (a estante o lista — a tela de loadout mostra o saque por andar de
  origem).

## a estante (o que sobrevive)

- **O que você extraiu vira memória**: sair vivo (extração parcial ou coroa)
  devolve à **estante** tudo que estava na sacola — **com o andar de origem de
  cada relíquia** — e a peça que estava na mão ao sair: tanto a **arma/armadura
  da estante** que você levou quanto o **drop** que vestiu no caminho (pá, foice,
  sabre, clava · manto, túnica, couraça). A lista dela mora SÓ na tela de
  loadout (por tema e por andar de origem). Ela mora no `localStorage` do
  navegador.
- **A tela de loadout** (aberta pelo INICIAR e pelo ENTER dos desfechos
  sobrevividos): **ARMA**, **PELE** e **CARGA**, com uma linha de lore por
  peça. O ciclo só mostra o que existe: o próprio do ladrão (mãos, estilete,
  roupas) sempre; o que a estante fornece, quando fornece. A linha
  `na estante: armas N · peles N` diz quantas peças estão guardadas (o campo
  acima mostra só a escolhida) — com a clava extraída, `A/D` no campo ARMA
  chega nela.
- **A carga é decisão**: a sacola pode sair **carregada da estante** (até 4
  relíquias, do andar mais raso primeiro) — sair pesado é sair barulhento: o
  jingle das moedas nasce no primeiro passo. **Morrer queima o loadout inteiro**
  — a carga e a arma/armadura que saíram da estante não voltam; extrair com vida
  devolve tudo ao lugar, com a mesma origem.

## a casa habitada (os saqueadores)

O castelo não está vazio — e ninguém ali te perdoa o que és: um ladrão.

- **quatro grupos, um por costume**: a **Cova `c`** (andares 2-3, o ofício
  enterrando os seus — te ignora de mãos vazias e te caça carregado), a
  **Guarda Afogada `g`** (4-5, a dupla no canal fundo e um guarda no primeiro; corta na vista), os
  **Devotos `d`** (6-8, a procissão com o sino e a oferenda `ª`) e os
  **Beira-rio `r`** (1-8, o vaivém do ofício: colega de sacola vazia,
  caçador de sacola cheia);
- **o barulho da casa**: a passada de couraça da Guarda e o grito de fuga do
  Beira-rio; o sino dos Devotos só toca quando a fé é tocada — os olhos do
  ladrão são os ouvidos: onde a casa anda, o barulho diz;
- **o aço deles é humano**: o HP 4 vale contra ELES também — e a vida deles é
  régua por grupo (Cova 4 · Guarda 5 · Devoto 3 · Beira-rio 4). A armadura
  amortece cada golpe humano, nunca anula: o mínimo é a pele. O toque e o
  olhar dela continuam sem régua — ela nunca poupa;
- **o golpe nas costas é o duelo do sorrateiro**: um NPC com as costas
  voltadas (ele olha para o MESMO lado que você) morre com um golpe só, e
  o estilete pelas costas barulha como um passo. De frente, o que decide a
  troca é o equipamento: de mãos vazias ou estilete, o aço devolve antes do
  quarto golpe; com pá, sabre ou clava na mão a troca fica possível — contra
  a Guarda (sabre alcance 2), só com couraça no corpo. Cada golpe barulha
  (r12/r10/r14) e chama ELA: vencer brigando é possível agora, e continua
  sendo a decisão mais cara do andar;
- **o disfarce da túnica** (`]`): vestindo-a, os Devotos te leem como
  irmão — até a fé ser tocada (golpe num devoto, mão na oferenda `ª`).
  Quebra PARA SEMPRE na run, e a procissão inteira sabe;
- **o morto deixa**: o corpo `¶` saqueável uma vez, e a arma e a armadura
  do morto caem ao lado (`!` / `]` na cor do grupo) — o loadout da casa à
  disposição de quem sobreviveu a ela.

## o ecossistema dela (a casa também é caça)

Ela não caça só você. **O alvo da caça dela é o dono do som mais alto do
andar, seja quem for** (SAQUEADORES §3): passo de qualquer um rende
farejada; briga, grito e baque — som forte — rendem CAÇA, apontada para
quem o fez. Ela troca de alvo só se o novo ruído for claramente maior
(histerese +3 de raio) e desiste sem som novo por ~60 ticks.

- **a briga alheia é a sua janela**: quando os grupos brigam (e brigam),
  a caçada dela vai para lá — e enquanto ela mata saqueadores, o caminho
  é seu. Riscar o aço alheio para abrir passagem é tática, não acidente;
- **a casa sabe quem vem**: a Cova some na sombra e espera (quem se
  esconde sobrevive), a Guarda para e encara — sabre alto, morrendo em um
  toque cada, como morre todo mundo —, o Beira-rio foge GRITANDO (a fuga
  é o som mais alto do castelo, e o grito o entrega um a um) e o Devoto
  ajoelha calado: a cabeça baixa, o toque vem;
- **o assentamento**: devoto morto por ela é a cena mais silenciosa do
  jogo — nenhum grito, um fôlego longo e um tom baixo que resolve, o `¶`
  em postura de quem se abaixou sozinho e a oferenda ao lado. Se ela
  alcança a procissão inteira, o rastro de `¶` com sinos mudos é a
  ilustração do que eles acreditavam;
- **ela mata NPC num toque** — em caça e farejada; o passo do ofício na
  ronda dela é cenário de gente que vive no mesmo castelo há um século.
  O que carregava cai ao lado (nunca relíquia rara: rara nasce no mapa).

## o medo (o terror que não mata)

Ver a besta deixa marca — e o medo, aqui, **nunca mata**: ele te atrapalha,
desarma e tira tua graça. A morte é trabalho dela (olhar, toque). O medo vive
de você: **sobe rápido com a exposição** (vê-la de perto sobe muito; ela TE VIU
dispara um pico) e **desce devagar longe dela** — quanto mais alto o nível,
mais lenta a queda. As regras que seguram tudo:

- **o trauma fica**: METADE do pico de medo da run **não decai** — uma caçada
  que te levou a 60 te deixa assombrado (30) até o fim, mas sobreviver a ela
  não é sentença: cicatriz, não condenação;
- **o lugar respira**: mesmo sem vê-la, o medo rasteja sozinho até um teto por
  andar — no esgoto, o habitat dela, o teto é 30: você não fica são por muito
  tempo por lá. E a Bocarra CRACA: pisar no acervo (6-8) marca o medidor
  direto em 100 (**colapso** — teatro, não morte) e o medidor não decai mais
  lá embaixo; o pico de 100 vira cicatriz (50 — metade do pico) que acompanha
  a volta toda;
- **o topo só sobe pelo que você VÊ**: perto de 100 cada susto rende menos
  (72+: metade, 86+: um quarto) e os sustos miúdos não empurram nada — o
  sopro atrás da parede e as escamas do rastro alimentam o pavor, os gritos
  e o mundo tremendo, mas só VÊ-LA move o medidor no fim. O medo fica alto
  porque você ousa olhar, não porque ela anda por perto.

| nível | medo | o que acontece |
|---|---|---|
| 0 calmo | 0–29 | nada na tela — mas o sussurro raro chega ("fui eu?") e o corpo às vezes PARECE ter passado por cima de você: não há ninguém |
| 1 assombrado | 30–54 | sussurros; fantasmas `o` (**1 em 4 nasce à luz**: vislumbre no seu campo); **corpo falso** (passos que não existem); falso `B` rarefeito |
| 2 paranoico | 55–74 | tudo de cima **frequentemente**; coroa-fantasma entra; soluço involuntário |
| 3 pânico | 75–99 | visão encolhe (raio 6); o sibilo de perto dispara; glitch sem corpo |
| 4 colapso | 100 | **o teatro do pavor inteiro de uma vez** — FOV raio 6, soluço sem parar, o mundo treme forte e a vinheta fecha; e você continua ALI: **o medo nunca mata** |

As **alucinações** só existem no render — a lógica do jogo jamais as vê:

- **`o` fantasma** (pálido, pulsante): atravessa paredes (a real jamais
  atravessa nada) e **deriva na sua direção** — mas evapora quando chega a
  2 tiles: a aproximação nunca te alcança. Fora da visão, escurece como todo
  tile lembrado.
- **Falso `B`**: attr 7 IDÊNTICO ao real. Mentiras dele: o sibilo não responde,
  jamais gera glitch de escamas, jamais abre porta. Só nasce com a real a mais
  de 12 tiles (nunca funciona como radar).
- **Coroa-fantasma `§`**: attr 5 do real, estática, a 8–14 tiles num corredor
  **que você já viu** — longe o bastante para você ACEITAR IR. Correr até ela
  custa fôlego e ruído r=15: a ilusão te entrega a ela. Evapora a 2 tiles,
  antes de qualquer certeza.

Correr atrás de coroa falsa → ruído alto → ela te encontra → medo sobe: a
espiral fecha sozinha. No HUD, a placa do canto inferior esquerdo (`ruído /
fôlego / medo`) tem a barra de medo tremendo em nível alto; o item que você
pega (`§` coroa / `¤` fragmento / `¢` saque com contagem) abre a placa e
ganha um quadro próprio (um abaixo do outro; sem item, quadro e vão nenhum),
e a linha da voz rola quando não cabe ao lado da placa.

## a voz da cabeça (os pensamentos)

A última linha da tela **só fala o que ele pensa** — não há mais dicas fixas.
O pensamento segue o LUGAR (o frio do castelo, o fedor dos calabouços, o
limo e a água dos canais, o chão de corpos do lar dela — pisar na água ou no
osso também desviam a voz) e a SANIDADE: no lúcido ele observa; na invasão
ele duvida de si; no delírio a voz dele já não é dele — e o pensamento treme
junto com a régua do medo. Cada pensamento segura uns **21 segundos** (frases
curtas: se leem de primeira, sem rolar em letreiro). Uma vez em ~6 ele fala
dos **povos das beiras** — a superfície, o sono delas, o futuro que ele
prometeu levar de volta; de cabeça sã, migalhas de lore chegam e nunca são
explicadas.

Os avisos do castelo também são a voz dele agora: ela na vista (cabeça ou
cauda) quebra o pensamento na hora; se ela CAÇA, o pensamento entra em
pânico e pisca vermelho ("correr. so correr."); se ela OUVE algo, ele fala
consigo de ficar imóvel; pisar em escombro vira o esconderijo pensado. E na
**volta** (fragmento ou coroa na mão) a visão é de túnel: só existe o
pensamento de fugir — nada de contexto, nada de beiras, nada de lore; o
medo só escolhe a intensidade ("so a escada existe. o resto nao sou eu" →
"fuja. nao olhe. ele quer ficar. fuja" → "baixo baixo baixo baixo").
A partir do **paranoico**, o próprio mundo treme (duas ondas desafinadas —
nada uniforme, é o corpo respirando errado) e uma **vinheta vermelha** fecha
nos pulsos do pânico — fora do grid, na pele: informação nenhuma, só espanto.

## arquitetura

```
src/lib.rs + src/*.rs       o jogo em módulos por domínio, Rust puro, sem crates (ABI WASM crua)
web/index.html             canvas + filtro CRT em CSS puro (scanlines, vinheta, flicker)
web/game.js                glue: rAF + tick de 140ms, render do bitmap de diff que o WASM produz, WebAudio
web/wasm/*.wasm            binário (~105 KB)
build.sh                   cargo build --release + copy para web/wasm
scripts/smoke.mjs          gate de testes headless (roda o jogo no Node)
scripts/debug6.mjs         bancada do bot playthrough
scripts/fear_bench.mjs     bancada do medo: 5 cenários (normal · extrator · caçado · briga · exame)
scripts/winrate_bench.mjs  bancada da vitória por loadout (MODO DEBUG + seeds pareadas)
scripts/difficulty_bench.mjs  bancada da rampa por fase (ida, volta com a coroa, sacolas 0/4)
scripts/duel_bench.mjs     bancada do duelo 1v1 (grupo x arma x armadura)
bin/back-to-master.sh      volta para master e faz pull — rode sempre após mergear um PR no GitHub
```

## os cinco andares

| # | lugar | mapa | temperamento dela |
|---|---|---|---|
| 1 | Ruínas do castelo (térreo) | 56×32 | quase adormecida (fora do habitat) |
| 2 | Masmorra Assombrada | 64×36 | a caça paciente de sempre |
| 3 | Masmorra Assombrada | 64×36 | caça paciente + rastro forte |
| 4 | Canais Envenenados | 80×44 | casa dela: veloz, olho a 5, ouvido fino |
| 5 | Canais Envenenados | 80×44 | idem, mesmo destino |
| 6 | Bocarra Diabólica | 88×48 | **acervo**: lenta de nunca dormir, olho a 6, **medo cravado no máximo** |
| 7 | Bocarra Diabólica | 88×48 | idem — os corpos rondam mais o chão |
| 8 | Bocarra Diabólica (coroa) | 88×48 | idem — os corpos se empilham rumo à coroa; a cama (`§`) é o monte |

### WASM ABI

Nada de wasm-bindgen: o módulo expõe funções `#[no_mangle] extern "C"`:

- `pfb_init()` — desenha a tela de título
- `pfb_new_game(seed)` — jogo novo **direto** (dev tools, smoke e bench):
  o loadout fixo de sempre (estilete + roupas de ladrão, sacola vazia). O
  JOGADOR nasce pela tela de loadout
- `pfb_loadout_open(seed)` — a **ESTANTE** (fase 5): reseta a run pendente
  e para na tela de seleção (estado 7), onde a estante arma o ladrão; o
  confirmar semeia a run
- `pfb_shelf_set(wmask, amask, rels)` / `pfb_shelf_ptr()` — a estante do
  `localStorage`: o JS publica no boot (máscaras de arma/armadura + 8
  nibbles de relíquias por andar de origem) e lê o espelho de 16 bytes
  para persistir
- `pfb_step(input)` — um tick (bits: 1↑ 2↓ 4← 8→ 16 espera 32 furtivo 64 correr 128 golpe)
- `pfb_menu(input)` — teclado das telas de menu (bits: 1↑ 2↓ 4← 8→
  16 confirmar/ENTER·ESPAÇO 64 voltar/ESC **32 B 512 A** — as letras do
  KONAMI). O rastreio do código **↑↑↓↓←→←→B A** vive na RT, NA tela de
  CONTROLES: os passos certos são consumidos (as setas do código não
  alternam o esquema de teclas) e o final abre a **ESCOLHA DE ANDAR**; o
  **A solto** fora do código segue alternando o esquema (WASD), como
  sempre. "Iniciar" publica `STATS[13]=1` e o JS abre o loadout
  (`pfb_loadout_open`). Na ESCOLHA DE ANDAR (5), **D/→** abre o **MODO
  DEBUG** (9): W/S escolhe o campo, A/D muda, ENTER começa a run e ESC
  volta. **Na MORTE**, o mesmo bit 16 de confirmar devolve o ENTER ao
  **TÍTULO** (a run queimou — não reinicia)
- `pfb_debug_start(wpn, arm, rels, depth, flags, seed)` — o MODO DEBUG por
  ABI, para as validações headless: arma 0..5, armadura 0..3, `rels` com
  quatro contadores de 5 bits (moeda · insígnia · cunha · osso; a soma
  respeita 16), `flags` bit0 fragmento · bit1 coroa, andar 1..8. A run
  nasce com a flag de debug: a estante não é lida nem absorvida
- `pfb_grid_ptr()` / `pfb_stats_ptr()` — ponteiros para o grid (2 bytes por
  célula: `[char][attr]`) e para o bloco de status (48 bytes)
- `pfb_max_n()` — tamanho máximo do grid (88×48, Bocarra): o JS dimensiona as views
- `pfb_ui_ptr()` — barra de UI fabricada (dica contextual / nome do andar / pensamentos, attr 16)
- `pfb_pop_event()` — fila de eventos de áudio
- `pfb_diff_ptr()` / `pfb_diff_ack()` — diff de render produzido no WASM:
  `[0]` flags (bit0 = repinte integral), `[1]` camX, `[2]` camY,
  `[3..227]` bitmap de células de TELA mudadas; o JS pinta o marcado e
  confirma com o ack
- `pfb_state()` — 0 título, 1 jogando, 2 morto, 3 vitória, 4 controles,
  5 escolha de andar (o konami), 6 extração parcial (o portão do térreo
  com saque ou rara lida na run; a vitória continua só a coroa), 7 loadout
  (a estante), 8 códice (a memória do que foi lido), 9 modo debug (a mesa
  livre do konami)
- `pfb_debug_*` — ferramentas dos testes (place/bas_place/map/**dmap**/probe/body_ptr/
  ai/**room_of**/give_crown/**give_shard**/**shard_reset**/**bag**/**dummy**/**start**/fear/fear_ptr/floor)

O WASM nunca aloca: as views JS são criadas uma vez e ficam válidas.

### eventos de áudio (síntese WebAudio, zero samples)

`1` passo · `2` porta · `3/4` escadas · `5` stinger (ELE TE VIU) · `6` coroa ·
`7` morte · `8` vitória · `10` alerta (ele ouviu algo) · `11` alívio (perdeu
seu rastro) · `12` sibilo distante · `13` A BESTA abriu uma porta ·
`14/15/16` escamas do corpo visíveis (centro/esquerda/direita) ·
`18` sussurro da mente (nasceu alucinação) · `19` soluço involuntário do medo ·
`20` alucinação evaporou de perto · `21` a coroa mentiu (falsa § evaporou) ·
`22` sibilo de perto (a DECISÃO de falar nasce no WASM: raio 6, períodos por
coroa/medo e o silêncio proposital de ~1 em 3; volume/pan/brilho pela
proximidade ficam no JS) · `23` o achado (o açoite frio de pegar o `¤`) ·
`24` o pulso do seu coração (DECISÃO no WASM, `heart_tick`: intervalo pela
distância chebyshev até ela — 0.6 s colado e nunca mais devagar que
~1.7 s além da visão (o pulso é contínuo) — e, durante o ping do material
(fase 7), ele galopa no piso de 4 ticks; só
com o fragmento OU a coroa carregados; o lub-dub, volume e pan são do JS) ·
`25` o jingle pequeno do `¢` entrando na sacola ·
`26` sacola cheia (o pegar falha: baque surdo de slot negado) ·
`27` o golpe ACERTA (o metal rasga) · `28` o golpe erra (só o ar: o eco que ELA ouve) ·
`29` a armadura cede (amortece o golpe — nunca quebra) · `30` o baque do NPC morto ·
`31` o assentamento (o devoto ajoelhado morre em silêncio: fôlego longo +
tom baixo que resolve, o oposto do stinger) · `32` o exame da rara abre
(vidro fino + respiração de papel) · `33` a página virou (papel seco/pedra
raspando) · `34` livre (a pá dos Cova saiu do passo) · `35` a passada de
couraça (a Guarda) · `36` o sino da fé tocada (a procissão inteira
responde) · `37` o grito de fuga
(os Beira-rio) · `38` o ping do que chia (o fragmento/coroa entrega a sua
posição exata: chiado metálico curto, e o coração galopa no mesmo tick) —
mais o drone ambiente do castelo (engorda enquanto o corpo dela está visível).

## smoke test (headless)

```
node scripts/smoke.mjs
```

A **bancada do medo** roda o mesmo bot em 40 jogos por cenário e imprime os
números do balanceamento:

```
node scripts/fear_bench.mjs 40            # o playthrough da coroa
node scripts/fear_bench.mjs 40 extrator   # o loop da extração parcial
node scripts/fear_bench.mjs 40 cacado     # o extrator que luta no caminho
node scripts/fear_bench.mjs 40 briga      # a briga da casa chamando ELA
node scripts/fear_bench.mjs 40 exame      # o leitor da rara
```

A **bancada de vitória** usa o MODO DEBUG para fixar o loadout (arma, armadura,
sacola, fragmento, coroa, andar) e mede a tentativa da coroa: pegar o `§` no
acervo e voltar ao portão do térreo vivo. Todas as células rodam as MESMAS
seeds, então a comparação é pareada e sai com o McNemar contra a primeira:

```
node scripts/winrate_bench.mjs 2000 wpn=0,4 arm=0 bag=0 crown=1 fight=1
node scripts/winrate_bench.mjs 2000 wpn=0 arm=0 bag=0,1,2,3,4 crown=1
```

`crown=1` isola a VOLTA (nasce com a coroa no andar 8); sem ela, o bot ainda
atravessa o acervo para buscar o `§`. `fight=1` golpeia o NPC que bloqueia a
rota — é o que faz arma e armadura pesarem na medida.

A **bancada da rampa** mede a travessia de cada fase: a ida até o fim do tema
e a volta com a coroa, no castelo, na masmorra, nos canais e na Bocarra. Usa o
mesmo bot da vitória, as mesmas seeds e a sacola do perfil real (`bag=0` no
castelo, `bag=4` nas outras). É relatório, não gate:

```
node scripts/difficulty_bench.mjs 160
```

A **bancada do duelo** mede a troca de frente: planta um NPC encostado num
par de terra clara, limpa a casa e deixa a besta longe. O ladrão sempre
golpeia e persegue pela rota do BFS; a célula é vitórias/N por arma x
armadura (`~k` = a fuga escapou). Aceita `wasm=path` para o antes x depois:

```
node scripts/duel_bench.mjs 40
node scripts/duel_bench.mjs 40 wasm=/caminho/do/wasm-antigo
```

O **CI roda o gate inteiro automaticamente** (`.github/workflows/ci.yml`):
`build.sh` + smoke, a cada push na `master` e em todo PR — sobre o wasm que
o próprio runner compila.

Valida: morte por olhar (com CONE de visão dela, em terra clara), morte por toque,
IA investigando ruído, **o CORREDOR ESCONDIDO — entrada sem testemunha apaga o
olhar dele lá dentro (CORR 1) e a entrada vista mata no próprio tick (CORR 2)**,
**o KONAMI abrindo a ESCOLHA DE ANDAR (o cursor, o salto, o cravo do
medo ao pousar no 8 e o ESC de volta)**, **o MODO DEBUG do konami — as 24
combinações de arma × armadura, as relíquias por tipo (16 de um só, a mistura
que enche a sacola e o teto clampado), as quatro combinações de
fragmento/coroa, os 8 andares e a estante intacta no desfecho**,
**o rastro de escamas existindo** (via `pfb_debug_body_ptr`) e **o corpo
ficando visível em tela em algum momento**, **o MEDO subindo com exposição e
caindo LONGE dela, a CICATRIZ do pico (nunca cai de metade), o PAVOR AMBIENTE
rastejando sozinho, o FREIO DO LIMIAR (perto do 100 a subida cansa e susto
miúdo não empurra o topo), alucinações nascendo no pânico (fantasma + falso
`B`), a COROA-FANTASMA nascendo longe e evaporando ao chegar perto,
o **medo NUNCA MATA: 100 sustenta o caos, sem morte (e decai)** — e na descida
para a BOCARRA o medidor CRACA em 100 (colapso permanente enquanto o acervo
te sustenta)**, pico marcado como cicatriz para o resto da run**,
**um playthrough completo por bot BFS**
(desce os 8 andares na ordem, pega a coroa no acervo da Bocarra, escapa pelo
portão —
rotas que evitam a zona de gaze, esquiva geométrica, caminha na água e nos
corpos), **a ESCADA LONGE — a descida `>`/`§` nunca nasce colada na escada
de entrada** (distância de rota desde o `<` respeita o limiar por tema em
varredura de seeds e andares), **a BOCARRA DECORADA — corpos `¶`, caveiras `¥` e água úmida `=`
presentes
em massa nos andares 6-8**, **A PISTA NÃO CONTADA — a densidade do acervo
provada a crescer rumo à coroa (d<=10 vs d>=25, 1.8x), `pfb_debug_floor` de
frente**, **a MORTE NO ESGOTO
— tela de morte compõe 56x32, não o stride 80 do esgoto**,
**o FRAGMENTO SOMBRIO — nascimento por andar na varredura de 24 seeds x 8
andares (raro no térreo ~1/4, coberto e ÚNICO no 4, nunca dos 5 para baixo,
todo `¤` em piso pisável)** e **o PULSO — cadência pela distância (mediana
do intervalo entre batidas: colada ~7-8 ticks, longe 12-13 — contínuo),
o pulso nasce na
mão ao pegar, o peito CALADO sem material nenhum e a coroa sozinha liga o
mesmo pulso** e **O PING DA FASE 7 — o fragmento entrega o tile exato (a
sombra não o cala), dura, expira e o coração galopa; a coroa pinga no
dobro, re-acende a caçada e a sombra a cala**
e **O GOLPE DA FASE 2 — 4 acertos matam o boneco do dev tool
(cooldown 2 provado com 7 tentativas), errar é evento próprio, o r6 do
estilete acorda ela atrás do pilar e o TOQUE DELA com a vida CHEIA mata
igual (identidade)**, **a MORTE VOLTANDO AO TÍTULO (ENTER na morte — a
sacola queima, a run renasce com vida cheia)**,
**A CASA HABITADA DA FASE 3 — os quatro grupos em cena: a Cova ignora de
mãos vazias e caça carregado, a Guarda forma em dupla e o aço dela mata
(motivo 3), a procissão dos Devotos caminha e não saqueia, o
Beira-rio grita ao fugir; drop `!`/`]` na cor do grupo e o corpo `¶`
saqueável uma vez; o estilete pelas COSTAS mata de uma vez (de frente, a
troca de mãos vazias morre — a régua pesa o equipamento, o cenário novo
`duelGear` prova: a pá fecha com o cova de pé, as mãos morrem na troca); o
disfarce da túnica segura a procissão até a fé ser
tocada; a primeira vista de cada grupo nomeia o ofício na voz da cabeça;
o bot do playthrough atravessa a casa inteira rastejando (bit 32) — o
passo cru era r5 e re-acordava ela a cada andar**
e fuzz de 6000 ticks sem estados impossíveis.

## status do conceito

Escopo *proof of concept*: 8 andares temáticos e procedurais — térreo do
palácio: grandes salões com colunata interna cercados por corredores e
cômodos pendurados nas paredes deles (portas nas bocas das salas), masmorras de
celas com grades (a luz atravessa, o corpo não), caveiras nas celas abertas
e poças rasas no andar fundo, esgoto imperial 80×44 com **canais imperiais
verticais** (1–2 rios `=` de cima a baixo, largura e posição à sorte,
interrompidos por desabamentos de pedra, funduras `÷` atravessáveis por
ninguém e cavernas-bacia que cortam o rio a seco) — e a **BOCARRA DIABÓLICA**
88×48, o acervo dela: câmaras nascidas de blob, túneis tortos de random-walk,
umidade em poças de `=`, caveiras `¥` e corpos `¶` em pilha, a coroa no andar 8
em cama de corpo e o medo cravado no teto lá embaixo. O **fragmento sombrio**
(`¤`, o mesmo material) reparte-se nas ruínas e na masmorra — e um sempre
existe no primeiro nível dos canais — quem o carrega (ou carrega a coroa)
sente o coração pulsar com a distância da besta. IA em 3 estados
(patrulha/invest/caça) com BFS real e temperamento por tema, FOV por raycast,
um toque mata / um olhar mata. Cada tema tem o próprio caráter de geração.
Para o jogo grande: itens de "ruído falso", basilisco aprendendo padrões de
fuga, salas com rachaduras de teto, e um final que explique porque uma besta
gigante protege um rei morto.

O plano do jogo grande — o loop de extração, os saqueadores, a vida e o
combate melee, as relíquias com lore — vive em [`prd-extracao-saqueadores-vida.md`](prd-extracao-saqueadores-vida.md),
dividido em fases; todo item do jogo (armas, armaduras, relíquias,
drops) está catalogado em [`ITENS.md`](ITENS.md).

---

## inspirações

De onde vem a arte do jogo — a OST (dungeon synth à Berlin-School, referência:
Cimerion *Contresort*), o CRT âmbar, o glifo como objeto e o mito do basilisco:
[`INSPIRACOES.md`](INSPIRACOES.md).
