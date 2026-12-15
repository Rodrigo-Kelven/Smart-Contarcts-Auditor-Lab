# Ataque 8: Sanduíche / slippage ignorado (MEV)

Nível: **sem contrato atacante.** O atacante só precisa ver a troca da vítima antes de ela ser minerada
(mempool público) e enviar duas transações suas, uma antes e outra depois. É a forma mais comum de MEV (*Maximal Extractable Value*: lucro de quem insere ou reordena transações num bloco)
("valor extraível por mineradores/validadores e bots") em DEXs como Uniswap e PancakeSwap.

## Resumo
Quem troca tokens num AMM (*Automated Market Maker*: corretora descentralizada em que um pool de duas moedas define o preço pela razão das reservas) (`x · y = k`) informa **quanto aceita receber no mínimo** (`amountOutMin`) e até
**quando** a ordem vale (`deadline`). Sem esses limites a troca executa ao preço que estiver no bloco, e um
bot pode piorar esse preço de propósito:

1. **Front-run:** o bot compra o token que a vítima quer, com muito capital. O pool fica com mais do token que
   ele pagou e menos do que a vítima quer, então o preço sobe.
2. **A troca da vítima executa** a um preço pior (e empurra o preço ainda mais para cima).
3. **Back-run:** o bot vende tudo o que comprou, já no preço inflado, e fica com a diferença.

`MiniSwapRouterVulnerable.swapExactTokensForTokens` aceita os parâmetros `amountOutMin` e `deadline`, mas **não
os verifica**. O `MiniSwapRouter` corrigido exige `block.timestamp <= deadline` ("deadline expirado") e
`amountOut >= amountOutMin` ("slippage excedido").

## Arquivos
| Camada | Arquivo |
|---|---|
| Contrato vulnerável | [`src/protocol/MiniSwapRouter.sol`](../../src/protocol/MiniSwapRouter.sol) (`MiniSwapRouterVulnerable`) |
| Contrato corrigido | [`src/protocol/MiniSwapRouter.sol`](../../src/protocol/MiniSwapRouter.sol) (`MiniSwapRouter`) |
| Teste Foundry | [`test/protocol/SandwichAttack.t.sol`](../../test/protocol/SandwichAttack.t.sol) |
| Terminal com mempool real | [`lab/mev.sh`](../../lab/mev.sh) (`ROUTER=fixed` para o corrigido) |
| Terminal passo a passo | [`lab/demo.sh`](../../lab/demo.sh) (opção 9) |
| Loja | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.sandwich`); rotas `/api/lab/sandwich/*` em [`shop/app/shop.js`](../../shop/app/shop.js) |
| Teste e2e | [`shop/e2e/proofs.spec.js`](../../shop/e2e/proofs.spec.js) (`sanduiche: ...`) |

## Passo a passo do ataque
Pool com 100.000 A e 100.000 B; a vítima troca 10.000 A por B e aceita receber ao menos 98% da cotação.

| # | Quem | Ação | Efeito |
|---|---|---|---|
| 0 | vítima | pede cotação: 10.000 A ≈ 9.066 B | `minOut` = 98% ≈ 8.884 B |
| 1 | Eve (nome convencional do atacante, de *eavesdropper*) | troca 40.000 A por B | pool com 140.000 A / ~71.400 B: B ficou mais caro |
| 2 | vítima | `swap(10.000 A, minOut)` | **vulnerável:** recebe ≈ 4.752 B, quase metade, e passa. **corrigido:** reverte "slippage excedido" |
| 3 | Eve | vende todo o B comprado | termina com ≈ 44.804 A (**lucro ≈ 4.804 A**); no corrigido termina com ≈ 39.828 A (**perde ≈ 171 A em taxas**) |

Os valores vêm da execução real (loja e terminal); mudam um pouco conforme o estado do pool.

## Onde está o dinheiro?
Diferente do ataque 4, aqui **o dinheiro existe e sai de verdade**: a Eve termina com mais A do que começou e
esse A veio do pool, **pago pela vítima**. A vítima entrega 10.000 A e leva ≈ 4.752 B em vez de ≈ 9.066 B: a
diferença (≈ 4.300 B) fica no pool e é o que a Eve retira no back-run. Nenhum ETH aparece: tudo se passa em
tokens, e o prejuízo é invisível se a vítima só olhar "recebi B".

## Replicar no Foundry
```bash
forge test --match-path test/protocol/SandwichAttack.t.sol -vv
```
O teste `test_SandwichStealsFromVictimOnVulnerableRouter` mostra o lucro da Eve; `test_SandwichRevertsOnFixedRouter`
mostra a reversão com "slippage excedido".

## Replicar no terminal (rede local)
```bash
./lab/demo.sh        # opção 9 -> 1) Preparar vítima -> 2) Atacar -> 3) Corrigir -> 2) Atacar de novo
./lab/mev.sh         # versão com bot de mempool real (ROUTER=fixed para o roteador corrigido)
```
A opção 9 cria tokens A/B, o par e o roteador vulnerável com a wallet escolhida, e a conta atacante (Eve) executa
front-run, troca da vítima e back-run em sequência. "Corrigir" implanta o roteador corrigido sobre a **mesma**
fábrica e o **mesmo** pool (o par é compartilhado). Ataque de novo: a troca da vítima reverte e a Eve perde taxas.

## Replicar na loja (carteira real do visitante)
1. Gere uma carteira na loja e escolha **vulnerável** no seletor "Contratos".
2. Card **Sanduíche**: *Preparar* (recebe 10.000 A), *1) Eve compra*, *2) Minha troca*, *3) Eve vende*.
3. Vulnerável: o log mostra "o roteador ignorou o meu limite" e o lucro da Eve. Troque para **corrigido**, repita
   e veja "slippage excedido" e a Eve com prejuízo.

O painel executa os três passos em sequência e deterministicamente para você ver cada efeito; num mempool real
os dois passos da Eve são transações enviadas com gasPrice maior e menor para ficar antes e depois da sua
(é o que `lab/mev.sh` faz).

## Mercado vivo (aba Pools do painel)

Na aba **🔄 Pools** do painel (`:8787`) há um mercado AMM com vários tokens e pools, com bots configuráveis fazendo swaps com `amountOutMin = 0`: é o cenário realista em que um sanduíche é lucrativo. O card do ataque na aba **⚔️ Ataques** do painel continua usando um mercado isolado e determinístico para a demonstração.

## Como foi validado
- `forge test` do `SandwichAttack.t.sol`: 3 testes passam.
- e2e do painel (`dashboard/`): `sanduiche:` explora no modo vulnerável (`e2e:attack`) e é bloqueado no corrigido (`e2e:fixed`).
- terminal: opção 9 do `demo.sh` (vulnerável: Eve lucra; corrigido: reverte "slippage excedido").
- navegador: card nos dois modos.

## Correção
```solidity
require(block.timestamp <= deadline, "deadline expirado");
require(amountOut >= amountOutMin,   "slippage excedido");
```
- O `amountOutMin` precisa ser calculado **fora da cadeia**, a partir de uma cotação independente, e com tolerância
  pequena. Um `amountOutMin = 0` anula a proteção.
- O `deadline` evita que uma ordem esquecida seja executada horas depois a um preço ruim.
- Na prática: carteiras com **RPC privado** (Flashbots Protect, MEV Blocker) mantêm a transação fora do mempool público, e
  *batch auctions* (CoW Swap) eliminam a ordem entre transações.
- Limite: o slippage protege contra o preço **pior que o aceito**; dentro da tolerância o bot ainda pode extrair
  um pouco. Quanto menor o limite, menos sobra para ele (e mais trocas revertem).

## Caso real
Bots de sanduíche extraem centenas de milhões de dólares por ano na Ethereum, a maior parte de usuários com
tolerância de slippage de 3 a 5% (ou "sem limite") em pares de baixa liquidez. Um caso conhecido é o de 2023,
em que um operador de bots de sanduíche foi ele próprio atacado por um validador que reordenou o bloco.

## Checklist de auditoria
- [ ] Toda função de troca verifica `amountOutMin` e `deadline` (e não os ignora nem recebe `0` fixo).
- [ ] Contratos que trocam em nome do usuário (agregadores, vaults) não fixam slippage em 0 ou 100%.
- [ ] O limite mínimo vem de uma cotação confiável (oráculo/TWAP), não do mesmo pool que está sendo trocado.
- [ ] A interface recomenda RPC privado ou mostra o impacto no preço antes de assinar.
