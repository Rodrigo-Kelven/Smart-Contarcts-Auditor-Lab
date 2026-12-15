# Ataque 6: Replay de assinatura

Nível: **não precisa de contrato atacante nem de chave privada**. O atacante só reaproveita uma assinatura
legítima que já existe (a do próprio saque dele, ou uma que viu na blockchain). Aparece em saques
autorizados por voucher, meta-transações, `permit`, airdrops com lista assinada e pontes.

## Resumo
Alguns contratos pagam quem apresentar uma assinatura de um `signer` confiável. O `signer` assina um
**hash** que descreve o que autoriza. O contrato refaz o hash, recupera o endereço de quem assinou
(`ecrecover`) e, se for o `signer`, paga.

`SignatureReplayVault.withdraw()` faz isso, mas o hash só tem **destinatário e valor**:

```solidity
bytes32 digest = keccak256(abi.encodePacked(to, amount));     // BUG: sem nonce, sem chainId, sem endereço do cofre
require(ECDSA.recover(digest, sig) == signer, "assinatura invalida");
to.transfer(amount);                                           // e nada marca a assinatura como "já usada"
```

Uma assinatura é só uma prova de que "o signer disse isso uma vez". Como nada no hash muda de um uso para
o outro e o contrato não anota que a assinatura já foi gasta, **a mesma assinatura vale para sempre**: quem a
tiver pode reenviá-la e receber de novo, até o cofre esvaziar.

Analogia: um cheque sem número de série nem data. O banco confere só "valor e beneficiário" e a assinatura,
paga, e guarda o cheque na gaveta sem carimbar. Quem fotocopiar o cheque desconta quantos quiser.

## O que o hash precisa ter (três tipos de replay)
| Replay | Falta no hash | O que o atacante reaproveita |
|---|---|---|
| **No mesmo contrato** | `nonce` (ou marca de "usada") | a mesma assinatura, várias vezes |
| **Entre chains** | `chainId` | a assinatura da testnet/fork na mainnet |
| **Entre contratos** | `address(this)` | a assinatura de um cofre em outro cofre idêntico |

O laboratório demonstra o primeiro tipo (o mais direto). A correção cobre os três.

## Arquivos
| Papel | Arquivo |
|---|---|
| Vulnerável | `src/vulnerable/SignatureReplayVault.sol` (bug: hash sem nonce/chainId/endereço) |
| Corrigido | `src/fixed/SignatureReplayVaultFixed.sol` (`digest` com `chainId`, `address(this)` e `nonce` que sobe a cada saque) |
| Atacante | nenhum contrato: reenvio da mesma assinatura |
| Teste Foundry | `test/exploits/NewScenarios.t.sol` (`SignatureReplayTest`) |
| Cenário | `lab/scenarios/replay_assinatura.json` |
| Terminal | `lab/demo.sh` (opção 7) |
| Loja | card "Replay de assinatura" (`shop/public/app.js`, `ATTACKS.replay`); rotas `POST /api/lab/replay/new` e `/api/lab/replay/sign` (`shop/app/shop.js`); `signer` em `shop/app/chain.js` |
| Prova e2e | `shop/e2e/proofs.spec.js` (`replay: ...`) |

## Onde está o dinheiro?
Diferente do ataque 4, aqui **o dinheiro é real**: é o ETH do cofre. Cada replay move 0,5 ETH do saldo do
cofre para a carteira do atacante, e o `signer` nunca autorizou mais do que um saque. No painel você vê o
saldo do cofre cair de 5 ETH para 0 e o seu subir 5 ETH, com uma única assinatura. Quem perde é quem
depositou no cofre.

## Passo a passo do ataque
1. O cofre guarda 5 ETH. O `signer` assina **uma** autorização: "pagar 0,5 ETH ao atacante".
2. O atacante usa a assinatura (saque #1, legítimo): cofre 4,5 ETH.
3. O atacante reenvia a **mesma** assinatura: o hash refeito é idêntico, o `ecrecover` devolve o `signer`,
   o cofre paga outra vez (saque #2, replay): 4,0 ETH. E assim por diante.
4. Depois de 10 saques o cofre está vazio. O 11º reverte, mas só por falta de saldo; a assinatura continua
   válida.

## Replicar no Foundry
```bash
forge test --match-contract SignatureReplayTest -vv
```
- `test_ReplayDrainsVulnerableVault`: uma assinatura de 1 ETH é reapresentada 10 vezes e o cofre de 10 ETH
  fica vazio.
- `test_ReplayFailsAgainstFixedVault`: o 1º uso passa; o 2º reverte com `assinatura invalida`, porque o
  `nonce` do cofre já subiu e o hash que o contrato refaz não é mais o que foi assinado.

`[PASS]` no vulnerável = o ataque funcionou. `[PASS]` no corrigido = o ataque foi barrado.

## Replicar no terminal (rede local)
```bash
./lab/demo.sh        # opção 7: replay de assinatura
```
Dentro do submenu: **1** a wallet escolhida implanta o cofre com X ETH (o `signer` é a conta #6), **2** o
signer assina uma autorização de 0,5 ETH e o atacante a reenvia até esvaziar o cofre (cada saque aparece como
`CONFIRMADA`), **3** corrige (o signer autoriza a retirada do saldo restante para migrar; depois implanta o
cofre corrigido), **2** de novo: o saque #1 passa e o replay (#2) **reverte** com `assinatura invalida`.
Também está no menu: `./lab/menu.sh` → cenário `replay_assinatura`.

## Replicar na loja (carteira real do visitante)
Painel **🔁 Replay de assinatura** da loja (`http://127.0.0.1:3001`). Precisa reiniciar a loja se ela foi
iniciada antes deste ataque (as rotas `/api/lab/replay/*` são novas).

1. **Criar cofre (5 ETH) e pedir 1 autorização assinada de 0,5 ETH**: o servidor implanta um cofre **novo**
   (assim a demo se repete, porque o saldo se esgota) e a conta #6 assina a autorização para a sua carteira.
2. **Usar a assinatura (clique várias vezes)**: a sua carteira reenvia a mesma assinatura. O log diz se foi
   o uso legítimo ou um replay aceito, e a tabela mostra o cofre esvaziando.
3. **Replay: repetir até esvaziar (máx. 12)**: faz os reenvios em sequência.

| Modo do seletor "Contratos" | Resultado |
|---|---|
| 🔓 vulneráveis | todos os saques passam; cofre 5 → 0 ETH; "10 aceito(s)" com 1 assinatura |
| 🔒 corrigidos | só o 1º passa; o 2º é recusado (`assinatura invalida`); cofre 4,5 ETH; nonce 0 → 1 |

O servidor só assina para cofres que ele mesmo criou, e só 0,5 ETH para o endereço informado.

## Como foi validado
- Foundry: os dois testes passam.
- Terminal: `demo.sh` opção 7 contra um `anvil` local: vulnerável confirma 10 saques com 1 assinatura e o
  cofre vai a 0; corrigido confirma o 1º e reverte o 2º com `assinatura invalida`.
- Loja, e2e: `proofs.spec.js` cria o cofre do modo atual, pede a assinatura e reenvia 3 vezes com gás fixo.
  Esperado: 3 saques aceitos e cofre com 3,5 ETH em `SHOP_MODE=vulnerable`; 1 aceito e 4,5 ETH em `fixed`.
  `cd shop && npm run e2e:attack -- --grep replay` e `npm run e2e:fixed -- --grep replay`.
- Navegador (carteira gerada): vulnerável paga 10 e recusa o 11º por falta de saldo; corrigido paga 1 e
  recusa o 2º por nonce.

## Correção
Incluir no hash tudo que identifica **este** uso, e consumir a autorização:

```solidity
function digest(address to, uint256 amount, uint256 _nonce) public view returns (bytes32) {
    return keccak256(abi.encode(block.chainid, address(this), to, amount, _nonce));
}
function withdraw(address payable to, uint256 amount, bytes calldata sig) external {
    require(ECDSA.recover(digest(to, amount, nonce), sig) == signer, "assinatura invalida");
    nonce++;                      // a assinatura só vale uma vez
    to.transfer(amount);
}
```
- `block.chainid` impede o replay entre chains; `address(this)`, entre contratos; `nonce`, no mesmo contrato.
- Em produção, prefira **EIP-712** (`domain separator` com `chainId` e `verifyingContract`) e a
  `ECDSA`/`EIP712` da OpenZeppelin, que também rejeita assinaturas **maleáveis** (`s` alto), que dariam uma
  segunda assinatura válida para a mesma mensagem e burlariam uma lista de "assinaturas usadas".
- Acrescente `deadline` para a autorização expirar.

Limite deste laboratório: o `nonce` do cofre corrigido é **global** (um contador do cofre). Um sistema real
costuma ter um nonce **por usuário**, para que autorizações de pessoas diferentes não dependam da ordem uma da
outra.

## Caso real
- **ETH × ETC (2016)**: depois do fork do DAO, as transações não tinham `chainId`; uma transação assinada
  em uma das chains podia ser reenviada na outra e executava nas duas. Foi a motivação do EIP-155 (inclui o
  `chainId` na assinatura).
- **Wintermute / Optimism (junho de 2022)**: a Optimism enviou 20 milhões de OP para um endereço do
  Wintermute que ainda não existia na Optimism; o atacante reaproveitou, na Optimism, a transação que criou o
  mesmo endereço na Ethereum e assumiu o controle dele. É um replay entre chains.

## Checklist de auditoria
- O hash assinado inclui `chainId`, o endereço do contrato, o destinatário, o valor e um `nonce`?
- A autorização é marcada como usada **antes** do pagamento?
- Existe `deadline`?
- O contrato rejeita assinaturas maleáveis (usa a `ECDSA` da OpenZeppelin)?
- O contrato usa EIP-712 para o hash ser legível e com `domain separator`?

## Fixação
- Assinatura não é uma ordem de pagamento única por natureza: ela prova que o `signer` disse algo, e quem a
  tiver pode apresentá-la de novo.
- O que torna uma autorização única é o que **você** põe no hash e o que **você** consome no estado.
- Se a assinatura não tem nonce, `chainId` e endereço do contrato, ela é um cheque em branco.
