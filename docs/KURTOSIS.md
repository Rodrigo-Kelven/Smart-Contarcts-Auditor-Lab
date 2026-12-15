# Kurtosis e a rede do laboratório (guia simples)

Este é o guia **para quem nunca viu isto**. Em 10 minutos você entende o que sobe quando
roda `./lab/chain-up.sh`, o que é o **Dora**, e onde olhar cada coisa.
Quer o "por baixo do capô" (cada contêiner, Engine API, JWT, portas, recursos)?
Veja o [guia aprofundado](KURTOSIS-APROFUNDADO.md).

## 1. O que é, em uma frase

**Kurtosis é uma ferramenta que monta, com um comando, uma maquete completa de uma rede
Ethereum dentro do seu notebook**, usando Docker. Ela sobe os mesmos programas que rodam
na rede de verdade (geth, reth, lighthouse), só que isolados e com dinheiro de mentira.

Pense em um *docker-compose* que já vem com a receita de "uma blockchain inteira".
No laboratório, a receita fica em [lab/network.yaml](../lab/network.yaml).

Por que não usar um nó simples (Anvil/Hardhat)? Porque ele confirma a transação na hora e
não tem validadores, nem fila de transações disputada. Para estudar **sanduíche (MEV (*Maximal Extractable Value*: lucro de quem insere ou reordena transações num bloco))**,
**finalização** e **ordem das transações** precisamos de uma rede de verdade.

## 2. O que sobe no `chain-up.sh`

São 3 "nós". Cada nó é um **par de programas** que trabalham juntos, mais um validador:

| Peça | Sigla | O que faz | No lab |
|---|---|---|---|
| **Camada de execução** | EL | Executa as transações, guarda saldos e contratos, mantém a fila (mempool). **É nela que o RPC conversa.** | `el-1` e `el-2` (geth), `el-3` (reth) |
| **Camada de consenso** | CL | Decide qual bloco vale, conta os votos e finaliza. | `cl-1/2/3` (lighthouse) |
| **Validador** | VC | Os "eleitores": propõem blocos e votam. 384 validadores no total (128 por nó). | `vc-1/2/3` |
| **Dora** | - | Site para **ver** o consenso: slots, épocas, validadores. | `dora` |

Números do laboratório: **1 bloco a cada 3 segundos** (um "slot"), 20 contas com 1 milhão
de ETH de mentira, chain id **3151908**. Ao todo são cerca de 18 contêineres e ~2 GB de
memória (recomendado: 8 GB livres de RAM).

> **PoS não minera.** A cada slot um validador é sorteado para propor o bloco e os
> outros votam (atestam). Não há mineração nem hashrate.

## 3. O caminho de uma transação

Quando você clica em "Atacar" no Wallet Lab, acontece isto:

1. O MetaMask assina e envia a transação ao **RPC** (`http://127.0.0.1:32003`, nó `el-1`).
2. A transação entra no **mempool** (fila pública) e é repassada aos outros nós.
3. No próximo slot, o validador sorteado monta um bloco. As transações são
   **ordenadas pela gorjeta** (quem paga mais, vai na frente: é assim que o sanduíche nasce).
4. Os outros validadores votam (atestações).
5. Depois de algumas épocas o bloco fica **finalizado** (não volta mais).

## 4. Dora: o que é e para que serve

O Dora é um **explorador da camada de consenso**. Abra `http://127.0.0.1:36000`.

| Use o Dora para ver | Não conte com o Dora para |
|---|---|
| Slot e época atuais, quem propôs cada bloco | Procurar sua transação ou o evento do ataque |
| Atestações e participação dos validadores | Ver saldo de uma conta |
| Se a rede **finalizou** (e se parou, no teste de caos) | Ler o estado de um contrato |
| Os 3 nós (peers) e seus clientes | |

**Onde ver as transações e ataques, então?**

| Quero ver | Onde |
|---|---|
| Blocos e transações decodificadas (swap, empréstimo, saque), com alertas de ataque | Painel do laboratório: `./lab/dashboard.sh` → `http://127.0.0.1:8787` |
| Uma transação específica | `cast tx <hash> --rpc-url http://127.0.0.1:32003` e `cast receipt <hash> --rpc-url ...` |
| Saldo de uma conta/contrato | `cast balance <endereço> --ether --rpc-url http://127.0.0.1:32003` |
| Mempool (transações pendentes) | Painel, aba **Mempool** |

O Blockscout (explorador de transações) foi removido da rede porque não sobe nesta versão
do pacote. Por isso a visão de transações é a do painel do laboratório.

## 5. Endereços que você vai usar

| O que | Endereço | Para quê |
|---|---|---|
| **RPC (nó 1)** | `http://127.0.0.1:32003` | Scripts, MetaMask, `cast`/`forge` |
| **Beacon API (nó 1)** | `http://127.0.0.1:33001` | Slot, época, validadores |
| **Dora** | `http://127.0.0.1:36000` | Explorador de consenso |
| Painel do laboratório | `http://127.0.0.1:8787` | Blocos, transações, alertas, mempool |
| Wallet Lab | `http://127.0.0.1:8788` | Atacar contratos com o MetaMask |

As portas são **fixas**, então o MetaMask não precisa ser reconfigurado a cada subida.
O `chain-up.sh` imprime tudo e grava em `~/.cache/blockchain-security-lab/chain.env`, que
os outros scripts leem.

## 6. Comandos do dia a dia

```bash
./lab/chain-up.sh                       # sobe a rede (~3 min na primeira vez, baixa imagens)
./lab/chain-down.sh                     # derruba e REMOVE a rede (a cadeia some)
kurtosis enclave inspect lab-chain      # lista os serviços da rede e as portas
kurtosis service logs lab-chain el-1-geth-lighthouse   # log de um serviço
cast block-number --rpc-url http://127.0.0.1:32003     # a rede está viva? (o número sobe a cada 3 s)
./lab/chaos.sh status                   # bloco, slot, época justificada e finalizada
```

O **enclave** (palavra do Kurtosis) é o "ambiente isolado" que contém a rede inteira.
No laboratório ele se chama `lab-chain`. Mais comandos em
[KURTOSIS-APROFUNDADO.md §11](KURTOSIS-APROFUNDADO.md#11-comandos-úteis-do-kurtosis).

## 7. Experimentos que a rede permite

- **Derrubar um nó:** a rede continua (2 de 3 validadores bastam). `./lab/chaos.sh stop-node el-2-geth-lighthouse`.
- **Perder a finalização:** parar 2 nós deixa menos de 2/3 dos validadores votando, e a
  finalização **congela** (o Dora e o painel mostram). `./lab/chaos.sh start-node ...` religa.
- **Sanduíche real:** `./lab/mev.sh` (veja [COMANDOS.md](COMANDOS.md#labmevsh)).

## 8. O que lembrar

- A rede é **efêmera**: derrubar apaga tudo. Depois de subir de novo, é preciso refazer o
  deploy (`./lab/manage.sh start deploy`) e, no MetaMask, *Limpar dados da aba de atividade*.
- **Não existe "desfazer"** (nada de snapshot/revert como no Anvil): fundos perdidos num ataque
  continuam perdidos, como numa rede real.
- Todas as chaves são **públicas** (mnemônica padrão do Foundry). Nunca use fora daqui.

Com problemas? [SOLUCAO-DE-PROBLEMAS.md](SOLUCAO-DE-PROBLEMAS.md).
Para o resto (arquitetura, cada contêiner, p2p, portas completas, limitações):
[KURTOSIS-APROFUNDADO.md](KURTOSIS-APROFUNDADO.md).
