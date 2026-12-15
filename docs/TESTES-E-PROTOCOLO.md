# Contratos, testes e o protocolo de exemplo

O "o quê" do laboratório: quais contratos existem, qual bug cada um tem, onde está a versão
corrigida e qual teste prova cada ataque. Para **executar** use [COMANDOS.md](COMANDOS.md);
para a explicação **didática** de cada ataque, [COMO-OS-ATAQUES-FUNCIONAM.md](COMO-OS-ATAQUES-FUNCIONAM.md).

## Estrutura do código

| Pasta | O que tem |
|---|---|
| `src/vulnerable/` | Contratos **com bug de propósito** (nunca implante em rede real) |
| `src/fixed/` | A mesma ideia, **corrigida** |
| `src/exploits/` | Contratos atacantes (ex.: `PhishingAttacker`, `ReentrancyAttacker`) |
| `src/mocks/` | Tokens de teste (`MockERC20`), AMM simples (*Automated Market Maker*: pool de duas moedas), flash lender, oráculo |
| `src/protocol/` | Mini-protocolo DeFi: MiniSwap, MiniLend, vaults |
| `test/exploits/`, `test/protocol/` | Provas: o ataque **funciona** no vulnerável e **falha** no corrigido |
| `test/fork/` | Template de fork de mainnet (exige RPC externo) |
| `script/` | `Deploy.s.sol`, `DeployProtocol.s.sol` (deploy na rede) e `Campaign.s.sol` (simulação) |

## Catálogo de vulnerabilidades do laboratório

| # | Vulnerabilidade | Vulnerável | Corrigido | Teste |
|---|---|---|---|---|
| 1 | Controle de acesso ausente | `src/vulnerable/UnprotectedTreasury.sol` | `src/fixed/UnprotectedTreasuryFixed.sol` | `test/exploits/UnprotectedTreasury.t.sol` |
| 2 | `tx.origin` para autenticação (phishing) | `src/vulnerable/TxOriginWallet.sol` | `src/fixed/TxOriginWalletFixed.sol` | `test/exploits/TxOriginPhishing.t.sol` |
| 3 | Reentrância | `src/vulnerable/ReentrancyVault.sol` | `src/fixed/ReentrancyVaultFixed.sol` | `test/exploits/Reentrancy.t.sol` |
| 4 | Manipulação de oráculo via flash loan | `src/vulnerable/LendingPoolVulnerable.sol` | `src/fixed/LendingPoolFixed.sol` | `test/exploits/FlashLoanOracleManipulation.t.sol` |
| 5 | Sanduíche / sem proteção de slippage | `MiniSwapRouterVulnerable` | `MiniSwapRouter` | `test/protocol/SandwichAttack.t.sol` |
| 6 | Oráculo spot no empréstimo (over-borrow) | `MiniLend` + `SpotPriceSource` | `MiniLend` + `TwapPriceSource` | `test/protocol/MiniLendOracle.t.sol` |
| 7 | Liquidação abusiva (preço manipulado) | `MiniLend` + `SpotPriceSource` | `MiniLend` + `TwapPriceSource` | `test/protocol/MiniLendOracle.t.sol` |
| 8 | Inflação do primeiro depositor (vault) | `MiniVaultVulnerable` | `MiniVaultFixed` | `test/protocol/VaultInflation.t.sol` |
| 9 | Overflow em `unchecked` | `src/vulnerable/UncheckedBatchToken.sol` | `src/fixed/UncheckedBatchTokenFixed.sol` | `test/exploits/NewScenarios.t.sol` |
| 10 | Proxy não inicializado (`delegatecall`) | `src/vulnerable/UninitializedProxy.sol` | `src/fixed/UninitializedProxyFixed.sol` | `test/exploits/NewScenarios.t.sol` |
| 11 | Replay de assinatura | `src/vulnerable/SignatureReplayVault.sol` | `src/fixed/SignatureReplayVaultFixed.sol` | `test/exploits/NewScenarios.t.sol` |
| 12 | Governança por flash loan | `src/vulnerable/SnapshotlessGovernor.sol` | `src/fixed/SnapshotGovernorFixed.sol` | `test/exploits/NewScenarios.t.sol` |
| 13 | Reentrância somente-leitura | `src/vulnerable/ReadOnlyReentrancyPool.sol` | `src/fixed/ReadOnlyReentrancyPoolFixed.sol` | `test/exploits/NewScenarios.t.sol` |

Padrão de correção de cada um:

1. **Controle de acesso** → `Ownable`/`onlyOwner` (OpenZeppelin).
2. **`tx.origin`** → trocar por `msg.sender`.
3. **Reentrância** → Checks-Effects-Interactions + `ReentrancyGuard`.
4. **Oráculo manipulável** → não ler o preço de uma única pool; usar fonte externa e independente
   (em produção: Chainlink, TWAP agregado, checagem de *staleness*).
5. **Sanduíche** → conferir `amountOutMin` e `deadline`.
6. **Inflação do vault** → cotas virtuais (offset) / depósito inicial queimado.

A lista completa de ataques (inclusive os só conceituais) e as defesas está em
[CATALOGO-DE-ATAQUES.md](CATALOGO-DE-ATAQUES.md).

## Rodar os testes

```bash
forge test --no-match-path "test/fork/*" -vvvv           # todos
forge test --match-contract ReentrancyTest -vvvv
forge test --match-contract TxOriginPhishingTest -vvvv
forge test --match-contract UnprotectedTreasuryTest -vvvv
forge test --match-contract FlashLoanOracleManipulationTest -vvvv
forge test --match-contract SandwichAttackTest -vvvv      # sanduíche / front-running
forge test --match-contract MiniLendOracleTest -vvvv      # flash loan + oráculo spot, liquidação
forge test --match-contract VaultInflationTest -vvvv      # inflação do primeiro depositor
forge test --match-contract MiniSwapTest -vvv             # funcionamento + fuzz do invariante k
```

Como ler a saída: `[PASS]` no teste do ataque significa "o ataque **funcionou**" no vulnerável.
No teste da versão corrigida, `[PASS]` significa "o ataque **foi barrado**" (`expectRevert`).

## Protocolo de exemplo: MiniSwap + MiniLend + vaults

Mini-protocolo no estilo Uniswap + Compound, como **alvo de auditoria**. É implantado pelo
`script/DeployProtocol.s.sol`.

| Peça | Arquivo | O que é |
|---|---|---|
| Par de liquidez | `src/protocol/MiniSwapPair.sol` | Produto constante `x*y=k`, taxa 0,3 %, token LP, preço acumulado (TWAP) |
| Fábrica | `src/protocol/MiniSwapFactory.sol` | Cria um par por combinação de tokens |
| Roteadores | `src/protocol/MiniSwapRouter.sol` | **Corrigido** (confere `amountOutMin` e `deadline`) e **Vulnerável** (ignora os dois) |
| Fontes de preço | `src/protocol/PriceSources.sol` | **Spot** (vulnerável) e **TWAP** (corrigida) |
| Empréstimo | `src/protocol/MiniLend.sol` | Provedores, colateral, juros por bloco, liquidação com bônus. Vulnerável = preço spot + liquida 100 %; corrigida = TWAP + máximo 50 % |
| Vaults | `src/protocol/MiniVault.sol` | ERC-4626 simplificado: **Vulnerável** (cotas inflaveis por doação) e **Corrigido** (cotas virtuais) |

Números medidos (pool 100.000/100.000, preço 1:1): o sanduíche faz a vítima receber ~4.752 em vez
de ~9.066 e rende ~4.805 ao atacante; o flash loan contra o MiniLend de preço spot rende ~49.550 WETH
sem capital próprio e deixa o mercado com dívida podre; contra o TWAP reverte.

## Fork de mainnet com hack histórico (opcional)

`test/fork/HistoricalHack.t.sol` é um **template comentado** para reproduzir um hack DeFi histórico
contra um fork real da mainnet (sugestões: Harvest Finance, bZx/Fulcrum, Cream). Precisa de um RPC de
arquivo (Alchemy/Infura/QuickNode, o tier gratuito serve) e **não roda sem internet**:

```bash
export MAINNET_RPC_URL="https://eth-mainnet.g.alchemy.com/v2/SUA_CHAVE"
forge test --match-contract HistoricalHackTest -vvvv
```

Preencha `FORK_BLOCK`, `VULNERABLE_PROTOCOL` e `TOKEN_OF_INTEREST` no arquivo depois de conferir os
valores reais no post-mortem do hack. Não coloque a chave do RPC em nenhum arquivo versionado.

## Análise estática

```bash
slither src/vulnerable/
slither src/fixed/
```

Compare as duas saídas para ver os achados sumirem após a correção.
