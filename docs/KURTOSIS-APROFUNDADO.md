# Kurtosis e a rede do laboratório: guia aprofundado

> **Primeira vez aqui?** Leia antes o [guia simples](KURTOSIS.md) (o que é o Kurtosis, o que
> sobe, o que é o Dora e onde ver cada coisa). Este documento é a referência técnica.

Este documento explica **o que é o Kurtosis**, **o que exatamente sobe quando você roda
`./lab/chain-up.sh`** (contêiner por contêiner), como as peças conversam entre si e como o
restante do laboratório (scripts, bots, painel, contratos) se pluga nessa rede.

> Os números (portas, memória, imagens, quantidade de contêineres) foram medidos numa rede
> real subida com o [lab/network.yaml](../lab/network.yaml) deste repositório, com Kurtosis
> 1.23.0. Versões "latest" das imagens (geth, lighthouse) mudam com o tempo; a estrutura
> não.

Para o passo a passo de uso (MetaMask, comandos) veja [REDE-REAL.md](REDE-REAL.md). Este
guia é o "por baixo do capô".

## Sumário

1. [Visão geral da arquitetura do projeto](#1-visão-geral-da-arquitetura-do-projeto)
2. [O que é o Kurtosis](#2-o-que-é-o-kurtosis)
3. [O pacote ethereum-package e o `network.yaml`](#3-o-pacote-ethereum-package-e-o-networkyaml)
4. [Os contêineres, um por um](#4-os-contêineres-um-por-um)
5. [Como os nós conversam: Engine API, JWT, p2p](#5-como-os-nós-conversam-engine-api-jwt-p2p)
6. [Ciclo de vida: o que acontece no `chain-up.sh`](#6-ciclo-de-vida-o-que-acontece-no-chain-upsh)
7. [Como um bloco nasce (slot a slot)](#7-como-um-bloco-nasce-slot-a-slot)
8. [Portas e redes](#8-portas-e-redes)
9. [Como o laboratório usa a rede](#9-como-o-laboratório-usa-a-rede)
10. [Consumo de recursos](#10-consumo-de-recursos)
11. [Comandos úteis do Kurtosis](#11-comandos-úteis-do-kurtosis)
12. [Solução de problemas](#12-solução-de-problemas)
13. [Limitações e decisões de projeto](#13-limitações-e-decisões-de-projeto)

---

## 1. Visão geral da arquitetura do projeto

O projeto é um laboratório de auditoria DeFi. Ele tem quatro camadas: a **rede**
(Kurtosis), os **contratos** (Solidity/Foundry), as **ferramentas** (scripts, bots,
painel) e o **usuário** (terminal e MetaMask).

```mermaid
flowchart TB
    subgraph USER["Usuário"]
        T["Terminal<br/>lab.sh / demo.sh / mev.sh"]
        MM["MetaMask<br/>(rede Lab Real, chain 3151908)"]
        BR["Navegador<br/>Painel :8787 e Dora :36000"]
    end

    subgraph TOOLS["Ferramentas do repositório"]
        LAB["lab/*.sh<br/>deploy, menu, demos, campanha"]
        BOTS["bots/index.js<br/>bots aleatórios (contas #10-#19)"]
        MEV["bots/mev.js<br/>searcher + vítima (contas #1 e #3)"]
        DASH["dashboard/server.js<br/>SSE + Beacon API"]
        LIB["lab/chain-lib.sh<br/>chain.env + chaves derivadas"]
    end

    subgraph CONTRACTS["Contratos (Foundry: src/, script/, test/)"]
        VULN["vulnerable/ + fixed/<br/>Reentrância, tx.origin, Treasury, Lending"]
        PROTO["protocol/<br/>MiniSwap, MiniLend, MiniVault"]
        EXP["exploits/<br/>atacantes"]
        MOCK["mocks/<br/>MockERC20, SimpleAMM, oráculo"]
    end

    subgraph KURT["Kurtosis (Docker)"]
        direction TB
        ENG["Engine + infraestrutura"]
        subgraph ENC["Enclave lab-chain"]
            EL["3 nós de execução<br/>geth, geth, reth"]
            CL["3 nós de consenso<br/>lighthouse x3"]
            VC["3 validator clients<br/>384 validadores"]
            DORA["Dora<br/>explorador"]
        end
    end

    T --> LAB
    LAB --> LIB
    BOTS --> LIB
    MEV --> LIB
    DASH --> LIB
    LAB -- "forge script (deploy)" --> CONTRACTS
    CONTRACTS -- "transações assinadas" --> EL
    LAB -- "cast send/call (RPC 32003)" --> EL
    BOTS -- "viem (RPC)" --> EL
    MEV -- "viem (RPC + mempool)" --> EL
    DASH -- "RPC (blocos/txs)" --> EL
    DASH -- "Beacon API :33001" --> CL
    MM -- "RPC 32003" --> EL
    BR --> DASH
    BR --> DORA
    ENG -. "cria e gerencia" .-> ENC
    EL <-- "Engine API + JWT" --> CL
    VC -- "atestações/propostas" --> CL
```

Em uma frase: **Kurtosis cria a blockchain; Foundry coloca os contratos nela; scripts,
bots e painel geram e observam atividade; MetaMask e o navegador são as janelas do
usuário.**

### Estrutura de diretórios

| Pasta | Conteúdo |
|---|---|
| `lab/` | `chain-up.sh`, `chain-down.sh`, `chain-lib.sh`, `network.yaml`, `lab.sh`, `demo.sh`, `bots.sh`, `dashboard.sh`, `mev.sh`, `campaign.sh`, `fund-wallet.sh` |
| `src/` | contratos: `vulnerable/`, `fixed/`, `exploits/`, `protocol/` (MiniSwap, MiniLend, vaults), `mocks/` |
| `script/` | `Deploy.s.sol`, `DeployProtocol.s.sol`, `Campaign.s.sol` |
| `test/` | testes Foundry (`exploits/`, `protocol/`, `fork/`) |
| `bots/` | `index.js` (atividade aleatória) e `mev.js` (sanduíche real) |
| `dashboard/` | `server.js` (backend) e `index.html` (painel) |
| `broadcast/` | saída do `forge script`: de onde os bots leem os endereços implantados |
| `docs/` | documentação |

---

## 2. O que é o Kurtosis

[Kurtosis](https://docs.kurtosis.com) é um **orquestrador de ambientes efêmeros
multi-contêiner**, pensado para montar sistemas distribuídos (como uma blockchain
inteira) de forma **declarativa e reproduzível**. Em vez de escrever um
`docker-compose.yml` enorme à mão, você descreve o ambiente em **Starlark** (um dialeto
de Python) ou usa um **pacote** pronto, e o Kurtosis cuida de redes, volumes, ordem de
subida e dependências.

### Conceitos

| Conceito | O que é | No nosso laboratório |
|---|---|---|
| **Engine** | Processo (um contêiner) que recebe os comandos da CLI e gerencia enclaves. Sobe uma vez por máquina. | `kurtosis-engine` |
| **Enclave** | Ambiente isolado: uma rede Docker própria + todos os contêineres e arquivos de um experimento. Pode ser criado e destruído por inteiro. | `lab-chain` |
| **Starlark** | Linguagem em que os pacotes descrevem o ambiente (`add_service`, `run_sh`, `upload_files`...). | usada pelo `ethereum-package` |
| **Pacote** | Um repositório com um `main.star` que recebe parâmetros e monta o ambiente. | `github.com/ethpandaops/ethereum-package` |
| **Serviço** | Um contêiner gerenciado dentro do enclave, com nome, IP e portas nomeadas. | `el-1-geth-lighthouse`, `dora`... |
| **Files artifact** | Pacote de arquivos criado numa etapa e montado em outros serviços (genesis, JWT, chaves). | `el_cl_genesis_data`, `1-lighthouse-geth-0-127`... |
| **Port publisher** | Mecanismo que publica portas dos serviços no *host* em portas previsíveis. | `public_port_start` 32000 / 33000 / 36000 |

### Por que Kurtosis aqui (e não um dev node)

Um dev node de nó único executa transações instantaneamente e não tem p2p, consenso,
validadores nem mempool competitivo. O objetivo do laboratório é **enxergar o que uma
auditoria precisa enxergar**: finalização, ordenação por gorjeta, MEV (*Maximal Extractable Value*: lucro de quem insere ou reordena transações num bloco), divergência entre
nós. O Kurtosis permite subir clientes **reais** de produção (geth, reth, lighthouse)
falando o protocolo de verdade. Veja a tabela comparativa em
[REDE-REAL.md](REDE-REAL.md#rede-local-de-verdade-multi-node-pos).

### Os grupos de contêineres

Ao rodar `chain-up.sh` você terá **18 contêineres** em três grupos:

```mermaid
flowchart LR
    subgraph H["Fora do enclave (infraestrutura do Kurtosis, 5)"]
        E1["kurtosis-engine"]
        E2["kurtosis-logs-aggregator<br/>(Vector)"]
        E3["kurtosis-otel-clickhouse"]
        E4["kurtosis-otel-collector"]
        E5["kurtosis-reverse-proxy<br/>(Traefik)"]
    end
    subgraph EN["Dentro do enclave lab-chain"]
        subgraph INF["Infra do enclave (2)"]
            I1["kurtosis-api"]
            I2["kurtosis-logs-collector<br/>(Fluent Bit)"]
        end
        subgraph SV["Serviços da blockchain (11)"]
            S1["el-1/2/3"]
            S2["cl-1/2/3"]
            S3["vc-1/2/3"]
            S4["dora"]
            S5["validator-key-generation"]
        end
    end
    E1 -->|"cria/gerencia"| EN
```

---

## 3. O pacote ethereum-package e o `network.yaml`

O [`ethpandaops/ethereum-package`](https://github.com/ethpandaops/ethereum-package) é
mantido pela equipe de infraestrutura ethPandaOps e é o mesmo tipo de ferramenta usada
para testar hard forks antes da mainnet. Ele sabe:

1. gerar o **bloco gênese** das duas camadas (execução e consenso) com a mesma data de
   início;
2. gerar as **chaves dos validadores** e distribuí-las entre os nós;
3. subir os clientes EL/CL/VC na ordem certa, ligados entre si;
4. subir serviços auxiliares (explorador, monitoração, ferramentas de carga...).

Você controla tudo isso com o arquivo [lab/network.yaml](../lab/network.yaml), passado por
`--args-file`:

| Trecho do arquivo | Efeito |
|---|---|
| `participants`: `geth/lighthouse count 2` + `reth/lighthouse count 1` | 3 "participantes"; cada um é um **trio** EL + CL + VC. Dois com geth, um com reth (**diversidade de clientes**). |
| `network_params.network_id: "3151908"` | chain id da rede (usado no MetaMask e nos scripts). |
| `network_params.seconds_per_slot: 3` | 1 bloco a cada 3 s (mainnet: 12 s) para as demos não ficarem lentas. |
| `network_params.prefunded_accounts` | as 20 contas públicas do Foundry entram **no gênese** com 1 000 000 ETH cada. |
| `port_publisher.el/cl/additional_services` | portas fixas no host: EL a partir de 32000, CL a partir de 33000, serviços extras a partir de 36000. |
| `additional_services: [dora]` | sobe o explorador Dora. |

Parâmetros que **não** definimos usam o padrão do pacote. Ao inspecionar a rede real,
medimos: 128 validadores por nó (384 no total), `SLOTS_PER_EPOCH=32` e todos os forks
(Altair até Fulu) ativados na época 0, ou seja, a rede já nasce na versão mais recente do
protocolo.

> **Por que diversidade de clientes?** O que derruba redes reais costuma ser um bug de uma
> implementação específica. Com geth **e** reth, o laboratório mostra dois clientes
> distintos validando os mesmos blocos e permite experimentos como derrubar só um deles.

---

## 4. Os contêineres, um por um

### 4.1 Camada de execução (EL): `el-1-geth-lighthouse`, `el-2-geth-lighthouse`, `el-3-reth-lighthouse`

| Item | Detalhe |
|---|---|
| Imagens | `ethereum/client-go:latest` (geth, nós 1 e 2) e `ethpandaops/reth:main` (reth, nó 3) |
| Função | Executam a **EVM**: validam e executam as transações, mantêm o **estado** (saldos, storage dos contratos) e o **mempool**. É onde seus contratos vivem. |
| Expõem | JSON-RPC HTTP (`8545`), WebSocket (`8546`), **Engine API** (`8551`, só para o CL), métricas (`9001`), p2p (`30303`/porta fixa) |
| Sincronização | `--syncmode=full`: reexecuta todos os blocos (confiável para auditoria; a cadeia é curta) |
| Mempool | Público e **ordenado por gorjeta de prioridade**: a base do MEV. APIs `txpool` e `debug` habilitadas |
| `--miner.gasprice=1` | gorjeta mínima aceita de 1 wei |

Em PoS o EL **não escolhe** quando produzir blocos: ele monta o payload (lista de
transações) quando o CL pede e o valida quando o CL manda.

**RPC de cada nó no host** (portas fixas):

| Nó | Cliente | RPC HTTP | WS | Engine API |
|---|---|---|---|---|
| el-1 | geth | `127.0.0.1:32003` | 32004 | 32001 |
| el-2 | geth | `127.0.0.1:32010` | 32011 | 32008 |
| el-3 | reth | `127.0.0.1:32017` | 32018 | 32015 |

Os scripts do laboratório usam **só o nó 1** (`32003`). Os outros existem para consenso
e para experimentos de falha.

### 4.2 Camada de consenso (CL): `cl-1-lighthouse-geth`, `cl-2-lighthouse-geth`, `cl-3-lighthouse-reth`

| Item | Detalhe |
|---|---|
| Imagem | `sigp/lighthouse:latest` (cliente de consenso "beacon node") |
| Função | Rodam o protocolo **Gasper**: **LMD-GHOST** (escolha da cabeça da cadeia) + **Casper FFG** (justificação e finalização por épocas). Controlam o calendário de slots, propagam blocos e atestações pela rede p2p e **comandam o EL** pela Engine API. |
| Expõem | **Beacon API** (`4000`), métricas (`5054`), p2p TCP/UDP + QUIC |
| Par com o EL | `cl-1` ↔ `el-1`, `cl-2` ↔ `el-2`, `cl-3` ↔ `el-3` (1:1) |

**Beacon API no host:** cl-1 `127.0.0.1:33001`, cl-2 `33008`, cl-3 `33015`. O painel usa o
`33001` para ler slot, época, proponente, atestações, validadores ativos, épocas
justificada/finalizada, peers e versão do cliente.

> O nome termina com o cliente de execução pareado (`cl-3-lighthouse-reth` = lighthouse
> acoplado ao reth).

### 4.3 Validator clients (VC): `vc-1-geth-lighthouse`, `vc-2-geth-lighthouse`, `vc-3-reth-lighthouse`

| Item | Detalhe |
|---|---|
| Imagem | `sigp/lighthouse:latest` (modo `validator_client`) |
| Função | Guardam as **chaves dos validadores** e **assinam**: propostas de bloco e atestações. Conversam com o beacon node do seu par (`--beacon-nodes=http://cl-N-...:4000`). |
| Chaves | `--validators-dir=/validator-keys/keys`, `--secrets-dir=/validator-keys/secrets` (montadas de um *files artifact*) |
| Distribuição | vc-1: validadores 0 a 127; vc-2: 128 a 255; vc-3: 256 a 383. **384 no total**, todos ativos |
| `--suggested-fee-recipient` | endereço que recebe as gorjetas dos blocos propostos |

Separar VC de CL é o padrão de produção: o beacon node pode ficar exposto à rede enquanto
a chave de assinatura fica isolada.

### 4.4 `validator-key-generation-cl-validator-keystore`

| Item | Detalhe |
|---|---|
| Imagem | `protolambda/eth2-val-tools:latest` |
| Função | Contêiner **de preparação**: gera os *keystores* dos 384 validadores e os empacota em *files artifacts* (`1-lighthouse-geth-0-127`, `2-lighthouse-geth-128-255`, `3-lighthouse-reth-256-383`) que os VCs montam. |
| Observação | Faz o trabalho no início e fica ocioso depois (~16 MiB). |

### 4.5 `dora`

| Item | Detalhe |
|---|---|
| Imagem | `ethpandaops/dora:master` |
| Função | Explorador da **camada de consenso**: slots, épocas, validadores, atestações, forks, peers. Complementa o painel do laboratório (que foca em blocos/transações). |
| Acesso | `http://127.0.0.1:36000` |

O Blockscout (explorador de transações) **não** está habilitado: o verificador de
contratos dele falha nesta versão do pacote. Blocos e transações aparecem no painel do
laboratório (`./lab/dashboard.sh`).

### 4.6 Infraestrutura do Kurtosis (fora do enclave)

| Contêiner | Imagem | Função |
|---|---|---|
| `kurtosis-engine` | `kurtosistech/engine` | Recebe os comandos da CLI (`kurtosis run`, `enclave inspect`...), cria/remove enclaves, redes e contêineres. Portas locais `8081`, `9710`, `9711`. |
| `kurtosis-reverse-proxy` | `traefik` | Proxy reverso interno do Kurtosis para acesso aos serviços dos enclaves. |
| `kurtosis-logs-aggregator` | `timberio/vector` | Agrega os logs de todos os serviços (consumido por `kurtosis service logs`). |
| `kurtosis-otel-collector` | `otel/opentelemetry-collector-contrib` | Coletor OpenTelemetry (telemetria/traços). |
| `kurtosis-otel-clickhouse` | `clickhouse/clickhouse-server` | Banco que guarda a telemetria do collector (porta local `18123`). |

### 4.7 Infraestrutura do enclave

| Contêiner | Imagem | Função |
|---|---|---|
| `kurtosis-api` | `kurtosistech/core` | "Cérebro" do enclave: executa o script Starlark, registra serviços e files artifacts. |
| `kurtosis-logs-collector` | `fluent/fluent-bit` | Coleta os logs dos serviços do enclave e envia ao agregador. |

---

## 5. Como os nós conversam: Engine API, JWT, p2p

```mermaid
flowchart LR
    subgraph P1["Participante 1"]
        VC1["vc-1<br/>chaves 0-127"] -->|"Beacon API"| CL1["cl-1 lighthouse"]
        CL1 -->|"Engine API :8551<br/>(JWT)"| EL1["el-1 geth"]
    end
    subgraph P2["Participante 2"]
        VC2["vc-2<br/>chaves 128-255"] --> CL2["cl-2 lighthouse"]
        CL2 -->|"Engine API (JWT)"| EL2["el-2 geth"]
    end
    subgraph P3["Participante 3"]
        VC3["vc-3<br/>chaves 256-383"] --> CL3["cl-3 lighthouse"]
        CL3 -->|"Engine API (JWT)"| EL3["el-3 reth"]
    end
    CL1 <-->|"gossip p2p<br/>blocos e atestações"| CL2
    CL2 <--> CL3
    CL1 <--> CL3
    EL1 <-->|"devp2p<br/>transações e blocos"| EL2
    EL2 <--> EL3
    EL1 <--> EL3
    USER["Scripts / MetaMask"] -->|"JSON-RPC :32003"| EL1
```

Três canais independentes:

1. **Engine API (CL → EL, porta 8551, autenticada por JWT).** O CL é o "chefe": diz ao EL
   *qual é a cabeça da cadeia* (`forkchoiceUpdated`), pede um bloco para propor
   (`getPayload`) e entrega blocos recebidos para validação (`newPayload`). O JWT é um
   segredo compartilhado (`/jwt/jwtsecret`) que impede que qualquer um fale com essa porta.
2. **p2p da camada de consenso (CL ↔ CL).** Propaga blocos e atestações (gossip) e faz
   descoberta de pares. Medimos **2 pares** em cada nó (os outros dois).
3. **p2p da camada de execução (EL ↔ EL, devp2p).** Propaga **transações pendentes**
   (alimentando os mempools) e blocos. Medimos **2 pares** em cada EL.

É por causa do canal 3 que o searcher do MEV vê, no nó 1, uma transação enviada a qualquer
nó: o mempool é **compartilhado por gossip**.

---

## 6. Ciclo de vida: o que acontece no `chain-up.sh`

```mermaid
sequenceDiagram
    autonumber
    actor U as Você
    participant S as chain-up.sh
    participant K as Kurtosis CLI
    participant E as kurtosis-engine
    participant A as kurtosis-api (enclave)
    participant D as Docker
    participant C as Clientes (EL/CL/VC)

    U->>S: ./lab/chain-up.sh
    S->>K: kurtosis engine start
    K->>D: sobe engine, Traefik, Vector, OTel, ClickHouse
    S->>K: kurtosis run ethereum-package --enclave lab-chain --args-file network.yaml
    K->>E: cria o enclave lab-chain
    E->>D: rede Docker kt-lab-chain (172.16.0.0/22) + kurtosis-api
    E->>A: executa o Starlark do pacote
    A->>D: validator-key-generation (gera 384 keystores)
    A->>D: gera gênese EL+CL e JWT (files artifacts)
    A->>D: sobe el-1..3, cl-1..3, vc-1..3, dora
    D->>C: clientes iniciam, descobrem pares, começam a produzir blocos
    S->>K: kurtosis enclave inspect (descobre serviços e portas)
    S->>C: espera o RPC responder (cast block-number)
    S->>S: grava ~/.cache/blockchain-security-lab/chain.env
    S-->>U: RPC 32003, Beacon 33001, Dora 36000
```

Detalhes do [lab/chain-up.sh](../lab/chain-up.sh):

- Confere se `kurtosis` e o Docker existem e se o Docker está rodando.
- `kurtosis run github.com/ethpandaops/ethereum-package`: baixa o pacote do GitHub e o
  executa. **A primeira subida é mais lenta** (baixa as imagens, cerca de 3 minutos); com
  as imagens em cache a subida medida levou cerca de 1,5 minuto.
- Descobre os serviços com `kurtosis enclave inspect` (nomes `el-1-...`, `cl-1-...`,
  `dora`) e as portas com `kurtosis port print`.
- Espera o RPC responder e lê o `chain id` com `cast`.
- Grava o arquivo `chain.env`:

```
RPC_URL=http://127.0.0.1:32003
BEACON_URL=http://127.0.0.1:33001
CHAIN_ID=3151908
DORA_URL=http://127.0.0.1:36000
```

É esse arquivo que torna todos os outros scripts independentes de porta: eles fazem
`source lab/chain-lib.sh`, que o carrega e falha com "rede não encontrada. Rode antes:
./lab/chain-up.sh" se ele não existir.

`./lab/chain-down.sh` executa `kurtosis enclave rm -f lab-chain`, que remove o enclave
inteiro (contêineres, rede e arquivos). Como o estado vive nos contêineres, **derrubar a
rede apaga a cadeia**: ao subir de novo ela recomeça do bloco 0 e é preciso reimplantar
os contratos (`./lab/lab.sh`).

---

## 7. Como um bloco nasce (slot a slot)

A cada **3 segundos** (um slot) acontece o seguinte:

```mermaid
sequenceDiagram
    autonumber
    participant U as Usuário
    participant EL1 as el-1 (mempool)
    participant ELs as el-2 / el-3
    participant CLP as CL do proponente
    participant ELP as EL do proponente
    participant VCP as VC do proponente
    participant CLs as Demais CLs

    U->>EL1: eth_sendRawTransaction (com gorjeta)
    EL1->>ELs: gossip devp2p da tx pendente
    Note over EL1,ELs: todas as txs ficam no mempool de todos os nós
    CLP->>CLP: slot N começa; um validador é sorteado como proponente
    CLP->>ELP: engine_forkchoiceUpdated (com atributos do payload)
    ELP->>ELP: monta o bloco: txs ordenadas por gorjeta de prioridade
    CLP->>ELP: engine_getPayload
    ELP-->>CLP: payload (lista de txs ordenada)
    CLP->>VCP: pede a assinatura do bloco
    VCP-->>CLP: bloco assinado
    CLP->>CLs: gossip do bloco
    CLs->>ELP: (cada CL) engine_newPayload no seu próprio EL
    Note over CLs: cada nó RE-EXECUTA o bloco: validação real
    Note over VCP,CLs: comitês de validadores atestam o bloco
    Note over CLs: a cada 32 slots (1 época = 96 s), Casper FFG justifica e finaliza
```

Consequências práticas para o laboratório:

- **Quem decide a ordem das transações é o proponente do slot**, e o critério é a gorjeta
  (`maxPriorityFeePerGas`). Por isso o front-run do `mev.sh` usa gorjeta **maior** que a da
  vítima e o back-run usa **menor**: o sanduíche se forma sem nenhuma "mágica".
- **Nada é instantâneo.** Uma transação só vira "confirmada" quando entra num bloco
  (até 3 s). Por isso os scripts esperam recibos.
- **Finalização.** Uma época tem 32 slots (96 s). Normalmente a época justificada fica
  uma época atrás da atual e a finalizada, duas. Se a finalizada ficar muito para trás,
  menos de 2/3 dos validadores estão atestando; o painel avisa quando passa de 4 épocas.
- **Sem `evm_snapshot`/`evm_revert`/`setBalance`/impersonation.** Esses métodos são de dev
  nodes. Aqui o estado só muda por transações assinadas, como numa chain real.

---

## 8. Portas e redes

### 8.1 Portas publicadas no host

Definidas por `port_publisher` (valores fixos; o MetaMask não precisa ser reconfigurado a
cada subida).

| Serviço | Porta no host | Para que serve |
|---|---|---|
| **el-1 RPC HTTP** | **32003** | RPC usado por scripts, bots, painel, MetaMask |
| el-1 WebSocket | 32004 | assinaturas (`eth_subscribe`) |
| el-1 Engine API | 32001 | CL → EL (não use no dia a dia) |
| el-1 métricas | 32002 | Prometheus |
| el-2 RPC / WS | 32010 / 32011 | segundo nó geth |
| el-3 RPC / WS | 32017 / 32018 | nó reth |
| **cl-1 Beacon API** | **33001** | slot, época, validadores (painel) |
| cl-1 métricas | 33002 | Prometheus |
| cl-2 / cl-3 Beacon API | 33008 / 33015 | demais beacon nodes |
| p2p el/cl | 32000, 32007, 32014 / 33000, 33007, 33014 | descoberta e gossip (TCP/UDP) |
| **Dora** | **36000** | explorador de consenso |
| Painel do laboratório | 8787 | `./lab/dashboard.sh` (fora do Kurtosis) |
| Engine do Kurtosis | 8081, 9710, 9711 | CLI ↔ engine |

As portas "sorteadas" que aparecem no `docker ps` (por exemplo as do `kurtosis-api` e as
das métricas dos VCs) são do próprio Kurtosis e mudam a cada subida; os scripts nunca
dependem delas.

### 8.2 Redes Docker

- Todos os serviços do enclave ficam na rede Docker **`kt-lab-chain`** (sub-rede
  `172.16.0.0/22`), onde se enxergam **pelo nome** (por exemplo
  `http://cl-1-lighthouse-geth:4000`) ou por IP fixo (el-1 = `172.16.0.10`, cl-1 =
  `172.16.0.13`).
- O acesso do host a RPC/Beacon/Dora é **somente em `127.0.0.1`**. O p2p é publicado em
  `0.0.0.0`, mas só serve para a descoberta entre os nós.

> **Segurança:** o RPC do geth está com `--http.vhosts=*` e `--http.corsdomain=*`, e as
> contas do laboratório têm **chaves públicas** (mnemônica do Foundry). Isso é aceitável
> porque a porta só escuta em `127.0.0.1` e a rede é descartável. **Nunca** exponha essa
> porta na internet e **nunca** use essas chaves em rede real. O túnel opcional do
> `lab.sh` (cloudflared/ngrok) expõe o RPC temporariamente: use só para testar o MetaMask
> de outro dispositivo e encerre depois.

---

## 9. Como o laboratório usa a rede

```mermaid
flowchart LR
    UP["chain-up.sh"] -->|"grava"| ENV[("chain.env<br/>RPC_URL, BEACON_URL,<br/>CHAIN_ID, DORA_URL")]
    ENV --> LIB["chain-lib.sh<br/>account_addr / account_key<br/>key_of / list_accounts"]
    LIB --> LABSH["lab.sh"]
    LIB --> DEMO["demo.sh"]
    LIB --> BOTSH["bots.sh"]
    LIB --> DSH["dashboard.sh"]
    LIB --> MEVSH["mev.sh"]
    LIB --> FUND["fund-wallet.sh"]

    LABSH -->|"forge script"| DEP["Deploy.s.sol<br/>DeployProtocol.s.sol"]
    DEP -->|"broadcast/*/3151908/run-latest.json"| BC[("endereços<br/>implantados")]
    BC --> BOTJS["bots/index.js"]
    BC --> MEVJS["bots/mev.js"]
    BC --> SRV["dashboard/server.js"]
    BOTSH --> BOTJS
    MEVSH --> MEVJS
    DSH --> SRV
```

### Contas e assinatura

Não há impersonation. Cada transação é assinada com a **chave da conta**, derivada em
tempo de execução da mnemônica pública do Foundry
(`cast wallet private-key --mnemonic ... --mnemonic-index i`, função `key_of` em
[lab/chain-lib.sh](../lab/chain-lib.sh)). Essas 20 contas estão **pré-financiadas no
gênese** com 1 000 000 ETH.

| Conta | Papel |
|---|---|
| #0 | deployer e dono dos contratos |
| #1 | atacante / searcher de MEV |
| #3 | vítima do sanduíche |
| #10 a #19 | bots de atividade aleatória |
| sua wallet | recebe 50 ETH + 10 000 WETH/XMR do deploy; assina pelo MetaMask |

### Endereços dos contratos

Como não há endereços fixos, o `forge script` grava
`broadcast/<Script>/3151908/run-latest.json` e os bots e o painel leem os endereços de lá.
Se a rede for recriada e você reimplantar, os endereços **mudam**.

### Painel (`dashboard/server.js`)

Backend Node sem framework que serve o `index.html` e um fluxo **SSE** (`/events`). A cada
ciclo consulta:

- o **RPC** (nó 1) para blocos, transações, saldos e alertas;
- a **Beacon API** (cl-1) para slot, época, proponente, atestações, validadores
  (`active`/`total`), épocas justificada e finalizada, peers e versão.

Se a Beacon API falhar, o painel mostra "Beacon API indisponível" em vez de inventar dados.

### MEV (`bots/mev.js`)

Usa o mempool real: o *searcher* observa as transações pendentes (viem
`watchPendingTransactions`, polling de 100 ms), lê a transação pendente da vítima,
decodifica o `swapExactTokensForTokens` e envia front-run (gorjeta maior) e back-run
(gorjeta menor), com *nonce* e *gas* explícitos. Resultado de referência: a vítima perde
cerca de 30 % no roteador vulnerável; no roteador corrigido a troca reverte e o atacante
perde taxas. Detalhes em [REDE-REAL.md](REDE-REAL.md#sanduíche-mev-real-labmevsh).

---

## 10. Consumo de recursos

Medido com a rede ociosa (`docker stats`):

| Grupo | Memória aproximada |
|---|---|
| 3 CLs (lighthouse) | 190 a 250 MiB cada |
| el-3 (reth) | ~300 MiB |
| el-1 / el-2 (geth) | 70 a 115 MiB cada |
| 3 VCs | ~30 MiB cada |
| Dora | ~160 MiB |
| OTel ClickHouse + collector | ~250 + ~185 MiB |
| Traefik, engine, API, logs | 25 a 110 MiB cada |
| **Total** | **~2,1 GiB** |

Disco: as imagens somam cerca de **4,2 GB** (a maior é o ClickHouse da telemetria, com
1,07 GB, seguida do `kurtosistech/core`, 616 MB). CPU: baixa em repouso; sobe durante as
demos (bots, MEV).

Recomendação: **8 GB de RAM livres** e cerca de 5 GB de disco para as imagens.

---

## 11. Comandos úteis do Kurtosis

```bash
kurtosis enclave ls                          # enclaves existentes
kurtosis enclave inspect lab-chain           # serviços, portas, files artifacts
kurtosis service logs lab-chain el-1-geth-lighthouse        # logs de um serviço
kurtosis service logs -f lab-chain cl-1-lighthouse-geth     # acompanhar (follow)
kurtosis service shell lab-chain el-1-geth-lighthouse       # shell dentro do contêiner
kurtosis port print lab-chain el-1-geth-lighthouse rpc      # porta publicada de um serviço
kurtosis service stop  lab-chain el-2-geth-lighthouse       # derruba um nó (teste de falha)
kurtosis service start lab-chain el-2-geth-lighthouse       # religa
kurtosis enclave rm -f lab-chain             # remove o enclave (o mesmo que chain-down.sh)
kurtosis engine stop                         # para a engine
kurtosis clean -a                            # CUIDADO: remove TODOS os enclaves
```

Consultas diretas, sem passar pelos scripts:

```bash
cast block-number --rpc-url http://127.0.0.1:32003
cast client       --rpc-url http://127.0.0.1:32017                 # reth/...
curl -s 127.0.0.1:33001/eth/v1/node/peer_count
curl -s 127.0.0.1:33001/eth/v1/beacon/headers/head | jq
curl -s 127.0.0.1:33001/eth/v1/beacon/states/head/finality_checkpoints | jq
curl -s 127.0.0.1:33001/eth/v1/config/spec | jq '.data.SECONDS_PER_SLOT'
```

Experimentos de falha que o laboratório permite:

- **Derrubar um nó**: `kurtosis service stop lab-chain el-2-geth-lighthouse`. A rede
  continua (os outros dois seguem validando); o painel mostra menos peers.
- **Perder validadores**: cada VC detém 128 dos 384 validadores (1/3). Parar um VC
  deixa exatamente 2/3 atestando, o mínimo para finalizar. Parar **dois** VCs
  (`vc-2` e `vc-3`) deixa menos de 2/3: a **finalização para** e o painel alerta. É o
  cenário de perda de finalidade. Religue com `kurtosis service start`.

---

## 12. Solução de problemas

| Sintoma | Causa provável | O que fazer |
|---|---|---|
| `[erro] rede nao encontrada. Rode antes: ./lab/chain-up.sh` | `chain.env` não existe | `./lab/chain-up.sh` |
| Scripts falham com "connection refused" na `32003` | contêineres foram removidos/parados (reinício do Docker, `docker system prune`, `kurtosis clean`) | `./lab/chain-up.sh` de novo e depois `./lab/lab.sh` para reimplantar |
| `chain-up.sh` demora muito | primeira vez: baixa as imagens | aguarde cerca de 3 min; acompanhe com `docker images` em outro terminal |
| `[erro] Docker nao esta rodando` | daemon parado | `sudo systemctl start docker` |
| `kurtosis: command not found` | CLI fora do `PATH` | instale em <https://docs.kurtosis.com/install> e inclua `~/.local/bin` no `PATH` |
| Porta `32003` já em uso | outro processo | `ss -ltnp \| grep 32003`; ou mude `public_port_start` em `network.yaml` |
| Finalização travada (painel avisa) | VCs parados ou lentos | `kurtosis service logs lab-chain vc-1-geth-lighthouse`; reinicie o serviço |
| Painel sem dados de validadores | Beacon API fora | `curl -i 127.0.0.1:33001/eth/v1/node/health`; veja o log do `cl-1` |
| MetaMask mostra saldo/nonce estranho após recriar a rede | cache da extensão | Configurações → Avançado → *Limpar dados da aba de atividade* |
| Contratos "sumiram" | a cadeia reiniciou no bloco 0 | reimplante com `./lab/lab.sh` |
| Contêineres desaparecem sozinhos | algo externo no Docker (prune, reinício) | investigue o que limpa o Docker na máquina; o laboratório não remove enclaves sozinho |

---

## 13. Limitações e decisões de projeto

- **Efêmera de propósito.** Sem volume persistente: derrubar a rede apaga a cadeia. É o
  que permite repetir demos do zero.
- **Sem snapshot/revert.** A opção "Restaurar" da demo reimplanta os contratos em
  endereços novos. Fundos "perdidos" continuam perdidos, como numa rede real.
- **Slot de 3 s** (padrão da mainnet: 12 s). Torna as demos ágeis, mas encurta janelas de
  corrida; o comportamento de MEV é qualitativamente o mesmo.
- **Todo o consenso numa máquina só.** Os 3 participantes compartilham CPU, disco e
  rede do host. Serve para estudar protocolo e ordenação; **não** mede latência de
  rede real.
- **Só o nó 1 é consultado** pelos scripts, painel e MetaMask. Os outros dois existem para
  consenso e experimentos.
- **Imagens `latest`/`master`.** O ethereum-package puxa as versões mais novas dos
  clientes; uma atualização pode mudar flags ou a API. Para travar versões, fixe
  `el_image`/`cl_image` por participante no `network.yaml`.
- **Blockscout removido.** Falha do `smart-contract-verifier` nesta versão; Dora e o
  painel cobrem a observação.
- **Alternativa mais leve** (não implementada): Hyperledger Besu privado com QBFT em
  docker-compose, com consenso BFT e sem camada beacon.
- **Segredos.** Todas as chaves são **públicas** (mnemônica do Foundry
  `test test ... junk`); o `.gitleaks.toml` as ignora de propósito. Nunca envie fundos reais
  para esses endereços em nenhuma rede.

---

### Referências

- Kurtosis: <https://docs.kurtosis.com>
- ethereum-package: <https://github.com/ethpandaops/ethereum-package>
- Beacon API: <https://ethereum.github.io/beacon-APIs/>
- Engine API: <https://github.com/ethereum/execution-apis/tree/main/src/engine>
- Dora: <https://github.com/ethpandaops/dora>
- Documentação do laboratório: [REDE-REAL.md](REDE-REAL.md) · [README](../README.md) ·
  [CATALOGO-DE-ATAQUES.md](CATALOGO-DE-ATAQUES.md) · [PLANO.md](PLANO.md)
