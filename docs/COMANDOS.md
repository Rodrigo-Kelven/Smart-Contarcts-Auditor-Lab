# Todos os comandos do laboratório, explicados

Referência de **cada script**: o que faz, quando usar, o que precisa e o que esperar.
Todos rodam **na raiz do repositório** e só atuam na rede local (chain id 3151908).

## Qual caminho usar?

Há duas formas de montar o ambiente. **Escolha uma e fique nela:**

| Caminho | Quando usar |
|---|---|
| **A) `./lab/manage.sh`** (recomendado) | Quer ligar/desligar cada peça (rede, deploy, painel, bots, loja) sem decorar comandos. Roda tudo em segundo plano, num terminal só. |
| **B) `chain-up.sh` + `lab.sh` + scripts soltos** | Quer o fluxo da palestra: um terminal por peça e o menu de wallets do `lab.sh`. |

Os dois fazem o mesmo deploy dos contratos. Os endereços ficam em `broadcast/` e são lidos
por todo o resto (Wallet Lab, painel, bots, loja).

## Mapa rápido

| Script | Para quê | Precisa da rede? | Abre |
|---|---|---|---|
| [`manage.sh`](#labmanagesh) | Liga/desliga tudo | cria a rede | menu / status |
| [`chain-up.sh`](#labchain-upsh) / [`chain-down.sh`](#labchain-downsh) | Sobe / remove a rede | - | RPC `:32003`, Dora `:36000` |
| [`lab.sh`](#lablabsh) | Deploy + menu de wallets | sim | menu no terminal |
| [`fund-wallet.sh`](#labfund-walletsh) | Dá ETH à sua wallet | sim | - |
| [`wallet-lab.sh`](#labwallet-labsh) | Atacar com o MetaMask | sim + deploy | `:8788` |
| [`dashboard.sh`](#labdashboardsh) | Painel ao vivo | sim | `:8787` |
| [`menu.sh`](#labmenush) | Cenários atacar/corrigir/retestar | só alguns | menu no terminal |
| [`demo.sh`](#labdemosh) | Ataque na chain, passo a passo | sim + deploy | menu no terminal |
| [`mev.sh`](#labmevsh) | Sanduíche (MEV (*Maximal Extractable Value*: lucro de quem insere ou reordena transações num bloco)) real | sim + deploy | relatório |
| [`bots.sh`](#labbotssh) | Atividade aleatória | sim + deploy | resumo no terminal |
| [`campaign.sh`](#labcampaignsh) | Todos os ataques, antes/depois | **não** | relatório em `reports/` |
| [`chaos.sh`](#labchaossh) | Parar nós, spam de mempool | sim | - |
| `forge test` | Provas dos ataques | **não** | saída do teste |

Convenções: os scripts leem `~/.cache/blockchain-security-lab/chain.env` (RPC, Beacon,
chain id), gravado pelo `chain-up.sh`. As chaves vêm da **mnemônica pública do Foundry**
(`test test … junk`): só servem nesta rede. Os logs dos serviços do `manage.sh` ficam em
`~/.cache/blockchain-security-lab/run/`.

---

## A. Rede e ambiente

### `./lab/manage.sh`

**O que faz:** gerenciador único. Liga e desliga cada peça, em segundo plano, guardando PID e log.

```bash
./lab/manage.sh                  # menu interativo (liga/desliga cada item pelo número)
./lab/manage.sh status           # estado de tudo: ON/off de cada serviço
./lab/manage.sh up               # sobe tudo: rede, deploy, painel, bots, loja corrigida
./lab/manage.sh down             # derruba tudo e REMOVE a rede (a cadeia some)
./lab/manage.sh start <serviço>  # liga um serviço
./lab/manage.sh stop <serviço>   # desliga um serviço
./lab/manage.sh logs <serviço>   # últimas linhas do log
```

**Serviços:**

| Serviço | O que é | Endereço |
|---|---|---|
| `rede` | A rede Kurtosis (`chain-up.sh`) | RPC `http://127.0.0.1:32003` |
| `deploy` | Implanta tokens, protocolo e contratos de ataque | - |
| `dashboard` | Painel ao vivo | `http://127.0.0.1:8787` |
| `bots` | Bots com atividade aleatória completa | - |
| `bots-transfers` | Bots só de transferências ETH/token | - |
| `loja` | Loja didática única, paga em ETH na tesouraria; seletor de contratos vulneráveis/corrigidos na página; só Delivery e "produtos grátis" (phishing via `tx.origin`); Swap/Pool e ataques ficam no `dashboard`. Simula phishing via `tx.origin` | `http://127.0.0.1:3001` |

**Detalhes que importam:**
- `start deploy` detecta deploy **obsoleto** (a Kurtosis reaproveita o chain id; um `broadcast/`
  antigo aponta para endereços vazios) e refaz sozinho. Ao terminar, **reinicia** os serviços que
  já estavam no ar, pois eles só leem os endereços na partida.
- `stop rede` pede confirmação, pois **remove** a rede e os endereços do deploy.
- No menu interativo: `u` sobe tudo, `d` derruba tudo, `a` abre o `menu.sh` (cenários),
  `m` roda o MEV, `l` mostra o log de um serviço, `q` sai **sem** parar os serviços.

### `./lab/chain-up.sh`

**O que faz:** sobe a rede Ethereum multi-nó (PoS) com Kurtosis, conforme
[lab/network.yaml](../lab/network.yaml), e grava RPC/Beacon/chain id em `chain.env`.
**Precisa de:** Docker e o Kurtosis CLI no `PATH`.
**Esperar:** ~3 min na primeira vez (baixa imagens); depois, poucos segundos. Ao fim imprime
o RPC (`:32003`), a Beacon API (`:33001`) e o Dora (`:36000`).
**Entender a rede:** [KURTOSIS.md](KURTOSIS.md).

### `./lab/chain-down.sh`

**O que faz:** derruba e **remove** a rede (`kurtosis enclave rm`). A cadeia e os contratos somem.
Prefira `manage.sh stop rede`, que também limpa os endereços de deploy antigos.

### `./lab/lab.sh`

**O que faz:** o fluxo "da palestra". Confere a rede, abre túnel HTTPS opcional para o
celular, mostra os dados da rede para o MetaMask, pergunta o endereço da **sua wallet**,
faz o deploy e a financia (**50 ETH + 10.000 WETH + 10.000 XMR**), e deixa um menu no ar
até `Ctrl+C` (a rede continua).
**Variável:** `NO_TUNNEL=1` (não abre túnel).

Menu do `lab.sh`:

| Opção | O que faz |
|---|---|
| 1 | Lista as wallets com saldo de ETH, WETH e XMR |
| 2 | Cria moeda (ETH, WETH ou XMR) para uma wallet |
| 3 | Transfere entre wallets |
| 4 | Queima tokens (WETH/XMR) |
| 5 | Status da rede: bloco, slot, proponente, finalização |
| 6 | Mostra mnemônica e chaves das contas do laboratório (para importar no MetaMask) |
| 7 | Sai (encerra o menu e o túnel; a rede continua) |

As transações são assinadas pelas contas do laboratório. A **sua** wallet recebe saldo mas
só assina pelo MetaMask.

### `./lab/fund-wallet.sh`

**O que faz:** transfere ETH da conta #0 (1 milhão de ETH) para qualquer endereço, sem refazer o deploy.

```bash
./lab/fund-wallet.sh 0xSeuEndereco 100     # +100 ETH (padrão: 25)
```

---

## B. Observar

### `./lab/dashboard.sh`

**O que faz:** painel web em `http://127.0.0.1:8787`. Mostra blocos, gás,
todas as transações decodificadas, estado do protocolo (pool, mercados, vaults), consenso
real (slots, épocas, validadores via Beacon API) e **alertas de ataque** por heurística.
Também é interativo: abas **Pools** (40 pools, até 200 bots, clique na pool para ver todas as transações dela) e **Ataques** (tesouraria, reentrância e 4 a 12, com MetaMask ou carteira gerada; envia tx com as contas da mnemônica pública). Escuta só em 127.0.0.1, e só aceita requisições com Host/Origin locais. `DASH_PORT` muda a porta. Precisa de Node.js 20+ (instala o `viem` na primeira vez).

- **Aba Mempool:** transações pendentes ordenadas por gorjeta, com tipo, gas price, idade;
  swaps destacados e marcação de front-run/back-run (aproximação).
- **Alertas:** sanduíche, reentrância (3+ saques do mesmo contrato numa tx), liquidação, flash
  loan + manipulação, saque total da tesouraria por quem não a criou, isca `claimReward()`, doação direta a vault.
  São heurísticas para demonstração, não um IDS.
- O `demo.sh` e a loja também enviam marcações ao painel.

### `./lab/chaos.sh`

**O que faz:** testes de resiliência, só na enclave `lab-chain`.

```bash
./lab/chaos.sh status                          # bloco, slot, épocas justificada/finalizada
./lab/chaos.sh stop-node el-2-geth-lighthouse  # derruba um nó (veja os nomes: kurtosis enclave inspect lab-chain)
./lab/chaos.sh start-node el-2-geth-lighthouse # religa
./lab/chaos.sh mempool-spam 100                # 100 txs de 1 wei entre contas do lab
./lab/chaos.sh verify-node <serviço>           # confere que o serviço existe e está RUNNING
./lab/chaos.sh verify-progress                 # confere que o bloco avança em até ~60 s (cadeia não parou)
```

**Esperar:** com 1 de 3 nós parado a rede segue e finaliza; com 2 parados a **finalização congela**.
O nó 1 não pode ser parado (é o ponto de acesso de scripts e painel).

---

## C. Atacar e provar

### `forge test` (sem rede)

**O que faz:** roda os testes em memória. Cada ataque tem um teste que **prova o exploit** na
versão vulnerável e **prova que ele falha** na corrigida. Não precisa de rede nem de Docker.

```bash
forge test --no-match-path "test/fork/*" -vvvv            # todos (o teste de fork exige RPC externo)
forge test --match-contract UnprotectedTreasuryTest -vvvv # um só
```

`-vvvv` mostra o trace completo (cada chamada, evento e revert). Lista de testes: [TESTES-E-PROTOCOLO.md](TESTES-E-PROTOCOLO.md).

### `./lab/wallet-lab.sh`

**O que faz:** página em `http://127.0.0.1:8788` para atacar os contratos **com a sua wallet do
MetaMask**: conecta, adiciona a rede, faz `mint` de tokens e dispara o ataque 1. O servidor só
entrega endereços; quem assina é o MetaMask. Precisa de rede e deploy. `WALLET_PORT` muda a porta.
Passo a passo: [WALLET.md](WALLET.md).

### `./lab/menu.sh`

**O que faz:** ponto de entrada único dos **cenários** (`lab/scenarios/*.json`), por segmento:
`contracts`, `defi`, `network`, `shop`. Para cada um: **atacar**, **corrigir**, **retestar**,
**ciclo completo** (resumo PASS/FAIL) e **execução ao vivo**.

```bash
./lab/menu.sh                          # interativo (Ctrl+D sai)
./lab/menu.sh --list                   # id, segmento, título
./lab/menu.sh --run reentrancia full   # passos: attack | fix | verify | full | live
```

Cenários forge rodam offline. Os de `network` (`needs_network`) exigem a rede e o menu recusa se ela não responder.
Código de saída: 0 = ok, 1 = falhou, 2 = uso/rede indisponível.

Ids disponíveis: `controle_acesso`, `tx_origin`, `reentrancia`, `reentrancia_readonly`,
`overflow_unchecked`, `proxy_nao_inicializado`, `replay_assinatura`, `flashloan_oraculo`,
`minilend_oraculo`, `liquidacao_abusiva`, `sanduiche`, `inflacao_vault`, `governanca_flashloan`,
`no_parado`, `mempool_spam`, `loja_preco_cliente`, `loja_idor`, `loja_pagamento`, `loja_xss`.

### `./lab/demo.sh`

**O que faz:** demonstração **ao vivo na chain** (o saldo muda de verdade). Ataques 1 a 4 (reentrância,
`tx.origin`, controle de acesso, flash loan + oráculo), cada um com três passos independentes:

| Passo | O que faz |
|---|---|
| 1. Preparar vítima | Você escolhe uma conta do laboratório e quantos ETH; ela implanta e financia um contrato vulnerável novo |
| 2. Atacar | Ataca o alvo atual (conta #1 é o atacante) e mostra saldos antes e depois |
| 3. Corrigir | Contratos são imutáveis: implanta a versão corrigida e **migra** os fundos. Ataque de novo e veja falhar |

Se atacar **antes** de corrigir, a migração mostra o "tarde demais": o dinheiro já saiu.
Rode num segundo terminal, com a rede e o deploy prontos. A opção 5 do menu reimplanta os
contratos (endereços novos; fundos perdidos continuam perdidos).

| Ataque | Vulnerável | Corrigido |
|---|---|---|
| Reentrância | cofre com 3 ETH vai a 0; atacante sai com 4 ETH (entrou com 1) | atacante só recupera o 1 ETH; cofre segue com 3 |
| `tx.origin` | a dona chama a isca e a carteira esvazia | reverte com `nao autorizado` |
| Sem controle de acesso | qualquer um chama `withdrawAll()` e leva tudo | reverte com `onlyOwner` |
| Flash loan + oráculo | pool vai de 50.000 a 26.000 WETH; atacante lucra 4.000 WETH sem capital | reverte com `sem fundos para quitar o flash loan` |

### `./lab/mev.sh`

**O que faz:** **sanduíche real** no mempool. Um *searcher* (conta #1) vê a troca da vítima
(conta #3) pendente e envia um front-run (gorjeta maior) e um back-run (gorjeta menor); o
produtor do bloco ordena por gorjeta e o sanduíche se forma.

```bash
./lab/mev.sh                 # vítima no roteador VULNERÁVEL: perde ~30 %, atacante lucra
ROUTER=fixed ./lab/mev.sh    # vítima no roteador CORRIGIDO: a troca reverte, atacante perde taxas
```

Variáveis: `VICTIM_AMOUNT` (10000), `EVE_MULT` (4). Acompanhe ao vivo no painel. Referência: vítima
recebe ~30 % menos e o atacante lucra ~2.885 WETH; no corrigido o atacante perde ~201 WETH em taxas.
Se as 3 transações não caírem no mesmo bloco, o relatório diz "dividido" e o resultado varia.

### `./lab/campaign.sh`

**O que faz:** roda **todos os 8 ataques** do catálogo contra a suíte vulnerável e depois contra a
protegida, e mostra o estrago em números. É **simulação em memória** (`forge script`): não toca
em rede nenhuma e funciona com o lab desligado.

```bash
./lab/campaign.sh                           # escalas 1x, 10x e 100x
SCALES="1 50" ETH_USD=2500 ./lab/campaign.sh
```

`SCALES` multiplica TVL e capital do atacante; `ETH_USD` e `TKN_USD` são preços **nocionais**
(só dão escala). Perda = lucro líquido do atacante; na suíte protegida o esperado é **zero**.
Saída no terminal e em `reports/campaign-<data>.md` e `.json`.

---

## D. Dar vida à chain

### `./lab/bots.sh`

**O que faz:** bots autônomos (contas do laboratório a partir da #10) que, aleatoriamente,
transferem ETH e tokens, trocam na pool, adicionam/removem liquidez, emprestam e tomam
emprestado no MiniLend e usam os vaults. Assim o TVL e o movimento ficam realistas.

```bash
./lab/bots.sh                                 # 10 bots, ~1 ação a cada 2 s cada
BOTS=5 ./lab/bots.sh                          # menos bots (máximo 10)
SEED=42 INTERVAL_MS=500 ./lab/bots.sh         # reproduzível e mais rápido
PROFILE=transfers ETH_MAX=0.5 ./lab/bots.sh   # só transferências de ETH/token
```

Variáveis: `BOTS`, `INTERVAL_MS`, `SEED`, `QUIET=1`, `PROFILE=transfers`, `ETH_MIN`/`ETH_MAX`
(0.01/2), `TOKEN_MIN`/`TOKEN_MAX` (1/500), `SHOP_URL` (bots também compram na loja).
A cada 15 s mostra bloco, txs ok/falhas, ações por tipo, reservas e a matriz de fluxo origem→destino.
`Ctrl+C` encerra; se a rede reiniciar, esperam e tentam de novo.

---

## E. Loja didática (`shop/`)

Delivery **fictício** em 127.0.0.1 com 4 falhas web plantadas (preço vindo do cliente, IDOR,
pagamento on-chain não conferido, XSS refletido), em dois modos escolhidos no seletor da página (`:3001`).
Sobe pelo `manage.sh` (`loja`). Provas antes/depois e detalhes:
[shop/README.md](../shop/README.md).

```bash
cd shop && npm ci && npx playwright install chromium   # uma vez
npm run e2e:all                                         # compra normal + 4 ataques + 4 bloqueios
SHOP_PAYMENT=mock npm run e2e:all                       # sem rede (pagamento simulado)
```

---

## F. Análise estática

```bash
pip install slither-analyzer --break-system-packages
slither src/vulnerable/      # achados nos contratos vulneráveis
slither src/fixed/           # os achados somem depois da correção
```

Alguns avisos sobre `transfer`/`transferFrom` sem checar o retorno são propositais nos mocks.
