# Ataque 2: phishing via `tx.origin`

Nível: precisa de **um contrato atacante** (a isca) e de uma vítima que assina uma transação
achando que é inofensiva. A carteira-alvo nunca é chamada diretamente pela vítima.

## Resumo
`TxOriginWallet` autoriza o saque com `require(tx.origin == owner)`. `tx.origin` é quem **assinou
a transação raiz**, não quem chamou a função. Se o dono interagir com qualquer contrato malicioso,
esse contrato chama a carteira por baixo dos panos; para a carteira, `tx.origin` ainda é o dono, e
a checagem passa. Os fundos saem para o endereço do atacante.

## `msg.sender` × `tx.origin`

| Variável | Valor | Muda ao longo da cadeia? |
|---|---|---|
| `tx.origin` | a carteira (EOA) que assinou a transação original | **nunca** |
| `msg.sender` | o endereço que chamou a função **agora** (EOA ou contrato) | a cada chamada interna |

Na cadeia deste ataque (`vítima → PhishingAttacker → TxOriginWallet`):

| Dentro de… | `msg.sender` | `tx.origin` |
|---|---|---|
| `PhishingAttacker.claimReward()` | vítima | vítima |
| `TxOriginWallet.transfer()` | **`PhishingAttacker`** | **vítima** |

A carteira vulnerável olha a coluna errada.

Analogia: um gerente que entrega o cofre a quem apresentar um papel *assinado pelo João*, sem
olhar quem está no balcão. O golpista pede ao João que assine um "brinde" e leva o papel ao banco.

## Arquivos
| Papel | Arquivo |
|---|---|
| Vulnerável | `src/vulnerable/TxOriginWallet.sol` (bug: `require(tx.origin == owner)`) |
| Corrigido | `src/fixed/TxOriginWalletFixed.sol` (`require(msg.sender == owner)`) |
| Atacante (isca) | `src/exploits/PhishingAttacker.sol` |
| Teste Foundry | `test/exploits/TxOriginPhishing.t.sol` |


## Causa raiz
```solidity
function transfer(address payable to, uint256 amount) external {
    require(tx.origin == owner, "nao autorizado"); // BUG: quem assinou a raiz, não quem chamou
    to.transfer(amount);
}
```
A isca:
```solidity
function claimReward() external {            // nome atraente: "airdrop", "mint grátis"…
    vulnerableWallet.transfer(attacker, address(vulnerableWallet).balance);
}
```
Selectors envolvidos: `claimReward()` = `0xb88a802f`, `transfer(address,uint256)` = `0xa9059cbb`,
`owner()` = `0x8da5cb5b` (conferidos com `cast sig`).

## Passo a passo do ataque
1. A vítima cria/possui uma `TxOriginWallet` com fundos; ela é a `owner`.
2. O atacante publica `PhishingAttacker(carteira, enderecoDoAtacante)`.
3. A vítima é induzida a chamar `claimReward()` na isca (site falso, "resgate grátis").
4. A isca chama `carteira.transfer(atacante, saldoTotal)`.
5. Na carteira: `tx.origin == owner` é verdadeiro → o saldo vai para o atacante.

A vítima assinou **uma** transação, para o contrato errado. O MetaMask mostra só a isca; a chamada à
carteira acontece dentro da execução e não aparece na tela de confirmação.

## Replicar no Foundry
```bash
forge test --match-contract TxOriginPhishingTest -vvvv
```
- `test_PhishingDrainsVulnerableWallet`: `vm.prank(victim, victim)` fixa `msg.sender` **e**
  `tx.origin` na vítima ao chamar a isca. Trace real:
  ```
  PhishingAttacker::claimReward()
    ├─ TxOriginWallet::transfer(attackerEOA, 10000000000000000000)
    │   ├─ attackerEOA::receive{value: 10000000000000000000}()
  ```
  O atacante recebe 10 ETH e a carteira fica com 0.
- `test_PhishingFailsAgainstFixedWallet`: mesma vítima, mesma isca, carteira corrigida:
  ```
  PhishingAttacker::claimReward()
    ├─ TxOriginWalletFixed::transfer(attackerEOA, 10000000000000000000)
    │   └─ ← [Revert] nao autorizado
  ```
  A carteira mantém os 10 ETH.

`[PASS]` no vulnerável = o ataque funcionou. `[PASS]` no corrigido = o ataque foi barrado.

## Replicar no terminal (rede local)
```bash
./lab/demo.sh        # preparar vítima → atacar → corrigir
```
O `demo.sh` implanta a carteira com a conta escolhida como dona, implanta a `PhishingAttacker`
com a conta atacante e faz **a vítima** chamar `claimReward()`; mostra os saldos antes/depois.
Também está no menu: `./lab/menu.sh` → cenário `tx_origin`.

## Replicar na loja (carteira real do visitante)
O painel **🎁 Produtos grátis (isca de phishing)** da loja (`http://127.0.0.1:3001`) reproduz o golpe
com a sua própria carteira (MetaMask ou carteira gerada):

1. **Ativar simulação**: a *sua* carteira implanta uma `TxOriginWallet` (modo vulnerável) ou
   `TxOriginWalletFixed` (modo corrigido) com 1 ETH. Quem faz o deploy vira `owner`, por isso a
   carteira-vítima é de fato sua.
2. O servidor implanta a isca com a conta de teste #9 ("atacante"): `POST /api/phishing/bait`.
3. **Resgatar grátis** (qualquer um dos 2 cards; o "produto" é só enfeite): a sua carteira assina
   `claimReward()` na isca.
4. A tabela mostra o saldo da carteira-vítima e do atacante; o log do painel mostra a simulação
   (`eth_call`) e a transação.

| Modo do seletor "Contratos" | Resultado |
|---|---|
| 🔓 vulneráveis | a carteira-vítima vai a 0 e o atacante recebe 1 ETH |
| 🔒 corrigidos | `claimReward()` reverte com `nao autorizado`; o saldo não muda |

Detalhes de implementação:
- O estado (`carteira-vítima` e `isca`) fica em `sessionStorage` por `endereço:modo`; trocar de modo
  carrega o par do outro modo.
- Antes de enviar, o front checa o saldo da carteira-vítima: se já foi drenada, avisa e pede para
  clicar em **Ativar simulação** de novo (cria outra).
- Rotas: `GET /api/phishing/artifact/:name` (só `TxOriginWallet`/`TxOriginWalletFixed`; devolve
  ABI+bytecode para o deploy no navegador), `POST /api/phishing/bait` (deploy da isca),
  `GET /api/phishing/status` (saldos). O envio de transações continua passando só pelo proxy
  `/api/rpc` com lista fechada de métodos.

### Cuidado: MetaMask e nonce
Se a rede Kurtosis foi recriada, o MetaMask pode continuar numerando as transações a partir do nonce
antigo. Elas chegam na mempool mas **nunca são mineradas** (ficam em `queued`), e o painel termina com
"sem recibo ainda". Soluções: usar **Usar carteira gerada**, ou no MetaMask
*Configurações → Avançado → Limpar dados da aba de atividade*
(ver [SOLUCAO-DE-PROBLEMAS.md](../SOLUCAO-DE-PROBLEMAS.md)).

## Como foi validado
- Foundry: os 2 testes passam (`forge test --match-contract TxOriginPhishingTest`).
- Loja, e2e: `proofs.spec.js` implanta carteira-vítima (dona = conta #7) e isca (conta #8 recebe), a
  vítima chama `claimReward()`. Esperado: sucesso + atacante com mais ETH em `SHOP_MODE=vulnerable`;
  revert em `SHOP_MODE=fixed`. Os 7 testes da suíte passaram nos dois modos numa chain local (anvil).
- Fluxo do navegador reproduzido por `cast` numa chain local: carteira-vítima com `owner()` igual ao
  visitante; após `claimReward()`, 1 ETH saiu da carteira e chegou ao atacante (vulnerável);
  na `Fixed`, `execution reverted: nao autorizado` e saldo intacto.
- **Não testado com a UI no MetaMask de ponta a ponta**: o painel foi exercitado pelas rotas, pelo
  teste e2e (RPC) e por `cast`, não por cliques reais num navegador.

## Correção
Autorizar por `msg.sender`:
```solidity
require(msg.sender == owner, "nao autorizado");
```
Dentro da isca, `msg.sender` é o contrato `PhishingAttacker`, não a vítima; a checagem falha e a
transação inteira reverte.

Uso legítimo (limitado) de `tx.origin`: `require(tx.origin == msg.sender)` para barrar contratos.
Não é autenticação de dono, e perde sentido com contas-contrato (ERC-4337) e delegação de EOA
(EIP-7702); não use como proteção.

## Caso real
Autorização por `tx.origin` é um padrão catalogado (SWC-115) e alertado na documentação do Solidity.
Neste material não há um incidente com valor citável; se for citar um, confira o post-mortem antes.

## Checklist de auditoria
- Busque `tx.origin` em todo o código (`grep -rn "tx.origin" src/`). Qualquer uso em `require`,
  `if` ou modifier de autorização é achado.
- Em bytecode, procure o opcode `ORIGIN` (`0x32`) perto de `EQ` e `SLOAD` (comparação com o dono).
- Pergunte: *se o dono interagir com um contrato qualquer, esse contrato consegue agir como o dono
  aqui?* Se sim, a autenticação está no lugar errado.

## Fixação
1. Por que `tx.origin` é perigoso para autenticar? Porque continua sendo o dono mesmo quando um
   contrato intermediário malicioso é quem chama a função.
2. O que a vítima assinou? Uma única transação para a isca; a chamada à carteira é interna.
3. O que muda com `msg.sender`? Na carteira, ele vira o contrato-isca, e a checagem falha.
4. Que pergunta o auditor faz? "Existe `tx.origin` numa checagem de permissão?"
