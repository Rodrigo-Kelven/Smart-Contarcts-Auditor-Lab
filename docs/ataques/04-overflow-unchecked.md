# Ataque 4: Overflow em `unchecked`

Nível: **não precisa de contrato atacante nem de saldo**. Basta uma carteira comum chamando uma função
pública com os argumentos certos. Aparece em tokens com `batchTransfer`/`multiSend` e em qualquer código
que usa `unchecked` para "economizar gás" sobre valores que o usuário controla (caso real: BeautyChain,
2018, com `batchTransfer` que criou 2^255 tokens do nada).

## Resumo
Desde o Solidity 0.8, somar, subtrair e multiplicar **revertem** quando o resultado não cabe em `uint256`.
Dentro de um bloco `unchecked { ... }` essa proteção some e o número "dá a volta", como o odômetro de um
carro que passa de 999999 e volta para 000000.

`UncheckedBatchToken` permite enviar tokens a várias pessoas de uma vez com
`batchTransfer(receivers, value)`:
- `receivers`: a lista de quem vai receber.
- `value`: quanto **cada** pessoa recebe.

Para saber se o remetente tem saldo, o contrato calcula `total = quantidade_de_pessoas * valor_de_cada_uma`.
Para economizar gás, o programador pôs essa multiplicação num bloco `unchecked`, que desliga o "fiscal"
de estouro do Solidity (teto de `2^256 - 1`). Ou seja, o total do lote é calculado com `unchecked`:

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

## Explicação didática

### A analogia do odômetro
Pense no marcador de quilometragem de um carro antigo.

- **O limite do sistema:** o odômetro tem espaço para poucos dígitos. Imagine um que vai só até `999`.
- **O overflow (estouro):** se o carro já rodou `999` km e anda mais `1`, o marcador não tem lugar para
  `1000`. Ele "vira" e volta para `000`.

Nos contratos inteligentes acontece o mesmo. Todo número tem um tamanho máximo na memória; no `uint256`
da EVM o teto é `2^256 - 1`. Quando uma conta passa disso, o número gigante **dá a volta** e reaparece
pequeno (muitas vezes `0`).

| Odômetro | Contrato (`uint256`) |
|---|---|
| vai até `999` | vai até `2^256 - 1` |
| `999 + 1` mostra `000` | `2^256` mostra `0` |
| o carro "rodou 0 km" | o contrato "vê" um total de 0 |

### O que é o `unchecked`
Antes do Solidity 0.8, esse giro acontecia sozinho e causou muitos roubos. Hoje a linguagem tem um
**fiscal automático**: se uma conta passa do limite, a transação **reverte** (`Panic 0x11`).

O fiscal consome gás, ou seja, custa dinheiro ao usuário. Para economizar, o programador pode escrever
`unchecked { ... }`, que diz ao compilador: *"desligue o fiscal aqui dentro, eu garanto que a conta não
passa do limite"*.

Isso só é seguro quando a garantia é **real** (por exemplo, um contador `i++` limitado por
`array.length`). Vira vulnerabilidade quando o programador desliga o fiscal e **deixa o usuário escolher
os números da conta**.

### Como o atacante tira proveito
Exemplo ilustrativo com um saque (a mesma ideia do contrato do laboratório, em outro cenário):

1. O contrato tem uma regra: *"só se pode sacar até R$ 100 por dia"*.
2. Para sacar, ele soma **valor do saque + taxa** dentro de um `unchecked`, para economizar gás.
3. O atacante pede um saque gigantesco e informa uma taxa também gigante, escolhida para que a soma
   ultrapasse `2^256`.
4. Com o fiscal desligado, o odômetro vira: `valor + taxa` resulta em um número minúsculo (ex.: `0`).
5. O contrato compara esse resultado com o limite de R$ 100, vê que está abaixo e **aprova** a
   transferência bilionária.

Em uma frase: o atacante força uma conta a passar do máximo da memória numa área em que o programador
desligou as travas, e o sistema passa a achar que um número gigante vale zero.

### Fluxo no contrato do laboratório
```mermaid
sequenceDiagram
    participant A as Atacante (saldo 0)
    participant T as UncheckedBatchToken
    A->>T: batchTransfer([r1, r2], 2^255)
    Note over T: unchecked: total = 2 × 2^255 = 2^256 → vira 0
    T->>T: require(saldo 0 >= total 0) passa
    T->>T: balanceOf[atacante] -= 0 (nada é descontado)
    T->>T: balanceOf[r1] += 2^255 e balanceOf[r2] += 2^255
    T-->>A: sucesso: 2 × 2^255 tokens criados do nada
```

A diferença para o exemplo do saque é só o "quem soma": aqui o estouro está na **multiplicação**
`receivers.length * value`, e o `require` que deveria barrar o atacante é o que acaba **enganado** pelo
total zerado.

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

## Onde está o dinheiro? (por que as wallets "parecem vazias")
Dúvida comum ao rodar o ataque: o painel mostra o receptor com `2^255`, mas a wallet dele continua com 0 ETH
e nenhuma carteira ou explorador mostra "dinheiro novo". É assim mesmo, porque **nenhum ETH se move**.

### O que acontece na transação
- **Valor da tx: 0 ETH.** O atacante não envia nem recebe ETH. Só paga a taxa de gás (frações de ETH), então o
  saldo de ETH dele cai um pouco.
- **O que muda:** duas posições do mapping `balanceOf[...]` dentro do contrato do token. Cada receptor passa de
  `0` para `2^255`. É só um número gravado no armazenamento do contrato; nenhum ETH existe ali.
- **De onde vem esse número:** de lugar nenhum. O contrato faz `balanceOf[r] += 2^255` e **não desconta nada de
  ninguém**, porque o total estourou e virou 0 (`2 × 2^255 = 2^256 ≡ 0`). Por isso o saldo do atacante
  continua `0`: ele não perdeu nem ganhou token, e os receptores ganharam do nada.

### Por que a wallet parece vazia
1. **Os receptores guardam token, não ETH.** Dora, MetaMask e qualquer explorador mostram o saldo em ETH no
   topo, e esse continua 0.
2. **`UncheckedBatchToken` não é um ERC-20 completo.** Tem `balanceOf`, mas não emite o evento `Transfer` e não
   tem `symbol` nem `decimals`. Os exploradores só listam tokens que emitem `Transfer`, então esses saldos não
   aparecem na aba "Tokens" da wallet. Eles só são visíveis consultando o contrato:
   ```bash
   cast call <endereço do token> 'balanceOf(address)(uint256)' <endereço do receptor> --rpc-url $RPC_URL
   # 57896044618658097711785492504343953926634992332820282019728792003956564819968  (= 2^255)
   ```
   Na aba "State Changes" da transação (Dora) também dá para ver os dois slots do mapping mudando.

### Então onde está o prejuízo?
- **Neste laboratório, em lugar nenhum.** É um token de teste sem valor, e o ataque prova só a falha de
  aritmética.
- **Num protocolo real, o prejuízo é o dinheiro dos outros.** O dano depende de o token valer algo: se ele
  estiver listado em um AMM (*Automated Market Maker*: corretora descentralizada em que um pool de duas moedas define o preço pela razão das reservas) ou aceito como colateral em um protocolo de empréstimo, o atacante vende os
  `2^255` tokens (ou toma emprestado contra eles) e **saca o ETH ou as stablecoins dos demais participantes**.
  O dinheiro que sai é o do pool, não o do dono do token.
- **Caso real:** no BeautyChain (2018) os tokens criados do nada foram vendidos nas exchanges e o preço
  foi a zero (ver "Caso real").

Resumo: o ataque cria **direito a receber** sem criar **ativo real**. O prejuízo só aparece quando alguém aceita
esse direito em troca de valor.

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
