# Ataque 10: Liquidação abusiva (preço spot manipulável)

Nível: **sem contrato atacante.** Basta capital (ou um flash loan) para mover o preço de uma pool, e um
liquidante que chame `liquidate`. É o ataque típico contra mercados de empréstimo (estilo Compound/Aave) que
leem o preço do colateral numa AMM (*Automated Market Maker*: corretora descentralizada em que um pool de duas moedas define o preço pela razão das reservas).

## Resumo
Num mercado de empréstimo, o tomador deposita colateral (aqui, o token B) e pega emprestado outro token (A) até
75% do valor do colateral. Se a dívida passar de 80% do valor, **qualquer um** pode liquidar: paga a dívida e
recebe o colateral com 5% de bônus. A segurança depende de o **valor do colateral** ser o preço justo.

`MiniLend` do laboratório tem duas configurações (a diferença está só no construtor):

| | Vulnerável | Corrigido |
|---|---|---|
| Fonte de preço | `SpotPriceSource`: reservas atuais da pool | `TwapPriceSource`: média no tempo (5 min) |
| Close factor | 10.000 (liquida **100%** da dívida de uma vez) | 5.000 (no máximo **50%** por chamada) |

## Arquivos
| Camada | Arquivo |
|---|---|
| Contrato (as duas versões) | [`src/protocol/MiniLend.sol`](../../src/protocol/MiniLend.sol) |
| Fontes de preço | [`src/protocol/PriceSources.sol`](../../src/protocol/PriceSources.sol) (`SpotPriceSource`, `TwapPriceSource`) |
| Teste Foundry | [`test/protocol/MiniLendOracle.t.sol`](../../test/protocol/MiniLendOracle.t.sol) (`test_LiquidationAbuseOnSpotMarket`, `test_LiquidationAbuseFailsOnTwapMarket`) |
| Cenário | [`lab/scenarios/liquidacao_abusiva.json`](../../lab/scenarios/liquidacao_abusiva.json) |
| Terminal | [`lab/demo.sh`](../../lab/demo.sh) (opção 10) |
| Loja | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.liq`); rotas `/api/lab/liq/*` em [`shop/app/shop.js`](../../shop/app/shop.js) |
| Teste e2e | [`shop/e2e/proofs.spec.js`](../../shop/e2e/proofs.spec.js) (`liquidacao: ...`) |

## Passo a passo do ataque
Pool com 100.000 A / 100.000 B (1 B = 1 A). A vítima deposita 10.000 B e toma 7.000 A (70%: saudável).

| # | Quem | Ação | Efeito |
|---|---|---|---|
| 1 | vítima | `depositCollateral(10.000 B)` + `borrow(7.000 A)` | posição saudável (limite de liquidação: 80%) |
| 2 | Eve (nome convencional do atacante, de *eavesdropper*) | vende 15.000 B na pool | o preço spot de B cai de 1,00 para ≈ 0,76 A |
| 3 | mercado | recalcula: colateral = 10.000 × 0,76 = 7.560; dívida 7.000 = 93% | **passa dos 80%: a posição "virou" insolvente** |
| 4 | Eve | `liquidate(vítima, 7.000 A)` | paga 7.000 A e leva ≈ **9.716 B** de colateral (o bônus de 5% mais o preço manipulado) |

No corrigido, o passo 3 usa o TWAP: a pool ficou fora do preço por poucos segundos, então a média quase não muda,
a posição segue em ≈ 70% e o passo 4 reverte com `posicao saudavel`.

## Onde está o dinheiro?
A vítima nunca ficou insolvente de verdade (o preço justo continuava 1:1). Ela paga 7.000 A de dívida e perde 9.716 B de
colateral, que valiam 9.716 A ao preço justo: **perde ≈ 2.716 A** sem ter feito nada errado. Esse valor vai para a Eve
(bônus + diferença de preço); o custo dela é a perda de taxas e do impacto na pool, que ela recupera revendendo.

## Replicar no Foundry
```bash
forge test --match-path test/protocol/MiniLendOracle.t.sol -vv
```

## Replicar no terminal (rede local)
```bash
./lab/demo.sh   # opção 10 -> 1) Preparar -> 2) Atacar -> 3) Corrigir -> 2) Atacar de novo
```
"Corrigir" implanta um `MiniLend` novo com TWAP e close factor 50% sobre o **mesmo** par (a Eve antes devolve o que
tirou para o preço voltar a ≈ 1:1). No vulnerável o colateral da vítima cai de 10.000 B para ≈ 283 B; no corrigido
a liquidação reverte com "posicao saudavel".

## Replicar na loja (carteira real do visitante)
1. Gere uma carteira; modo **vulnerável**. Card **Liquidação abusiva**: *Preparar* (~1 min na rede de 12 s),
   *Abrir minha posição* (3 txs suas), *1) Eve vende 15.000 B*, *2) Eve tenta liquidar*.
2. A tabela mostra o preço do colateral caindo e "posição liquidável? SIM"; depois, o colateral quase zerado.
3. Troque para **corrigido** e repita: o preço (TWAP) quase não muda e a liquidação reverte.

Observação: o TWAP protege porque o laboratório espera alguns blocos entre o deploy e o ataque. Numa pool com
TWAP de janela curta e pouco tempo decorrido, o ataque ainda seria possível; por isso a janela deve ser longa.

## Como foi validado
- `forge test`: os testes de liquidação passam (vulnerável explora, TWAP reverte).
- e2e: `liquidacao:` explora em `e2e:attack` e é bloqueado em `e2e:fixed`.
- terminal: opção 10 do `demo.sh` (vulnerável: 10.000 → 283 B; corrigido: reverte).
- navegador: card nos dois modos, sem erros de página.

## Correção
- Preço por **TWAP** longo ou oráculo externo (Chainlink/Pyth), nunca pelo spot de uma pool na mesma transação.
- **Close factor** (50%): limita quanto de uma posição pode ser liquidado de uma vez, reduzindo o estrago de um erro de preço.
- Boas práticas: bônus de liquidação moderado, limites de desvio entre oráculos e pausa quando o preço se move demais.

## Caso real
Mango Markets (out/2022): manipulação do preço do próprio token usado como colateral permitiu tomar emprestado e
retirar ≈ 114 milhões de dólares. Vários protocolos de empréstimo sofreram liquidações em massa após manipulações de
preço em pools rasas (ex.: eventos de 2020 com a Synthetix e a Compound).

## Checklist de auditoria
- [ ] O preço do colateral não vem do spot de uma pool na mesma transação (TWAP longo ou oráculo externo).
- [ ] Existe close factor e o bônus de liquidação é limitado.
- [ ] Há teste que move a pool e confirma que posições saudáveis não podem ser liquidadas.
- [ ] Pools rasas não servem de fonte de preço para colaterais valiosos.
