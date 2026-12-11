# Laboratório de Segurança Blockchain / Smart Contracts / DeFi

Ambiente local, auto-contido, para uma palestra sobre auditoria de segurança
em blockchain, smart contracts e protocolos DeFi. Roda uma rede Ethereum local
de verdade (PoS, vários nós, validadores e mempool, via Kurtosis), com contratos **vulneráveis** pareados com suas versões
**corrigidas**, exploits em Foundry que provam o ataque e provam a correção,
e um passo a passo para conectar a wallet real do seu celular (com saldo
fake) à rede local.

⚠️ **Tudo aqui roda numa rede isolada (chain id 3151908), sem valor real.** As
chaves privadas usadas (contas da mnemônica padrão do Foundry) são públicas e conhecidas —
nunca as use em uma rede real, e nunca importe uma chave real nesta chain.

## Início rápido

```bash
forge install foundry-rs/forge-std --no-git                 # 1) dependências (uma vez)
forge install OpenZeppelin/openzeppelin-contracts --no-git
./lab/chain-up.sh                                           # 2) sobe a rede (Docker + Kurtosis, ~3 min)
./lab/lab.sh                                                # 3) terminal 1: deploy, menu
./lab/demo.sh                                               # 4) terminal 2: demonstrações dos ataques
```

**Gerenciador único (`./lab/manage.sh`)**: liga e desliga cada peça (rede, deploy, painel,
bots, bots só de transferências, loja vulnerável e loja corrigida) em segundo plano, com
estado, PID e log de cada uma. `./lab/manage.sh up` sobe tudo, `down` derruba tudo e **remove**
a rede, e a opção `a` do menu abre os cenários de ataque/teste (`lab/menu.sh`). Também aceita
`status`, `start|stop <serviço>` e `logs <serviço>`.

Só os testes, sem subir a rede: `forge test --no-match-path "test/fork/*" -vvvv`.

## Documentação

| Documento | Para quê |
|---|---|
| [docs/COMO-OS-ATAQUES-FUNCIONAM.md](docs/COMO-OS-ATAQUES-FUNCIONAM.md) | Guia didático: analogias, passo a passo de cada ataque, casos reais e outros exemplos |
| [docs/CATALOGO-DE-ATAQUES.md](docs/CATALOGO-DE-ATAQUES.md) | Ataques possíveis em Smart Contracts, Protocolos DeFi e na blockchain, com defesas e status no lab |
| [docs/REDE-REAL.md](docs/REDE-REAL.md) | Rodar tudo numa rede Ethereum multi-node (PoS) com Kurtosis: validadores reais, mempool e sanduíche de verdade |
| [docs/KURTOSIS.md](docs/KURTOSIS.md) | Guia aprofundado do Kurtosis: arquitetura, cada contêiner (EL, CL, validadores, Dora), portas, diagramas e solução de problemas |
| [docs/PLANO.md](docs/PLANO.md) | Roadmap: protocolo swap/empréstimo, bots, carteiras do laboratório, campanha antes/depois |
| [SECURITY.md](SECURITY.md) | Escopo e regras do repositório |

Índice rápido das áreas mais recentes (detalhes nas seções indicadas):

| Área | Comando | Onde ler |
|---|---|---|
| Menu de cenários (ataque, correção, reteste) | `./lab/menu.sh` | [Menu unificado](#menu-unificado-labmenush) |
| Loja didática com falhas web | `cd shop && npm start` | [Loja didática](#loja-didática-shop) |
| Resiliência na enclave (nó parado, spam de mempool) | `./lab/chaos.sh status` | [Testes de resiliência](docs/REDE-REAL.md#testes-de-resiliência-labchaossh) |
| Mempool no painel (pendentes, front/back-run) | `./lab/dashboard.sh` | [Painel ao vivo](#painel-ao-vivo-labdashboardsh) |
| Roadmap e status de cada fase | - | [docs/PLANO.md](docs/PLANO.md) |

## Sumário

- [Início rápido](#início-rápido)
- [Documentação](#documentação)
- [Arquitetura](#arquitetura)
- [Pré-requisitos](#pré-requisitos)
- [1. Subir o laboratório (um único comando)](#1-subir-o-laboratório-um-único-comando)
- [2. Conectar a wallet](#2-conectar-a-wallet)
- [3. Rodar os exploits (provar vulnerabilidade → corrigir → provar correção)](#3-rodar-os-exploits)
- [4. Análise estática (Slither)](#4-análise-estática-slither)
- [5. Fork de mainnet com hack histórico real](#5-fork-de-mainnet-com-hack-histórico-real)
- [6. Protocolo de exemplo: MiniSwap + MiniLend + vaults](#6-protocolo-de-exemplo-miniswap--minilend--vaults)
- [Catálogo de vulnerabilidades do laboratório](#catálogo-de-vulnerabilidades-do-laboratório)
- [Roteiro sugerido da palestra](#roteiro-sugerido-da-palestra)
- [Qualidade e segurança (CI)](#qualidade-e-segurança-ci)
- [Troubleshooting](#troubleshooting)

## Arquitetura

```
Kurtosis (rede Ethereum local: 3 nós EL + 3 CL, 384 validadores, PoS)
  │   RPC http://127.0.0.1:32003 · Beacon :33001 · Dora (explorador) :36000
  │
  ├─ Deploy.s.sol  ──────────────▶  contratos vulneráveis + corrigidos + mocks
  │                                 (deployados via forge script)
  │
  ├─ ngrok / cloudflared  ────────▶  expõe o RPC local em HTTPS
  │                                       │
  │                                       ▼
  │                              MetaMask Mobile (wallet real do celular,
  │                              adicionada como rede custom, saldo
  │                              "fake" via deploy / mint)
  │
  ├─ lab/demo.sh (outro terminal) ▶  preparar vítima → atacar → corrigir,
  │                                  com a wallet que você escolher
  │
  ├─ lab/mev.sh · lab/bots.sh · lab/dashboard.sh
  │                               ▶  sanduíche real no mempool, atividade
  │                                  aleatória e painel com consenso real
  │
  └─ forge test (Foundry)  ──────▶  testes de exploit: provam o ataque no
                                     contrato vulnerável e provam que o
                                     mesmo ataque falha no contrato corrigido
```

## Pré-requisitos

- [Foundry](https://getfoundry.sh/) (`forge`, `cast`) — já usado para montar este repo.
- Docker e o [Kurtosis CLI](https://docs.kurtosis.com/install) (basta o binário no `PATH`) para a rede local.
- Um celular com MetaMask Mobile (ou Rainbow / Trust Wallet) instalado.
- `ngrok` ou `cloudflared` (para expor o RPC local à internet), **ou**
  celular e notebook na mesma rede Wi-Fi.
- (Opcional) [Slither](https://github.com/crytic/slither) para análise estática.
- (Opcional, só para a seção 5) uma URL de RPC de arquivo de mainnet
  (Alchemy/Infura/QuickNode — o tier gratuito já serve).

## 1. Subir o laboratório

```bash
./lab/chain-up.sh     # 1x: sobe a rede (~3 min na primeira vez) e grava RPC/Beacon/chain id
./lab/lab.sh          # deploy + menu
```

O `chain-up.sh` sobe a rede definida em [lab/network.yaml](lab/network.yaml) (portas fixas,
blocos a cada 3 s, 20 contas públicas com 1 milhão de ETH) e imprime o RPC, a Beacon API e o
Dora. Detalhes, diferenças em relação a um dev node e limitações: [docs/REDE-REAL.md](docs/REDE-REAL.md).

O `lab.sh` faz em sequência e deixa o menu no ar até você dar `Ctrl+C`:

1. Confere que a rede responde (`http://127.0.0.1:32003`, chain id `3151908`).
2. Abre um túnel HTTPS (`cloudflared` ou `ngrok`, se instalado) para o celular.
3. Mostra os dados para cadastrar a rede no MetaMask (nome, URL RPC, chain id,
   símbolo).
4. Pede o endereço da sua wallet (valida o formato `0x` + 40 hex).
5. Faz o deploy de todos os contratos (vulneráveis + corrigidos + mocks) e
   financia a wallet com 50 ETH + 10.000 de cada token mock (LTA/LTB).

Opção: `NO_TUNNEL=1` (sem túnel). Os endereços dos contratos ficam em
`broadcast/Deploy.s.sol/3151908/run-latest.json`. Para derrubar a rede:
`./lab/chain-down.sh`.

### Menu interativo

Depois do deploy o script mostra a lista de wallets (a sua é a número 1, as
contas do laboratório vêm em seguida) e abre um menu:

| Opção | O que faz |
|---|---|
| 1 | Lista as wallets com saldo de ETH, LTA e LTB |
| 2 | Cria moeda: escolha ETH, LTA ou LTB, o número da wallet e a quantidade |
| 3 | Transfere entre wallets: escolha a moeda, o número de origem, o de destino e a quantidade |
| 4 | Queima tokens (LTA/LTB) de uma wallet |
| 5 | Status da rede: bloco, slot, proponente e finalização |
| 6 | Mostra mnemônica e chaves das contas do laboratório, para importar no MetaMask |
| 7 | Sai e encerra o menu e o túnel (a rede continua no ar) |

As transações são assinadas com as chaves das contas do laboratório (derivadas na
hora da mnemônica pública do Foundry). A **sua** wallet do MetaMask recebe saldo, mas
não assina pelo terminal: para movimentá-la, faça a transação no próprio MetaMask ou
importe uma chave do laboratório nele (opção 6).

Para dar mais ETH depois, sem reimplantar nada:

```bash
./lab/fund-wallet.sh 0xSeuEndereco 100   # +100 ETH
```

## 2. Conectar a wallet

1. No MetaMask (navegador ou celular): **Adicionar rede → manualmente**, com os
   dados que o `lab.sh` imprimiu:
   - Nome da rede: `Lab Local`
   - URL do RPC: `http://127.0.0.1:32003` no notebook, ou a URL do túnel no celular
   - Chain ID: `3151908`
   - Símbolo da moeda: `ETH`
2. Troque para essa rede. O saldo de 50 ETH deve aparecer.
3. Para ver os tokens mock (LTA/LTB): **Importar token** → cole o endereço
   do `TokenA`/`TokenB` impresso no deploy.

Para o celular, use o túnel (`cloudflared`/`ngrok`): as portas da rede ficam publicadas no
notebook, então não há acesso direto pela LAN.

### Usar também as contas do laboratório no MetaMask

Além da sua wallet, dá para operar **qualquer conta do laboratório** pelo próprio
MetaMask:

1. No menu do `lab.sh`, escolha a opção **6** e informe o número da conta
   (ou Enter para as de 0 a 9). O script mostra o endereço e a chave privada,
   derivados na hora da mnemônica padrão do Foundry.
2. No MetaMask: ícone da conta → **Adicionar conta → Importar conta** → cole a
   chave privada. Alternativa: importar a **mnemônica inteira** como uma nova
   carteira, que traz todas as contas de uma vez.

São chaves **públicas** (qualquer pessoa as conhece): use só nesta chain local
e nunca importe essa mnemônica para uma carteira com saldo real. O número de
contas é 20 (as financiadas em `lab/network.yaml`); os bots usam as de número 10 em diante.


## 3. Rodar os exploits

Cada vulnerabilidade tem um teste Foundry que (a) **prova o exploit**
funcionando contra o contrato vulnerável e (b) **prova que o mesmo exploit
falha** contra a versão corrigida. Rode com `-vvvv` para ver o trace completo
(ótimo para projetar durante a palestra):

```bash
# Todos de uma vez
forge test --no-match-path "test/fork/*" -vvvv

# Um de cada vez, para a demo ao vivo
forge test --match-contract ReentrancyTest -vvvv
forge test --match-contract TxOriginPhishingTest -vvvv
forge test --match-contract UnprotectedTreasuryTest -vvvv
forge test --match-contract FlashLoanOracleManipulationTest -vvvv
```

### Demonstrações ao vivo na chain local (`lab/demo.sh`)

Os testes acima rodam numa EVM em memória. Para a plateia ver o **saldo
mudando no MetaMask**, use o `demo.sh` num **segundo terminal**, com o
`./lab/lab.sh` já no ar:

```bash
./lab/demo.sh        # PORT= e CHAIN_ID= se mudou no lab.sh
```

Escolha o ataque (1 a 4) e use o submenu, com três passos **independentes**:

| Passo | O que faz |
|---|---|
| 1. Preparar vítima | Você escolhe a **wallet** (uma conta do laboratório, pois só elas assinam pelo terminal) e quantos ETH colocar. Ela implanta e financia um contrato **vulnerável novo**, então o dinheiro em risco é o dela. |
| 2. Atacar | Ataca o alvo atual (conta #1 como atacante) e mostra saldos antes e depois. |
| 3. Corrigir | Contratos são imutáveis, então corrigir é **implantar a versão corrigida e migrar os fundos**. O alvo passa a ser o contrato novo; ataque de novo e veja falhar. |

Sem preparar nada, o alvo é o contrato vulnerável do `lab.sh` (dono = conta
#0). O flash loan não tem wallet vítima: o alvo é o pool do protocolo, e
"corrigir" troca para o pool com oráculo externo. Se você atacar **antes** de
corrigir, a migração mostra o "tarde demais": o dinheiro já saiu.
A opção 5 do menu reimplanta os contratos do laboratório (não existe reversão de estado numa rede de
verdade): endereços novos, e fundos já perdidos continuam perdidos.

Roteiro sugerido (cada passo é um comando do submenu): preparar vítima → atacar
(saldo cai) → corrigir → atacar de novo (reverte).

| Ataque | Atacando o vulnerável | Atacando o corrigido |
|---|---|---|
| Reentrância | cofre com 3 ETH vai a 0; atacante sai com 4 ETH (entrou com 1) | tx confirma, mas o atacante só recupera o 1 ETH dele; cofre segue com 3 ETH |
| `tx.origin` / phishing | a dona chama a isca e a carteira é esvaziada | reverte com `nao autorizado` |
| Sem controle de acesso | qualquer um chama `withdrawAll()` e leva tudo | reverte com `onlyOwner` |
| Flash loan + oráculo | pool vai de 50.000 a 26.000 LTA; atacante, sem capital, lucra 4.000 LTA | reverte com `sem fundos para quitar o flash loan` |

Se o MetaMask reclamar de nonce depois de restaurar: Configurações → Avançado
→ **Limpar dados da aba de atividade**.

## 4. Análise estática (Slither)

```bash
pip install slither-analyzer --break-system-packages
slither src/vulnerable/
```

Rode também contra `src/fixed/` para mostrar ao vivo como os achados somem
depois da correção (alguns warnings estilísticos do Forge/Slither sobre
retorno de `transfer`/`transferFrom` não checado são propositais nos mocks
didáticos — vale comentar isso se aparecer na tela).

## 5. Fork de mainnet com hack histórico real

Veja `test/fork/HistoricalHack.t.sol` — é um template comentado para
reproduzir, contra um fork real do mainnet, um hack DeFi histórico (sugestões
no próprio arquivo: Harvest Finance, bZx/Fulcrum, Cream Finance). **Isso não
roda neste ambiente de geração do repo** (sem saída de rede para RPCs
externos) — rode na sua máquina, com uma chave de RPC de arquivo:

```bash
export MAINNET_RPC_URL="https://eth-mainnet.g.alchemy.com/v2/SUA_CHAVE"
forge test --match-contract HistoricalHackTest -vvvv
```

Preencha as constantes `FORK_BLOCK`, `VULNERABLE_PROTOCOL` e
`TOKEN_OF_INTEREST` no arquivo depois de confirmar os valores reais no
Etherscan/post-mortem do hack escolhido.

## 6. Protocolo de exemplo: MiniSwap + MiniLend + vaults

Um mini-protocolo DeFi, no estilo Uniswap + Compound, como **alvo de
auditoria**. O `lab.sh` o implanta junto com o resto (`script/DeployProtocol.s.sol`).

| Peça | Arquivo | O que é |
|---|---|---|
| Par de liquidez | `src/protocol/MiniSwapPair.sol` | Produto constante `x*y=k`, taxa 0,3 %, token LP, preço acumulado (TWAP) |
| Fábrica | `src/protocol/MiniSwapFactory.sol` | Cria um par por combinação de tokens |
| Roteadores | `src/protocol/MiniSwapRouter.sol` | **Corrigido** (confere `amountOutMin` e `deadline`) e **Vulnerável** (ignora os dois) |
| Fontes de preço | `src/protocol/PriceSources.sol` | **Spot** (vulnerável) e **TWAP** (corrigida) |
| Empréstimo | `src/protocol/MiniLend.sol` | Provedores, colateral, juros por bloco, liquidação com bônus. Versão vulnerável = preço spot + liquida 100 %; corrigida = TWAP + liquida no máximo 50 % |
| Vaults | `src/protocol/MiniVault.sol` | ERC-4626 simplificado: **Vulnerável** (cotas inflaveis por doação) e **Corrigido** (cotas virtuais) |

Ataques cobertos por testes em `test/protocol/` (cada um: funciona no
vulnerável, falha no corrigido):

```bash
forge test --match-contract SandwichAttackTest -vvvv      # sanduíche / front-running
forge test --match-contract MiniLendOracleTest -vvvv      # flash loan + oráculo spot, liquidação abusiva
forge test --match-contract VaultInflationTest -vvvv      # inflação do primeiro depositor
forge test --match-contract MiniSwapTest -vvv             # funcionamento + fuzz do invariante k
```

Números medidos nos testes (pool 100.000/100.000, preço 1:1): o sanduíche faz a
vítima receber ~4.752 em vez de ~9.066 e rende ~4.805 ao atacante; o flash loan
contra o MiniLend de preço spot rende ~49.550 LTA sem capital próprio e deixa o
mercado com dívida podre; contra o TWAP reverte.

### Loja didática (`shop/`)

Delivery **fictício** em `127.0.0.1`, com 4 falhas web planejadas (preço vindo do cliente, IDOR, pagamento em LTA não conferido, XSS refletido) em duas variantes (`vulnerable`/`fixed`) e provas Playwright antes/depois (`npm run e2e`, `e2e:attack`, `e2e:fixed`). Os cenários `loja_*` aparecem no `./lab/menu.sh`; os bots podem comprar nela (`SHOP_URL`). Detalhes em [shop/README.md](shop/README.md).

### Chain "viva": bots autônomos (`lab/bots.sh`)

Num **terceiro terminal**, com o `lab.sh` no ar, os bots dão vida à chain:
cada bot é uma wallet (contas do laboratório a partir da #10) que, de forma aleatória,
**transfere ETH e tokens para outros bots, troca na pool, adiciona/remove
liquidez, fornece e toma emprestado no MiniLend e usa os vaults**, além de manter
o TWAP atualizado. Assim o TVL e o movimento são realistas para as demos e para
a campanha de ataques.

```bash
./lab/bots.sh                                  # 10 bots, ~1 ação a cada 2 s cada
BOTS=5 ./lab/bots.sh                           # menos bots (máximo 10: a rede financia 20 contas)
SEED=42 INTERVAL_MS=500 ./lab/bots.sh          # reproduzível e mais rápido
PROFILE=transfers ETH_MAX=0.5 ./lab/bots.sh   # só transferências de ETH/token entre wallets
```

Variáveis: `BOTS` (10), `INTERVAL_MS` (2000), `SEED`, `QUIET=1` (só o resumo
periódico). A cada 15 s imprime bloco atual, transações ok e
com falha, ações por tipo, reservas da pool e caixa/empréstimos dos mercados.
`PROFILE=transfers` gera só transferências de ETH e tokens (sem swaps, empréstimos
nem vaults); os valores saem de `ETH_MIN`/`ETH_MAX` (0.01/2 ETH) e
`TOKEN_MIN`/`TOKEN_MAX` (1/500), e o ritmo de `INTERVAL_MS`. O resumo inclui a
matriz de fluxo origem→destino (linha = quem enviou, coluna = quem recebeu;
células `txs/ETH`).

> **PoS não minera.** Não há mineração nem hashrate: a cada slot (12 s) um
> validador é sorteado para **propor** o bloco, e os demais o atestam. O
> equivalente da "mineração" é a proposição de blocos, e o painel mostra o
> `proposer` de cada bloco.

`Ctrl+C` encerra. Se a rede reiniciar, os bots esperam e tentam de novo. A
primeira execução instala o `viem` (`npm ci`); precisa de Node.js 20+.

## Sanduíche (MEV) real (`lab/mev.sh`)

Um *searcher* observa o mempool público e faz front-run e back-run numa troca da vítima.
Compare o roteador vulnerável com o corrigido:

```bash
./lab/mev.sh                 # vítima no roteador VULNERÁVEL (perde ~30 %, atacante lucra)
ROUTER=fixed ./lab/mev.sh    # vítima no roteador CORRIGIDO (a troca reverte, atacante perde taxas)
```

Detalhes e resultados de referência em [docs/REDE-REAL.md](docs/REDE-REAL.md).

## Menu unificado (`lab/menu.sh`)

Um ponto de entrada para os cenários de `lab/scenarios/*.json`, agrupados por segmento
(`contracts`, `defi`, `network`, `shop`). Para cada cenário: atacar, corrigir, retestar,
ciclo completo (resumo PASS/FAIL) e execução ao vivo; mais atalhos para campaign, mev, bots,
dashboard e `chaos.sh status`. Cenários forge rodam offline; os de `network`
(`needs_network: true`) exigem a rede e o menu recusa se ela não responder.

```bash
./lab/menu.sh                        # interativo (Ctrl+D sai)
./lab/menu.sh --list                 # id, segmento, título
./lab/menu.sh --run reentrancia full # passos: attack | fix | verify | full | live
```

## Painel ao vivo (`lab/dashboard.sh`)

Painel web **somente leitura** para acompanhar a chain local. Em outro terminal,
com o `./lab/lab.sh` no ar:

```bash
./lab/dashboard.sh        # abre em http://127.0.0.1:8787
```

Mostra, em tempo real: blocos (mineração, uso de gás, tempo médio), todas as
transações decodificadas (swaps, liquidez, empréstimos, vaults, transferências,
reverts), estado do nó, reservas da pool, caixa/dívida dos mercados, vaults e o
último relatório da campanha.

- **Mempool** (aba "Mempool"): a cada ~1 s lê `txpool_content` (geth; sem ele, o bloco
  `pending`) e mostra as transações pendentes ordenadas por gorjeta, com tipo decodificado,
  gas price/max fee, gorjeta e idade; swaps ficam destacados. Reaproveita a heurística de
  sanduíche para marcar front-run/back-run pendentes em volta de uma vítima (ordem estimada
  por gorjeta, aproximação). Evento SSE `mempool`, também enviado no `hello`.

- **Alertas de ataque** por heurística de padrão de transação: sanduíche (mesmo
  endereço compra e vende em volta da troca de outro, no mesmo bloco),
  reentrância (3+ saques do mesmo contrato numa tx), liquidação, flash loan +
  manipulação (swap e empréstimo numa tx de contrato não catalogado), saque total
  da tesouraria por quem não a criou, isca `claimReward()` e doação direta a vault.
  São heurísticas para a demonstração, não um IDS de produção.
- O `./lab/demo.sh` também marca no painel quando um ataque ou uma correção começa.
- **Validadores reais:** o painel lê a Beacon API e mostra slots, épocas, proponente,
  atestações, validadores ativos e finalização (etiqueta `REAL`).
- Escuta só em `127.0.0.1`; `DASH_PORT` muda a porta. Na primeira execução instala
  o `viem` (precisa de Node.js 20+).

## Campanha antes/depois (`lab/campaign.sh`)

Roda **todos os 8 ataques** do catálogo contra a suíte vulnerável e depois
contra a protegida, e mostra o estrago em números:

```bash
./lab/campaign.sh                      # escalas 1x, 10x e 100x
SCALES="1 50" ETH_USD=2500 ./lab/campaign.sh
```

- É uma **simulação em memória** (`forge script`, sem enviar transações): não
  mexe em nenhuma rede, e funciona mesmo com o lab desligado.
- `SCALES` multiplica o TVL e o capital do atacante; mostra como o mesmo bug
  rende mais com mais dinheiro exposto.
- Os valores em USD são **nocionais** (`ETH_USD`, `TKN_USD`): dão escala, não
  são cotações.
- Perda = lucro líquido do atacante (o que saiu das vítimas, menos o que ele
  gastou). Na suíte protegida o esperado é **zero**; qualquer valor acima é um
  achado.
- Saída no terminal e em `reports/campaign-<data>.md` e `.json` (pasta ignorada
  pelo git). O relatório traz também uma tabela de hacks reais (valores
  aproximados, conferir a fonte) para comparação.

## Catálogo de vulnerabilidades do laboratório

| # | Vulnerabilidade | Vulnerável | Corrigido | Exploit/teste |
|---|---|---|---|---|
| 1 | Reentrância | `src/vulnerable/ReentrancyVault.sol` | `src/fixed/ReentrancyVaultFixed.sol` | `test/exploits/Reentrancy.t.sol` |
| 2 | `tx.origin` para autenticação (phishing) | `src/vulnerable/TxOriginWallet.sol` | `src/fixed/TxOriginWalletFixed.sol` | `test/exploits/TxOriginPhishing.t.sol` |
| 3 | Controle de acesso ausente | `src/vulnerable/UnprotectedTreasury.sol` | `src/fixed/UnprotectedTreasuryFixed.sol` | `test/exploits/UnprotectedTreasury.t.sol` |
| 4 | Manipulação de oráculo via flash loan | `src/vulnerable/LendingPoolVulnerable.sol` | `src/fixed/LendingPoolFixed.sol` | `test/exploits/FlashLoanOracleManipulation.t.sol` |
| 5 | Sanduíche / sem proteção de slippage | `MiniSwapRouterVulnerable` | `MiniSwapRouter` | `test/protocol/SandwichAttack.t.sol` |
| 6 | Oráculo spot no empréstimo (over-borrow) | `MiniLend` + `SpotPriceSource` | `MiniLend` + `TwapPriceSource` | `test/protocol/MiniLendOracle.t.sol` |
| 7 | Liquidação abusiva (preço manipulado) | `MiniLend` + `SpotPriceSource` | `MiniLend` + `TwapPriceSource` | `test/protocol/MiniLendOracle.t.sol` |
| 8 | Inflação do primeiro depositor (vault) | `MiniVaultVulnerable` | `MiniVaultFixed` | `test/protocol/VaultInflation.t.sol` |

Para cada um, o padrão de correção usado:

1. **Reentrância** → Checks-Effects-Interactions + `ReentrancyGuard` (OpenZeppelin).
2. **`tx.origin`** → trocar por `msg.sender`.
3. **Controle de acesso** → `Ownable`/`onlyOwner` (OpenZeppelin).
4. **Oráculo manipulável** → sair do spot price de uma única pool e usar uma
   fonte de preço externa e independente (em produção: Chainlink, TWAP
   agregado de múltiplas pools, com checagem de *staleness*).

## Roteiro sugerido da palestra

Pensado para público misto (pessoal de segurança + devs), ~45-60 min:

1. **Fundamentos (8-10 min)** — modelo de execução da EVM, determinismo,
   gas, por que "code is law" é perigoso, superfície de ataque de um
   contrato imutável.
2. **Princípios de segurança em blockchain (5-7 min)** — gestão de chaves,
   modelo de ameaças de consenso (51%, MEV), por que "não dá pra simplesmente
   dar patch" como em software tradicional.
3. **Demo ao vivo 1 — Reentrância (10 min)** — mostrar o cofre, a wallet do
   celular interagindo, rodar o exploit com `-vvvv` (ou a opção 1 do
   `./lab/demo.sh`), corrigir, rodar de novo e mostrar o revert.
4. **Demo ao vivo 2 — `tx.origin` / phishing (5 min)** — mostrar o vetor de
   engenharia social por trás do bug técnico.
5. **Segurança específica de DeFi (10 min)** — oráculos, flash loans,
   composability risk, governança/timelocks, rug pulls — fechar com a
   **demo 3: flash loan + manipulação de oráculo** (`FlashLoanOracleManipulationTest`).
6. **Metodologia de auditoria (5-7 min)** — análise estática (Slither) →
   fuzzing/invariantes (Foundry) → revisão manual → bug bounty.
7. **Fechamento (5-10 min, opcional)** — fork de mainnet reproduzindo um hack
   histórico real, puxando a wallet do celular pra interagir com o
   ambiente, se o tempo e a conexão de internet do local permitirem.

## Qualidade e segurança (CI)

Dois workflows em `.github/workflows/` rodam a cada push na `main` e em todo
pull request:

- `ci.yml`
  - `foundry`: `forge fmt --check`, `forge build` e `forge test`
    (o teste de fork é ignorado sem `MAINNET_RPC_URL`);
  - `shellcheck`: valida os scripts de `lab/`;
  - `slither`: análise estática de `src/fixed` e `src/mocks` (os contratos
    vulneráveis e os exploits ficam de fora de propósito). O relatório é
    publicado como artefato e **não bloqueia** o merge, pois ainda há achados
    a tratar, como `transfer` sem checar o retorno.
- `ci.yml`, job `lab-menu-shop`: `./lab/menu.sh --list` e a suíte offline da loja
  (`SHOP_PAYMENT=mock npm run e2e:all`, sem chain; o pagamento on-chain não entra na CI);
- `security.yml`: `gitleaks` procura segredos no histórico.

Para rodar localmente o mesmo que a CI: `forge fmt --check && forge build && forge test`.

## Troubleshooting

- **"rede nao encontrada" / "a rede nao responde"**: rode `./lab/chain-up.sh` (e confira que o Docker
  está ativo). Depois de derrubar e subir a rede, a cadeia recomeça no bloco 0 e o MetaMask pode
  pedir *Limpar dados da aba de atividade*. Mais em [docs/REDE-REAL.md](docs/REDE-REAL.md).
- **`forge build` falha baixando o compilador Solidity**: em redes
  restritas, `binaries.soliditylang.org` pode estar bloqueado. Baixe um
  binário estático do solc em
  `https://github.com/ethereum/solidity/releases` e aponte `foundry.toml`
  (`solc = "/caminho/para/o/binario"`, no lugar de `solc_version`) para ele — foi assim que este repo
  foi montado.
- **MetaMask não mostra saldo**: confirme a Chain ID (`3151908`), a URL do
  RPC (`http://127.0.0.1:32003` no notebook) e se a conta ativa é a que você
  informou ao script. Verifique o saldo real com
  `cast balance 0xSeuEndereco --ether --rpc-url http://127.0.0.1:32003`.
- **Saldo certo na rede, mas o MetaMask não atualiza**: blocos saem a cada 3 s; se a rede foi
  derrubada e subida de novo, a cadeia voltou ao bloco 0: use Configurações → Avançado →
  *Limpar dados da aba de atividade*.
- **Tokens LTA/LTB não aparecem**: use *Importar token* com os endereços
  `TokenA`/`TokenB` impressos no deploy.
- **`forge: comando não encontrado`**: instale com `foundryup` e adicione
  `~/.foundry/bin` ao `PATH`.
- **"Stack too deep" ao compilar o script de deploy**: já resolvido via
  `via_ir = true` no `foundry.toml` — se adicionar mais contratos ao script,
  pode precisar quebrá-lo em múltiplas funções.
