# Laboratório de Segurança Blockchain / Smart Contracts / DeFi

Ambiente local, auto-contido, para uma palestra sobre auditoria de segurança
em blockchain, smart contracts e protocolos DeFi. Roda uma chain EVM local
(Anvil), com contratos **vulneráveis** pareados com suas versões
**corrigidas**, exploits em Foundry que provam o ataque e provam a correção,
e um passo a passo para conectar a wallet real do seu celular (com saldo
fake) à chain local.

⚠️ **Tudo aqui roda numa chain isolada (chain id 31337), sem valor real.** As
chaves privadas usadas (contas padrão da Anvil) são públicas e conhecidas —
nunca as use em uma rede real, e nunca importe uma chave real nesta chain.

## Instalação inicial

Este pacote vem sem a pasta `lib/` (dependências do Foundry) para ficar leve.
Antes do primeiro `forge build`, rode:

```bash
forge install foundry-rs/forge-std --no-git
forge install OpenZeppelin/openzeppelin-contracts --no-git
```

## Sumário

- [Arquitetura](#arquitetura)
- [Pré-requisitos](#pré-requisitos)
- [1. Subir a chain local](#1-subir-a-chain-local)
- [2. Deploy do laboratório](#2-deploy-do-laboratório)
- [3. Conectar a wallet do celular](#3-conectar-a-wallet-do-celular)
- [4. Rodar os exploits (provar vulnerabilidade → corrigir → provar correção)](#4-rodar-os-exploits)
- [5. Análise estática (Slither)](#5-análise-estática-slither)
- [6. Fork de mainnet com hack histórico real](#6-fork-de-mainnet-com-hack-histórico-real)
- [Catálogo de vulnerabilidades do laboratório](#catálogo-de-vulnerabilidades-do-laboratório)
- [Roteiro sugerido da palestra](#roteiro-sugerido-da-palestra)
- [Troubleshooting](#troubleshooting)

## Arquitetura

```
Anvil (chain EVM local, porta 8545)
  │
  ├─ Deploy.s.sol  ──────────────▶  contratos vulneráveis + corrigidos + mocks
  │                                 (deployados via forge script)
  │
  ├─ ngrok / cloudflared  ────────▶  expõe o RPC local em HTTPS
  │                                       │
  │                                       ▼
  │                              MetaMask Mobile (wallet real do celular,
  │                              adicionada como rede custom, saldo
  │                              "fake" via anvil_setBalance / mint)
  │
  └─ forge test (Foundry)  ──────▶  testes de exploit: provam o ataque no
                                     contrato vulnerável e provam que o
                                     mesmo ataque falha no contrato corrigido
```

## Pré-requisitos

- [Foundry](https://getfoundry.sh/) (`forge`, `anvil`, `cast`) — já usado para montar este repo.
- Um celular com MetaMask Mobile (ou Rainbow / Trust Wallet) instalado.
- `ngrok` ou `cloudflared` (para expor o RPC local à internet), **ou**
  celular e notebook na mesma rede Wi-Fi.
- (Opcional) [Slither](https://github.com/crytic/slither) para análise estática.
- (Opcional, só para a seção 6) uma URL de RPC de arquivo de mainnet
  (Alchemy/Infura/QuickNode — o tier gratuito já serve).

## 1. Subir a chain local

Em um terminal, deixe rodando durante toda a palestra:

```bash
./lab/start-anvil.sh
```

Isso sobe a Anvil em `http://0.0.0.0:8545`, chain id `31337`, com 10 contas
pré-financiadas com 10.000 ETH cada (chaves privadas conhecidas, impressas
no próprio terminal da Anvil).

## 2. Deploy do laboratório

Em outro terminal, descubra o endereço público da wallet do seu celular
(abra o MetaMask, copie o endereço) e rode:

```bash
export WALLET_ADDRESS=0xSeuEnderecoAqui
./lab/deploy.sh
```

Isso faz o deploy de todos os contratos (vulneráveis + corrigidos + mocks) e,
se `WALLET_ADDRESS` estiver definido, financia essa conta com 50 ETH + 10.000
de cada token mock (LTA/LTB). Os endereços de cada contrato aparecem no
terminal e também ficam salvos em
`broadcast/Deploy.s.sol/31337/run-latest.json`.

Se quiser financiar mais ETH depois, sem reimplantar nada:

```bash
./lab/fund-wallet.sh 0xSeuEndereco 100   # +100 ETH
```

## 3. Conectar a wallet do celular

1. Exponha o RPC local:
   ```bash
   ./lab/tunnel.sh
   ```
   Copie a URL HTTPS gerada (`https://xxxx.ngrok-free.app` ou
   `https://xxxx.trycloudflare.com`).
2. No MetaMask Mobile: **Configurações → Redes → Adicionar rede → Adicionar
   rede manualmente**:
   - Nome da rede: `Lab Blockchain Security`
   - URL do RPC: a URL do túnel (do passo anterior)
   - Chain ID: `31337`
   - Símbolo da moeda: `ETH`
3. Troque para essa rede no MetaMask. Seu saldo de 50 ETH (financiado no
   passo 2) deve aparecer.
4. Para ver os tokens mock (LTA/LTB): **Importar token** → cole o endereço
   do `TokenA`/`TokenB` impresso no deploy.

Alternativa sem túnel: celular e notebook na mesma Wi-Fi → use o IP local do
notebook (`ip addr` / `ifconfig`) direto como RPC URL, ex. `http://192.168.0.42:8545`.

## 4. Rodar os exploits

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

## 5. Análise estática (Slither)

```bash
pip install slither-analyzer --break-system-packages
slither src/vulnerable/
```

Rode também contra `src/fixed/` para mostrar ao vivo como os achados somem
depois da correção (alguns warnings estilísticos do Forge/Slither sobre
retorno de `transfer`/`transferFrom` não checado são propositais nos mocks
didáticos — vale comentar isso se aparecer na tela).

## 6. Fork de mainnet com hack histórico real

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

## Catálogo de vulnerabilidades do laboratório

| # | Vulnerabilidade | Vulnerável | Corrigido | Exploit/teste |
|---|---|---|---|---|
| 1 | Reentrância | `src/vulnerable/ReentrancyVault.sol` | `src/fixed/ReentrancyVaultFixed.sol` | `test/exploits/Reentrancy.t.sol` |
| 2 | `tx.origin` para autenticação (phishing) | `src/vulnerable/TxOriginWallet.sol` | `src/fixed/TxOriginWalletFixed.sol` | `test/exploits/TxOriginPhishing.t.sol` |
| 3 | Controle de acesso ausente | `src/vulnerable/UnprotectedTreasury.sol` | `src/fixed/UnprotectedTreasuryFixed.sol` | `test/exploits/UnprotectedTreasury.t.sol` |
| 4 | Manipulação de oráculo via flash loan | `src/vulnerable/LendingPoolVulnerable.sol` | `src/fixed/LendingPoolFixed.sol` | `test/exploits/FlashLoanOracleManipulation.t.sol` |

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
   celular interagindo, rodar o exploit com `-vvvv`, corrigir, rodar de
   novo e mostrar o revert.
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

## Troubleshooting

- **`forge build` falha baixando o compilador Solidity**: em redes
  restritas, `binaries.soliditylang.org` pode estar bloqueado. Baixe um
  binário estático do solc em
  `https://github.com/ethereum/solidity/releases` e aponte `foundry.toml`
  (`solc = "/caminho/para/o/binario"`) para ele — foi assim que este repo
  foi montado.
- **MetaMask não mostra saldo**: confirme a Chain ID (`31337`) e a URL do
  RPC; reabra o túnel se a URL do ngrok/cloudflared tiver expirado (free
  tier expira em algumas horas/reinícios).
- **"Stack too deep" ao compilar o script de deploy**: já resolvido via
  `via_ir = true` no `foundry.toml` — se adicionar mais contratos ao script,
  pode precisar quebrá-lo em múltiplas funções.
