# Estudo dos ataques, um por vez

Roteiro de cada ataque: explicar, replicar no Foundry, replicar no Wallet Lab, documentar, fixar.
Visão geral dos ataques: [COMO-OS-ATAQUES-FUNCIONAM.md](../COMO-OS-ATAQUES-FUNCIONAM.md).

| # | Ataque | Status |
|---|---|---|
| 1 | [Controle de acesso ausente](01-controle-de-acesso.md) | documentado |
| 2 | [`tx.origin` / phishing](02-tx-origin.md) | documentado |
| 3 | [Reentrância](03-reentrancia.md) | documentado |
| 4 | [Overflow em `unchecked`](04-overflow-unchecked.md) | documentado |
| 5 | [Proxy não inicializado](05-proxy-nao-inicializado.md) | documentado |
| 6 | [Replay de assinatura](06-replay-de-assinatura.md) | documentado |
| 7 | [Inflação do primeiro depositor](07-inflacao-primeiro-depositor.md) | documentado |
| 8 | [Sanduíche / slippage](08-sanduiche-slippage.md) | documentado |
| 9 | [Oráculo spot + flash loan](09-oraculo-flash-loan.md) | documentado |
| 10 | [Liquidação abusiva](10-liquidacao-abusiva.md) | documentado |
| 11 | [Governança por flash loan](11-governanca-flash-loan.md) | documentado |
| 12 | [Reentrância somente-leitura](12-reentrancia-readonly.md) | documentado |

---

## Arquivos usados nos testes

Os caminhos abaixo saem da raiz do repositório. "Linhas" é o tamanho do arquivo hoje.

### Como as peças se encaixam

```mermaid
flowchart LR
    J["lab/scenarios/*.json<br/>(attack · fix · verify · live)"] -->|"run_scenario<br/>lab/scenario-lib.sh"| F["forge test<br/>test/exploits/*.t.sol"]
    F --> C["src/vulnerable · src/fixed<br/>src/exploits"]
    D["script/Deploy.s.sol"] -->|"implanta na rede local<br/>e grava broadcast/"| N["rede Kurtosis"]
    C --> D
    N --> L["lab/demo.sh · lab/exploit-manual.sh"]
    N --> S["shop/ (painéis + e2e)"]
    N --> W["wallet-lab/ (MetaMask)"]
```

O menu (`lab/menu.sh`) lê os cenários e roda o `attack`, o `fix` ou o `verify` de cada um. Os três
são comandos `forge test`: **offline**, sem rede. O campo `live` aponta para o jeito de rodar na rede
local.

### Infraestrutura compartilhada

| Arquivo | Linhas | Para que serve nos testes |
|---|---|---|
| [`foundry.toml`](../../foundry.toml) | 27 | Solidity 0.8.24, `via_ir`, remappings de `forge-std` e OpenZeppelin |
| [`lib/forge-std`](../../lib/forge-std) | - | `Test`, `console2`, `makeAddr`, `vm.prank`, `vm.expectRevert`, `vm.deal` |
| [`lib/openzeppelin-contracts`](../../lib/openzeppelin-contracts) | - | `Ownable` usado pelo contrato corrigido do ataque 1 |
| [`script/Deploy.s.sol`](../../script/Deploy.s.sol) | 109 | Implanta os contratos vulneráveis/corrigidos na rede local; grava `broadcast/` |
| [`lab/scenario-lib.sh`](../../lab/scenario-lib.sh) | 26 | `list_scenarios` e `run_scenario <id> <attack\|fix\|verify>` |
| [`lab/menu.sh`](../../lab/menu.sh) | 126 | Menu que lista os cenários e roda cada etapa |
| [`lab/chain-lib.sh`](../../lab/chain-lib.sh) | 32 | Lê `RPC_URL`/`CHAIN_ID` e resolve a chave de uma conta do laboratório (`key_of`) |
| [`lab/manage.sh`](../../lab/manage.sh) | 354 | Sobe rede, deploy e serviços (loja, Wallet Lab, painel) |
| `out/` e `broadcast/` | - | **Gerados** (`forge build` / deploy). A loja lê os ABIs/bytecodes de `out/` e os endereços de `broadcast/` |

### Ataque 1: controle de acesso ausente

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/vulnerable/UnprotectedTreasury.sol`](../../src/vulnerable/UnprotectedTreasury.sol) | 40 |
| Contrato corrigido | [`src/fixed/UnprotectedTreasuryFixed.sol`](../../src/fixed/UnprotectedTreasuryFixed.sol) | 29 |
| Teste Foundry | [`test/exploits/UnprotectedTreasury.t.sol`](../../test/exploits/UnprotectedTreasury.t.sol) (`test_AnyoneCanDrainVulnerableTreasury`, `test_OnlyOwnerCanDrainFixedTreasury`) | 46 |
| Cenário | [`lab/scenarios/controle_acesso.json`](../../lab/scenarios/controle_acesso.json) | 10 |
| Rede local (terminal) | [`lab/exploit-manual.sh`](../../lab/exploit-manual.sh) | 100 |
| Wallet Lab (MetaMask) | [`wallet-lab/index.html`](../../wallet-lab/index.html), [`wallet-lab/server.js`](../../wallet-lab/server.js) (botão **Atacar `withdrawAll()`**) | - |
| Loja | painel "Tesouraria" em [`shop/public/index.html`](../../shop/public/index.html) e [`shop/public/app.js`](../../shop/public/app.js); rota `/api/treasury` em [`shop/app/shop.js`](../../shop/app/shop.js) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`tesouraria: withdrawAll()...`) | - |
| Documento | [`01-controle-de-acesso.md`](01-controle-de-acesso.md) | - |

### Ataque 2: `tx.origin` / phishing

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/vulnerable/TxOriginWallet.sol`](../../src/vulnerable/TxOriginWallet.sol) | 28 |
| Contrato corrigido | [`src/fixed/TxOriginWalletFixed.sol`](../../src/fixed/TxOriginWalletFixed.sol) | 23 |
| Contrato atacante (isca) | [`src/exploits/PhishingAttacker.sol`](../../src/exploits/PhishingAttacker.sol) | 29 |
| Teste Foundry | [`test/exploits/TxOriginPhishing.t.sol`](../../test/exploits/TxOriginPhishing.t.sol) (`test_PhishingDrainsVulnerableWallet`, `test_PhishingFailsAgainstFixedWallet`) | 50 |
| Cenário | [`lab/scenarios/tx_origin.json`](../../lab/scenarios/tx_origin.json) | 10 |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (preparar vítima, atacar, corrigir) | 280 |
| Wallet Lab (MetaMask) | **não implementado**: o Wallet Lab só tem o ataque 1. O equivalente é o painel da loja | - |
| Loja (painel "Produtos grátis") | [`shop/public/index.html`](../../shop/public/index.html), [`shop/public/app.js`](../../shop/public/app.js); rotas `/api/phishing/*`, [`shop/app/shop.js`](../../shop/app/shop.js); [`shop/app/chain.js`](../../shop/app/chain.js) (`readArtifact`, conta #9) | - |
| Teste e2e da loja | [`shop/e2e/proofs.spec.js`](../../shop/e2e/proofs.spec.js) (`phishing: ...`) e [`shop/e2e/helpers.js`](../../shop/e2e/helpers.js) (`chainTools`, `deployContract`) | - |
| Documento | [`02-tx-origin.md`](02-tx-origin.md) | - |

### Ataque 3: Reentrância

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/vulnerable/ReentrancyVault.sol`](../../src/vulnerable/ReentrancyVault.sol) | 43 |
| Contrato corrigido | [`src/fixed/ReentrancyVaultFixed.sol`](../../src/fixed/ReentrancyVaultFixed.sol) | 46 |
| Contrato atacante | [`src/exploits/ReentrancyAttacker.sol`](../../src/exploits/ReentrancyAttacker.sol) | 48 |
| Teste Foundry | [`test/exploits/Reentrancy.t.sol`](../../test/exploits/Reentrancy.t.sol) (`test_ExploitDrainsVulnerableVault`, `test_ExploitFailsAgainstFixedVault`) | 77 |
| Cenário | [`lab/scenarios/reentrancia.json`](../../lab/scenarios/reentrancia.json) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 1: reentrância) | - |
| Wallet Lab (MetaMask) | **não implementado**: o Wallet Lab só tem o ataque 1. O equivalente é o painel da loja | - |
| Loja (painel "Cofre com reentrância") | [`shop/public/index.html`](../../shop/public/index.html), [`shop/public/app.js`](../../shop/public/app.js); rotas `/api/reentrancy/*`, [`shop/app/shop.js`](../../shop/app/shop.js); [`shop/app/chain.js`](../../shop/app/chain.js) (`vaults`, `ATTACK_SELECTOR`) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`reentrancy: ...`) | - |
| Documento | [`03-reentrancia.md`](03-reentrancia.md) | - |

### Ataque 4: Overflow em `unchecked`

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/vulnerable/UncheckedBatchToken.sol`](../../src/vulnerable/UncheckedBatchToken.sol) | 27 |
| Contrato corrigido | [`src/fixed/UncheckedBatchTokenFixed.sol`](../../src/fixed/UncheckedBatchTokenFixed.sol) | 21 |
| Contrato atacante | nenhum: chamada comum de `batchTransfer` | - |
| Teste Foundry | [`test/exploits/NewScenarios.t.sol`](../../test/exploits/NewScenarios.t.sol) (`UncheckedOverflowTest`) | - |
| Cenário | [`lab/scenarios/overflow_unchecked.json`](../../lab/scenarios/overflow_unchecked.json) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 5: overflow) | - |
| Loja (card "Overflow em unchecked") | [`shop/public/app.js`](../../shop/public/app.js) (tabela `ATTACKS`), [`shop/app/chain.js`](../../shop/app/chain.js) (`deployed`, `lab`) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`overflow: ...`) | - |
| Documento | [`04-overflow-unchecked.md`](04-overflow-unchecked.md) | - |

### Ataque 5: Proxy não inicializado

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/vulnerable/UninitializedProxy.sol`](../../src/vulnerable/UninitializedProxy.sol) | 48 |
| Contrato corrigido | [`src/fixed/UninitializedProxyFixed.sol`](../../src/fixed/UninitializedProxyFixed.sol) | 51 |
| Contrato atacante | nenhum: chamadas comuns de `initialize` e `sweep` | - |
| Teste Foundry | [`test/exploits/NewScenarios.t.sol`](../../test/exploits/NewScenarios.t.sol) (`UninitializedProxyTest`) | - |
| Cenário | [`lab/scenarios/proxy_nao_inicializado.json`](../../lab/scenarios/proxy_nao_inicializado.json) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 6: proxy) | - |
| Loja (card "Proxy não inicializado") | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.proxy`); rotas `/api/lab/artifact/*` e `/api/lab/proxy/attack` em [`shop/app/shop.js`](../../shop/app/shop.js) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`proxy: ...`) | - |
| Documento | [`05-proxy-nao-inicializado.md`](05-proxy-nao-inicializado.md) | - |

### Ataque 6: Replay de assinatura

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/vulnerable/SignatureReplayVault.sol`](../../src/vulnerable/SignatureReplayVault.sol) | 23 |
| Contrato corrigido | [`src/fixed/SignatureReplayVaultFixed.sol`](../../src/fixed/SignatureReplayVaultFixed.sol) | 26 |
| Contrato atacante | nenhum: reenvio da mesma assinatura | - |
| Teste Foundry | [`test/exploits/NewScenarios.t.sol`](../../test/exploits/NewScenarios.t.sol) (`SignatureReplayTest`) | - |
| Cenário | [`lab/scenarios/replay_assinatura.json`](../../lab/scenarios/replay_assinatura.json) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 7: replay) | - |
| Loja (card "Replay de assinatura") | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.replay`); rotas `/api/lab/replay/*` em [`shop/app/shop.js`](../../shop/app/shop.js); `signer` (conta #6) em [`shop/app/chain.js`](../../shop/app/chain.js) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`replay: ...`) | - |
| Documento | [`06-replay-de-assinatura.md`](06-replay-de-assinatura.md) | - |

### Ataque 7: Inflação do primeiro depositor

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/protocol/MiniVault.sol`](../../src/protocol/MiniVault.sol) (`MiniVaultVulnerable`) | 78 (arquivo) |
| Contrato corrigido | [`src/protocol/MiniVault.sol`](../../src/protocol/MiniVault.sol) (`MiniVaultFixed`) | (mesmo arquivo) |
| Contrato atacante | nenhum: `deposit(1)`, `transfer` ao vault, `redeem` | - |
| Teste Foundry | [`test/protocol/VaultInflation.t.sol`](../../test/protocol/VaultInflation.t.sol) | - |
| Cenário | [`lab/scenarios/inflacao_vault.json`](../../lab/scenarios/inflacao_vault.json) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 8: inflação) | - |
| Loja (card "Inflação do primeiro depositor") | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.vault`); rotas `/api/lab/vault/*` em [`shop/app/shop.js`](../../shop/app/shop.js) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`inflacao: ...`) | - |
| Documento | [`07-inflacao-primeiro-depositor.md`](07-inflacao-primeiro-depositor.md) | - |

### Ataque 8: Sanduíche / slippage

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/protocol/MiniSwapRouter.sol`](../../src/protocol/MiniSwapRouter.sol) (`MiniSwapRouterVulnerable`) | - |
| Contrato corrigido | [`src/protocol/MiniSwapRouter.sol`](../../src/protocol/MiniSwapRouter.sol) (`MiniSwapRouter`) | (mesmo arquivo) |
| Contrato atacante | nenhum: duas trocas da Eve (nome convencional do atacante, de *eavesdropper*) em volta da troca da vítima | - |
| Teste Foundry | [`test/protocol/SandwichAttack.t.sol`](../../test/protocol/SandwichAttack.t.sol) | - |
| Cenário | [`lab/scenarios/sanduiche.json`](../../lab/scenarios/sanduiche.json) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 9: sanduíche) e [`lab/mev.sh`](../../lab/mev.sh) (mempool real) | - |
| Loja (card "Sanduíche") | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.sandwich`); rotas `/api/lab/sandwich/*` em [`shop/app/shop.js`](../../shop/app/shop.js) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`sanduiche: ...`) | - |
| Documento | [`08-sanduiche-slippage.md`](08-sanduiche-slippage.md) | - |

### Ataque 9: Oráculo spot + flash loan

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/vulnerable/LendingPoolVulnerable.sol`](../../src/vulnerable/LendingPoolVulnerable.sol) | - |
| Contrato corrigido | [`src/fixed/LendingPoolFixed.sol`](../../src/fixed/LendingPoolFixed.sol) | - |
| Contrato atacante | [`src/exploits/FlashLoanOracleAttacker.sol`](../../src/exploits/FlashLoanOracleAttacker.sol) | - |
| Teste Foundry | [`test/exploits/FlashLoanOracleManipulation.t.sol`](../../test/exploits/FlashLoanOracleManipulation.t.sol) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 4: flash loan) | - |
| Loja (card "Oráculo spot + flash loan") | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.flash`); rota `/api/lab/flash/new` em [`shop/app/shop.js`](../../shop/app/shop.js) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`flash: ...`) | - |
| Documento | [`09-oraculo-flash-loan.md`](09-oraculo-flash-loan.md) | - |

### Ataque 10: Liquidação abusiva

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato (vulnerável: spot + close factor 100%; corrigido: TWAP + 50%) | [`src/protocol/MiniLend.sol`](../../src/protocol/MiniLend.sol), [`src/protocol/PriceSources.sol`](../../src/protocol/PriceSources.sol) | - |
| Contrato atacante | nenhum: venda na pool e `liquidate` | - |
| Teste Foundry | [`test/protocol/MiniLendOracle.t.sol`](../../test/protocol/MiniLendOracle.t.sol) | - |
| Cenário | [`lab/scenarios/liquidacao_abusiva.json`](../../lab/scenarios/liquidacao_abusiva.json) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 10: liquidação) | - |
| Loja (card "Liquidação abusiva") | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.liq`); rotas `/api/lab/liq/*` em [`shop/app/shop.js`](../../shop/app/shop.js) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`liquidacao: ...`) | - |
| Documento | [`10-liquidacao-abusiva.md`](10-liquidacao-abusiva.md) | - |

### Ataque 11: Governança por flash loan

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/vulnerable/SnapshotlessGovernor.sol`](../../src/vulnerable/SnapshotlessGovernor.sol) | - |
| Contrato corrigido | [`src/fixed/SnapshotGovernorFixed.sol`](../../src/fixed/SnapshotGovernorFixed.sol) | - |
| Contrato atacante | [`src/exploits/GovFlashAttacker.sol`](../../src/exploits/GovFlashAttacker.sol) | - |
| Teste Foundry | [`test/exploits/NewScenarios.t.sol`](../../test/exploits/NewScenarios.t.sol) (`GovernanceFlashLoanTest`) | - |
| Cenário | [`lab/scenarios/governanca_flashloan.json`](../../lab/scenarios/governanca_flashloan.json) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 11: governança) | - |
| Loja (card "Governança por flash loan") | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.gov`); rota `/api/lab/gov/new` em [`shop/app/shop.js`](../../shop/app/shop.js) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`governanca: ...`) | - |
| Documento | [`11-governanca-flash-loan.md`](11-governanca-flash-loan.md) | - |

### Ataque 12: Reentrância somente-leitura

| Camada | Arquivo | Linhas |
|---|---|---|
| Contrato vulnerável | [`src/vulnerable/ReadOnlyReentrancyPool.sol`](../../src/vulnerable/ReadOnlyReentrancyPool.sol) | - |
| Contrato corrigido | [`src/fixed/ReadOnlyReentrancyPoolFixed.sol`](../../src/fixed/ReadOnlyReentrancyPoolFixed.sol) | - |
| Contrato atacante | [`src/exploits/ReadOnlyReentrancyAttacker.sol`](../../src/exploits/ReadOnlyReentrancyAttacker.sol) | - |
| Teste Foundry | [`test/exploits/NewScenarios.t.sol`](../../test/exploits/NewScenarios.t.sol) (`ReadOnlyReentrancyTest`) | - |
| Cenário | [`lab/scenarios/reentrancia_readonly.json`](../../lab/scenarios/reentrancia_readonly.json) | - |
| Rede local (terminal) | [`lab/demo.sh`](../../lab/demo.sh) (opção 12: somente-leitura) | - |
| Loja (card "Reentrância somente-leitura") | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.ro`); rota `/api/lab/ro/new` em [`shop/app/shop.js`](../../shop/app/shop.js) | - |
| Teste e2e do painel | [`dashboard/e2e/attacks.spec.js`](../../dashboard/e2e/attacks.spec.js) (`readonly: ...`) | - |
| Documento | [`12-reentrancia-readonly.md`](12-reentrancia-readonly.md) | - |

### O que cada cenário declara

`lab/scenarios/controle_acesso.json`:
```json
{
  "attack": "forge test --match-path test/exploits/UnprotectedTreasury.t.sol --match-test test_AnyoneCanDrainVulnerableTreasury -vv",
  "fix":    "forge test --match-path test/exploits/UnprotectedTreasury.t.sol --match-test test_OnlyOwnerCanDrainFixedTreasury -vv",
  "verify": "forge test --match-path test/exploits/UnprotectedTreasury.t.sol",
  "live":   "./lab/exploit-manual.sh"
}
```
`lab/scenarios/tx_origin.json`:
```json
{
  "attack": "forge test --match-path test/exploits/TxOriginPhishing.t.sol --match-test test_PhishingDrainsVulnerableWallet -vv",
  "fix":    "forge test --match-path test/exploits/TxOriginPhishing.t.sol --match-test test_PhishingFailsAgainstFixedWallet -vv",
  "verify": "forge test --match-path test/exploits/TxOriginPhishing.t.sol",
  "live":   "./lab/demo.sh (opcao 2)"
}
```
`lab/scenarios/reentrancia.json`:
```json
{
  "attack": "forge test --match-path test/exploits/Reentrancy.t.sol --match-test test_ExploitDrainsVulnerableVault -vv",
  "fix":    "forge test --match-path test/exploits/Reentrancy.t.sol --match-test test_ExploitFailsAgainstFixedVault -vv",
  "verify": "forge test --match-path test/exploits/Reentrancy.t.sol",
  "live":   "./lab/demo.sh (opcao 1)"
}
```

### Comandos por camada

| Camada | Comando | Precisa de rede? |
|---|---|---|
| Foundry (um ataque) | `forge test --match-path test/exploits/<arquivo>.t.sol -vvvv` | não |
| Cenário pelo menu | `./lab/menu.sh` (ou `./lab/menu.sh --run <id> full`) | não (o `live` precisa) |
| Terminal na rede | `./lab/exploit-manual.sh` (ataque 1) · `./lab/demo.sh` (menu das demos; os ataques 4 a 8 são as opções 5 a 9; o 10, o 11 e o 12 são as opções 10, 11 e 12; o 9 é a opção 4) | sim |
| Wallet Lab | `./lab/wallet-lab.sh` → `http://127.0.0.1:8788` (ataque 1) | sim |
| Loja, e2e | em `shop/`: `npm run e2e:attack` / `npm run e2e:fixed` | sim (pagamento e painéis on-chain) |
