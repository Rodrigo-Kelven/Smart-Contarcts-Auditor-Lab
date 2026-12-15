# Ataque 9: Oráculo spot + flash loan

Nível: **contrato atacante** (`FlashLoanOracleAttacker`), mas **sem capital**: o dinheiro do ataque é emprestado
e devolvido na mesma transação. É a família de ataques que drenou, entre outros, bZx (2020), Harvest (2020),
Cream (2021) e Mango (2022): o protocolo confia num preço que o atacante consegue mover.

## Resumo
Um pool de empréstimo calcula quanto cada usuário pode tomar emprestado a partir do valor do colateral. Se o
"preço" vem das **reservas atuais de uma AMM (*Automated Market Maker*: corretora descentralizada em que um pool de duas moedas define o preço pela razão das reservas)** (preço *spot*), ele é só uma razão `reservaB / reservaA` e pode ser
alterado por qualquer swap grande, dentro da própria transação. Um **flash loan** dá esse capital grande de graça,
desde que seja devolvido antes do fim da transação.

`LendingPoolVulnerable.maxBorrowable` lê `priceSource.getSpotPrice()` ao vivo. O `LendingPoolFixed` lê um
`ExternalPriceOracle` que a AMM não consegue mover.

## Arquivos
| Camada | Arquivo |
|---|---|
| Contrato vulnerável | [`src/vulnerable/LendingPoolVulnerable.sol`](../../src/vulnerable/LendingPoolVulnerable.sol) |
| Contrato corrigido | [`src/fixed/LendingPoolFixed.sol`](../../src/fixed/LendingPoolFixed.sol) |
| Contratos de apoio | [`SimpleAMM`](../../src/mocks/SimpleAMM.sol), [`SimpleFlashLender`](../../src/mocks/SimpleFlashLender.sol), [`ExternalPriceOracle`](../../src/mocks/ExternalPriceOracle.sol) |
| Contrato atacante | [`src/exploits/FlashLoanOracleAttacker.sol`](../../src/exploits/FlashLoanOracleAttacker.sol) |
| Teste Foundry | [`test/exploits/FlashLoanOracleManipulation.t.sol`](../../test/exploits/FlashLoanOracleManipulation.t.sol) |
| Terminal | [`lab/demo.sh`](../../lab/demo.sh) (opção 4) |
| Loja | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.flash`); rota `/api/lab/flash/new` em [`shop/app/shop.js`](../../shop/app/shop.js) |
| Teste e2e | [`shop/e2e/proofs.spec.js`](../../shop/e2e/proofs.spec.js) (`flash: ...`) |

## Passo a passo do ataque
AMM com 100.000 A / 100.000 B (preço 1:1), pool de empréstimo com 50.000 A e flash lender com 200.000 A.
Tudo acontece dentro de **uma** chamada `attack(20.000 A)`:

| # | Ação | Efeito |
|---|---|---|
| 1 | flash loan de 20.000 A | o atacante tem 20.000 A, que deve devolver no fim |
| 2 | vende 20.000 A na AMM | recebe ≈ 16.667 B; o preço de A despenca (≈ 0,69 B por A) |
| 3 | deposita esses B como colateral no pool | o pool avalia o colateral pelo preço spot manipulado |
| 4 | `borrow(maxBorrowable)` | como A "vale pouco", cada B compra muito A: leva **24.000 A** do pool |
| 5 | devolve 20.000 A ao lender | o flash loan está quitado |
| 6 | envia o que sobrou ao beneficiário | **lucro de 4.000 A**, sem capital próprio |

O colateral (≈ 16.667 B) fica preso no pool e a dívida nunca é paga: o pool perdeu 24.000 A e ganhou B que
ficaram baratos na AMM manipulada. Quem perde é quem depositou liquidez no pool.

## Onde está o dinheiro?
É dinheiro de verdade: os 24.000 A saem do pool de empréstimo (liquidez dos depositantes). 20.000 A pagam o
flash loan (o lender não perde nada) e **4.000 A** são o lucro do atacante. Em produção o lucro cai em ETH/stablecoins
depois de uma venda do token roubado.

## Replicar no Foundry
```bash
forge test --match-path test/exploits/FlashLoanOracleManipulation.t.sol -vv
```

## Replicar no terminal (rede local)
```bash
./lab/demo.sh   # opção 4 -> 2) Atacar (explora) -> 3) Corrigir -> 2) Atacar de novo (reverte)
```
No pool vulnerável a liquidez vai de 50.000 para 26.000 A e o atacante fica com 4.000 A. Depois de "Corrigir"
(troca para o pool com oráculo externo) a mesma transação reverte com "sem fundos para quitar o flash loan".

## Replicar na loja (carteira real do visitante)
1. Gere uma carteira; modo **vulnerável**. No card **Oráculo spot + flash loan**: *Preparar* (cria AMM, lender e pool
   novos, ~30 s na rede de 12 s), *Implantar o contrato atacante* (a sua carteira é o beneficiário), *Atacar*.
2. A tabela mostra a liquidez do pool caindo, o preço spot da AMM despencando e o seu saldo de A subindo.
3. Troque para **corrigido**, repita: a simulação mostra "sem fundos para quitar o flash loan", a tx reverte e nada muda.

## Como foi validado
- `forge test`: os 2 testes passam (explora o vulnerável; reverte no corrigido).
- e2e: `flash:` explora em `e2e:attack` e é bloqueado em `e2e:fixed`.
- terminal: opção 4 do `demo.sh` (50.000 → 26.000 A; depois do fix, reverte).
- navegador: card nos dois modos, sem erros de página.

## Correção
```solidity
// em vez de: priceSource.getSpotPrice()  (reservas da AMM, movíveis em uma tx)
uint256 price = oracle.priceAInB1e18();   // oráculo externo (Chainlink) ou TWAP de vários blocos
```
- **Nunca** use o preço spot de uma AMM como oráculo para empréstimo, liquidação ou mint. Use Chainlink/Pyth ou um
  **TWAP** de janela longa (a manipulação precisaria durar vários blocos e custaria muito).
- Verifique frescor do preço (`updatedAt`), limites de desvio e *circuit breakers*.
- Limite: um TWAP curto em pool com pouca liquidez ainda pode ser manipulado com capital suficiente; o oráculo
  externo do laboratório é um preço fixo, só para mostrar a ideia.

## Caso real
Harvest Finance (out/2020): flash loan + manipulação do preço USDC/USDT numa pool Curve, ≈ 24 milhões de dólares
em um ataque que se repetiu em dezenas de transações. bZx (fev/2020) foi o primeiro grande caso com flash loan.

## Checklist de auditoria
- [ ] Nenhum preço usado em empréstimo/liquidação/mint vem de reservas de AMM na mesma transação.
- [ ] O oráculo é externo (Chainlink/Pyth) ou TWAP com janela adequada, com verificação de frescor.
- [ ] Operações sensíveis ao preço não podem ser feitas e desfeitas dentro da mesma transação sem limite.
- [ ] Há teste com flash loan que tenta mover o preço e confirma que a conta não fecha.
