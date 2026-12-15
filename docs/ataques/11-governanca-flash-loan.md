# Ataque 11: Governança por flash loan (voto sem snapshot)

Nível: **contrato atacante** (`GovFlashAttacker`), sem capital: os tokens de voto vêm de um flash loan e voltam na
mesma transação. É o ataque que tomou o tesouro de vários DAOs, como o Beanstalk (abril de 2022, ≈ 182 milhões de dólares).

## Resumo
Num DAO, quem tem tokens de governança vota em propostas, e uma proposta aprovada **executa** algo (aqui, enviar o
tesouro a um beneficiário). Se o peso do voto é o saldo de tokens **no momento do voto**, qualquer um pode
**alugar** poder de voto por uma transação:

1. pega tokens emprestados num flash loan;
2. vota (o saldo emprestado conta) e **executa** a proposta, que passa o quórum;
3. devolve os tokens. Fim: nenhum capital próprio, tesouro tomado.

`SnapshotlessGovernor.vote` soma `token.balanceOf(msg.sender)` agora. A correção (`SnapshotGovernorFixed`) soma o
saldo **no bloco do snapshot** (criação da proposta) via `getPastVotes`, e só abre a votação em um bloco depois.

## Arquivos
| Camada | Arquivo |
|---|---|
| Contrato vulnerável | [`src/vulnerable/SnapshotlessGovernor.sol`](../../src/vulnerable/SnapshotlessGovernor.sol) |
| Contrato corrigido | [`src/fixed/SnapshotGovernorFixed.sol`](../../src/fixed/SnapshotGovernorFixed.sol) (`SnapshotGovernorFixed`, `GovTokenVotes`) |
| Apoio | [`SimpleFlashLender`](../../src/mocks/SimpleFlashLender.sol) |
| Contrato atacante | [`src/exploits/GovFlashAttacker.sol`](../../src/exploits/GovFlashAttacker.sol) |
| Teste Foundry | [`test/exploits/NewScenarios.t.sol`](../../test/exploits/NewScenarios.t.sol) (`GovernanceFlashLoanTest`) |
| Cenário | [`lab/scenarios/governanca_flashloan.json`](../../lab/scenarios/governanca_flashloan.json) |
| Terminal | [`lab/demo.sh`](../../lab/demo.sh) (opção 11) |
| Loja | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.gov`); rota `/api/lab/gov/new` em [`shop/app/shop.js`](../../shop/app/shop.js) |
| Teste e2e | [`shop/e2e/proofs.spec.js`](../../shop/e2e/proofs.spec.js) (`governanca: ...`) |

## Passo a passo do ataque
Quórum: 600 GOV. Um terceiro tem 400 GOV (não basta sozinho). O flash lender tem 1.000 GOV. Tesouro: 2 ETH.
O atacante tem **0 GOV**.

| # | Quem | Ação | Efeito |
|---|---|---|---|
| 1 | atacante | implanta `GovFlashAttacker(lender, governor)` | contrato que vai receber o tesouro |
| 2 | atacante | `propose(meu contrato)` | proposta #0 com 0 votos (qualquer um pode propor) |
| 3 | atacante | `attack(0, 1.000 GOV)`: flash loan → `vote` → `execute` → devolve | **vulnerável:** voto pesa 1.000 ≥ 600; o governor envia 2 ETH ao contrato do atacante |
| 3' | atacante | mesma chamada no governor corrigido | voto pesa `getPastVotes(atacante, snapshot) = 0`; `execute` reverte com `sem quorum` |

## Onde está o dinheiro?
É dinheiro de verdade: os **2 ETH do tesouro** saem do governor para o contrato do atacante. Os 1.000 GOV são só uma
alavanca temporária e voltam ao lender dentro da mesma transação (o lender não perde nada). Por isso o ataque não
precisa de capital.

## Replicar no Foundry
```bash
forge test --match-path test/exploits/NewScenarios.t.sol --match-contract GovernanceFlashLoanTest -vv
```

## Replicar no terminal (rede local)
```bash
./lab/demo.sh   # opção 11 -> 1) Preparar -> 2) Atacar -> 3) Corrigir -> 2) Atacar de novo
```
No vulnerável o tesouro vai de 2 ETH para 0 e o contrato da Eve (nome convencional do atacante, de *eavesdropper*) fica com 2 ETH. Depois de "Corrigir" (token com
checkpoints + governor com snapshot, com tesouro novo de 2 ETH) a tx reverte com `sem quorum`.

## Replicar na loja (carteira real do visitante)
1. Gere uma carteira; modo **vulnerável**. Card **Governança por flash loan**: *Preparar* (~30 s), *Implantar o
   contrato atacante e criar a proposta*, *Atacar*.
2. A tabela mostra o tesouro (2 ETH) passando para o seu contrato, com 0 GOV na sua carteira.
3. Troque para **corrigido** e repita: o ataque reverte e o tesouro segue com 2 ETH.

Observação: no corrigido o voto só abre um bloco depois da proposta. Na rede de blocos por tempo o painel espera o
próximo bloco antes de atacar e a simulação mostra `sem quorum`. Numa rede que só minera com transações (anvil) a
simulação ainda roda no bloco da proposta e mostra `votacao ainda nao abriu`; a tx real reverte com `sem quorum`.

## Como foi validado
- `forge test`: `GovernanceFlashLoanTest` (2 testes) passa.
- e2e: `governanca:` explora em `e2e:attack` e é bloqueado em `e2e:fixed`.
- terminal: opção 11 (vulnerável: tesouro 2 → 0 ETH; corrigido: `sem quorum`).
- navegador: card nos dois modos, sem erros de página.

## Correção
```solidity
// votos lidos no bloco do snapshot (criação da proposta), não agora
p.votes += token.getPastVotes(msg.sender, p.snapshot);
require(block.number > p.snapshot, "votacao ainda nao abriu");
```
- Use `ERC20Votes` (OpenZeppelin) com `getPastVotes`, e Governor com **votingDelay** (>= 1 bloco) e **votingPeriod**.
- **Timelock** entre aprovação e execução (dias): dá tempo de reagir e impede "propor, votar e executar" na mesma tx.
- O snapshot sozinho não cobre quem **compra** tokens antes da proposta; quórum alto, delegação e timelock reduzem o risco.

## Caso real
Beanstalk (abril de 2022): o atacante pegou um flash loan de ≈ 1 bilhão de dólares em tokens, obteve a maioria de
votos de uma proposta de emergência (BIP-18) que podia executar na hora, e drenou ≈ 182 milhões de dólares do protocolo.

## Checklist de auditoria
- [ ] O peso do voto vem de um snapshot passado (`getPastVotes`), nunca de `balanceOf`.
- [ ] Há atraso de votação (>= 1 bloco) e timelock antes da execução.
- [ ] Propostas de emergência/execução imediata não ignoram essas proteções.
- [ ] Há teste com flash loan tentando votar e executar na mesma transação.
