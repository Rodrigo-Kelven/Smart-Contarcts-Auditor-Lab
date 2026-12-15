# Ataque 4: Overflow em `unchecked`

Nível: **não precisa de contrato atacante nem de saldo**. Basta uma carteira comum chamando uma função
pública com os argumentos certos. Aparece em tokens com `batchTransfer`/`multiSend` e em qualquer código
que usa `unchecked` para "economizar gás" sobre valores que o usuário controla (caso real: BeautyChain,
2018, com `batchTransfer` que criou 2^255 tokens do nada).

## Resumo
Desde o Solidity 0.8, somar, subtrair e multiplicar **revertem** quando o resultado não cabe em `uint256`.
Dentro de um bloco `unchecked { ... }` essa proteção some e o número "dá a volta", como o odômetro de um
carro que passa de 999999 e volta para 000000.

`UncheckedBatchToken.batchTransfer(receivers, value)` calcula o total do lote com `unchecked`:

```solidity
uint256 total;
unchecked { total = receivers.length * value; }   // BUG: overflow silencioso
require(balanceOf[msg.sender] >= total, "saldo insuficiente");
balanceOf[msg.sender] -= total;
for (uint256 i; i < receivers.length; i++) balanceOf[receivers[i]] += value;
```

Com **2 receptores** e `value = 2^255`, o total é `2 × 2^255 = 2^256`. Esse número não cabe em `uint256`
(o máximo é `2^256 - 1`) e vira **0**. A partir daí:

1. `require(saldo >= 0)` passa, mesmo com saldo zero.
2. `balanceOf[eu] -= 0` não tira nada de ninguém.
3. O laço soma `2^255` para **cada** receptor.

Resultado: dois endereços com `2^255` tokens cada, criados do nada, sem que ninguém tenha perdido um token.

Analogia: um caixa que confere o troco com uma calculadora de 8 dígitos. Se a conta passa de 99.999.999, o
visor volta para 0, o caixa acha que o cliente não deve nada e entrega a mercadoria.

## Arquivos
| Papel | Arquivo |
|---|---|
| Vulnerável | `src/vulnerable/UncheckedBatchToken.sol` (bug: `unchecked` no total do lote) |
| Corrigido | `src/fixed/UncheckedBatchTokenFixed.sol` (mesma conta, sem `unchecked`) |
| Atacante | nenhum contrato: é uma chamada comum de `batchTransfer` |
| Teste Foundry | `test/exploits/NewScenarios.t.sol` (`UncheckedOverflowTest`) |
| Deploy | `script/Deploy.s.sol` (os dois tokens, supply 0) |
| Cenário | `lab/scenarios/overflow_unchecked.json` |
| Terminal | `lab/demo.sh` (opção 5) |
| Loja | card "Overflow em unchecked" (`shop/public/app.js`, tabela `ATTACKS`); alvos de `shop/app/chain.js` (`lab()`) |
| Prova e2e | `shop/e2e/proofs.spec.js` (`overflow: ...`) |

## Por que a correção é uma linha
```solidity
uint256 total = receivers.length * value; // sem unchecked: reverte em overflow (Panic 0x11)
```
O compilador insere a checagem de estouro sozinho. O custo é um pouco de gás por multiplicação; só vale
tirar essa proteção quando há **prova local** de que o valor não estoura (ex.: `i++` em um laço limitado por
`array.length`), nunca sobre um número que veio do usuário.

## Passo a passo do ataque
1. O atacante tem saldo 0 no token.
2. Chama `batchTransfer([r1, r2], 2^255)`. Os receptores são endereços novos a cada tentativa, porque
   `balanceOf[r] += value` **é checado**: reusar `r1` somaria `2^255 + 2^255` e reverteria na segunda vez.
3. `total` estoura e vira 0; o `require` passa; nenhum saldo é descontado.
4. `r1` e `r2` passam a ter `2^255` cada. O atacante pode vender esses tokens no mercado, esvaziar um pool
   ou minerar votos de governança.

## Replicar no Foundry
```bash
forge test --match-contract UncheckedOverflowTest -vv
```
- `test_UncheckedOverflowMintsTokens`: o atacante (saldo 0) manda o lote e cada receptor fica com `2^255`.
- `test_UncheckedOverflowFailsAgainstFixed`: a mesma chamada reverte com Panic 0x11.

`[PASS]` no vulnerável = o ataque funcionou. `[PASS]` no corrigido = o ataque foi barrado.

## Replicar no terminal (rede local)
```bash
./lab/demo.sh        # opção 5: overflow em unchecked
```
Dentro do submenu: **2** ataca o alvo atual (vulnerável: transação confirmada e o receptor 1 passa a ter
2^255; o saldo do atacante continua 0), **3** troca o alvo para o token corrigido, **2** de novo para ver a
transação **reverter** (`panic: arithmetic underflow or overflow (0x11)`).
Também está no menu: `./lab/menu.sh` → cenário `overflow_unchecked`.

## Replicar na loja (carteira real do visitante)
Painel **🔢 Overflow em unchecked** da loja (`http://127.0.0.1:3001`). Precisa dos contratos novos do
`Deploy.s.sol`: reimplante o laboratório se a chain é anterior a este ataque.

1. Conecte uma carteira (MetaMask ou "gerar carteira").
2. **Atacar: batchTransfer([r1, r2], 2^255) sem ter saldo**: o log explica a conta, o painel simula com
   `eth_call` (mostra o motivo do revert no modo corrigido) e envia a tx.
3. A tabela mostra o seu saldo (continua 0) e o do receptor 1.

| Modo do seletor "Contratos" | Resultado |
|---|---|
| 🔓 vulneráveis | tx confirmada; receptor 1 com `2^255 (criado do nada)` |
| 🔒 corrigidos | simulação já avisa `panic: ... (0x11)`; tx revertida; receptor 1 com 0 |

## Como foi validado
- Foundry: os dois testes passam.
- Terminal: `demo.sh` opção 5 contra um `anvil` local: vulnerável confirma e cria `2^255` para o receptor,
  corrigido reverte com `0x11`.
- Loja, e2e: `proofs.spec.js` envia `batchTransfer([r1, r2], 2^255)` (receptores aleatórios a cada execução) com gás fixo. Esperado:
  `receipt.status == success` e `balanceOf >= 2^255` em `SHOP_MODE=vulnerable`; tx revertida em `fixed`.
  `cd shop && npm run e2e:attack -- --grep overflow` e `npm run e2e:fixed -- --grep overflow`.
- Navegador (painel com carteira gerada): vulnerável mostra "Explorado", corrigido mostra "Bloqueado".

## Correção
Remover o `unchecked` do total (feito em `UncheckedBatchTokenFixed`). Defesa em profundidade:
- validar entradas (`receivers.length` máximo, `value > 0`);
- usar `SafeMath`/Solidity 0.8 para qualquer conta sobre valores do usuário;
- rodar fuzzing/invariantes no Foundry (`totalSupply == soma dos saldos`), que pega esse bug em segundos.

## Caso real
**BeautyChain (BEC), abril de 2018**: `batchTransfer` multiplicava `receivers.length * value` sem checagem.
O atacante usou `value = 2^255` e criou `2^255` tokens em duas contas; as exchanges suspenderam o token e o
preço caiu a praticamente zero.

## Checklist de auditoria
- Todo `unchecked` tem um comentário provando por que não estoura?
- Algum operando do `unchecked` vem de calldata (valor, tamanho de array, índice)?
- O total é conferido **antes** de qualquer escrita de estado?
- Existe invariante de soma de saldos nos testes?

## Fixação
- `unchecked` não é otimização gratuita: é você assumindo o papel do compilador.
- Se um número é controlado pelo usuário, ele estoura; faça a conta checada.
- Um `require` sobre um valor que já estourou não protege nada.
