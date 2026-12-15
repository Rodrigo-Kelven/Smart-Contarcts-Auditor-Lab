# Ataque 12: Reentrância somente-leitura

Nível: **contrato atacante** (`ReadOnlyReentrancyAttacker`). É a reentrância que passa por cima do `ReentrancyGuard`:
**nenhuma função é reentrada**, quem reentra é uma função `view` usada como fonte de preço por **outro** contrato.
Foi explorada em pools de liquidez (Curve, Balancer) e nos protocolos que usavam o preço delas como oráculo.

## Resumo
`SharePool` guarda ETH e emite cotas; `price()` (uma `view`) devolve `saldo / totalShares`. No `withdraw` ele envia
o ETH **antes** de queimar as cotas (viola checks-effects-interactions). Durante o envio, no `receive()` do
chamador:

- o **saldo** já caiu (o ETH saiu);
- o **`totalShares`** ainda é o antigo (as cotas ainda não foram queimadas);

então `price()` devolve um valor **bem menor que o real**. O `ShareLender` avalia colateral por esse `price()`. Se o
atacante, dentro do callback, chama `lender.liquidate(vítima)`, o colateral parece valer menos que a dívida e uma
posição **saudável** é liquidada.

No `withdraw` não há reentrada (só um `call` que volta a **outro** contrato), então um `nonReentrant` na pool **não**
protege: o guard só barra chamadas à própria pool, e `price()` é uma view.

## Arquivos
| Camada | Arquivo |
|---|---|
| Contrato vulnerável | [`src/vulnerable/ReadOnlyReentrancyPool.sol`](../../src/vulnerable/ReadOnlyReentrancyPool.sol) (`SharePool`, `ShareLender`) |
| Contrato corrigido | [`src/fixed/ReadOnlyReentrancyPoolFixed.sol`](../../src/fixed/ReadOnlyReentrancyPoolFixed.sol) (`SharePoolFixed`) |
| Contrato atacante | [`src/exploits/ReadOnlyReentrancyAttacker.sol`](../../src/exploits/ReadOnlyReentrancyAttacker.sol) |
| Teste Foundry | [`test/exploits/NewScenarios.t.sol`](../../test/exploits/NewScenarios.t.sol) (`ReadOnlyReentrancyTest`) |
| Cenário | [`lab/scenarios/reentrancia_readonly.json`](../../lab/scenarios/reentrancia_readonly.json) |
| Terminal | [`lab/demo.sh`](../../lab/demo.sh) (opção 12) |
| Loja | [`shop/public/app.js`](../../shop/public/app.js) (`ATTACKS.ro`); rota `/api/lab/ro/new` em [`shop/app/shop.js`](../../shop/app/shop.js) |
| Teste e2e | [`shop/e2e/proofs.spec.js`](../../shop/e2e/proofs.spec.js) (`readonly: ...`) |

## Passo a passo do ataque
Na loja, você faz os dois papéis (vítima com 1 ETH de colateral e dívida de 0,8; e o atacante).

| # | Ação | Estado |
|---|---|---|
| 1 | vítima: `deposit()` de 1 ETH, `registerDebt(0,8)` | pool 1 ETH, 1 cota; colateral vale 1 ETH ≥ dívida: saudável |
| 2 | atacante: `attack(vítima)` com 1 ETH: deposita 1 ETH | pool 2 ETH, 2 cotas; preço 1 |
| 3 | atacante: `withdraw(sua cota)`: a pool envia 1 ETH **antes** de queimar | no callback: saldo 1 ETH, `totalShares` 2 → `price() = 0,5` |
| 4 | no callback: `lender.liquidate(vítima)` | colateral = 1 cota × 0,5 = 0,5 ETH < dívida 0,8: **liquidada** |
| 5 | a pool termina o saque (queima as cotas) | preço volta ao normal; a liquidação já aconteceu |

No corrigido, o passo 3 reverte: `price()` exige `!locked` e o saque queima as cotas antes de enviar.

## Onde está o dinheiro?
Neste laboratório o `ShareLender` só **marca** a posição como liquidada (`liquidated[user] = true`); não move fundos.
Num protocolo real a liquidação entrega o colateral da vítima ao liquidante com bônus, e é aí que está o prejuízo:
uma posição saudável é confiscada porque a leitura do preço, no meio de uma transação, estava errada. O ETH que a Eve (nome convencional do atacante, de *eavesdropper*)
deposita volta para ela no saque.

## Replicar no Foundry
```bash
forge test --match-path test/exploits/NewScenarios.t.sol --match-contract ReadOnlyReentrancyTest -vv
```

## Replicar no terminal (rede local)
```bash
./lab/demo.sh   # opção 12 -> 1) Preparar -> 2) Atacar -> 3) Corrigir -> 2) Atacar de novo
```
Vulnerável: "Vitima liquidada? true". Corrigido: o `attack` reverte e a vítima segue saudável.

## Replicar na loja (carteira real do visitante)
1. Gere uma carteira; modo **vulnerável**. Card **Reentrância somente-leitura**: *Preparar*, *Abrir minha posição*
   (1 ETH + dívida de 0,8), *Atacar* (implanta o contrato e chama `attack` com 1 ETH).
2. A tabela mostra "fui liquidado? SIM" com colateral de 1 ETH e dívida de 0,8: nunca estive insolvente.
3. Troque para **corrigido** e repita: o ataque reverte.

Observação: no corrigido a simulação mostra `falha no envio`, não `pool em operacao`: o `price()` reverte dentro do
callback, mas o `call` de envio engole o motivo e o `withdraw` reverte com o texto dele.

## Como foi validado
- `forge test`: `ReadOnlyReentrancyTest` (2 testes) passa.
- e2e: `readonly:` explora em `e2e:attack` e é bloqueado em `e2e:fixed`.
- terminal: opção 12 (vulnerável: liquidada; corrigido: reverte).
- navegador: card nos dois modos, sem erros de página.

## Correção
```solidity
function withdraw(uint256 amount) external {
    require(!locked, "reentrada");
    locked = true;                       // trava a pool: price() também checa !locked
    uint256 eth = (amount * address(this).balance) / totalShares;
    shares[msg.sender] -= amount;        // efeito ANTES da interação
    totalShares -= amount;
    (bool ok,) = msg.sender.call{value: eth}("");
    require(ok);
    locked = false;
}
function price() public view returns (uint256) { require(!locked, "pool em operacao"); /* ... */ }
```
- **Checks-effects-interactions**: atualize o estado antes de enviar ETH.
- **Quem consome** a view deve poder confiar nela: faça a view reverter enquanto a pool está em operação (ou use
  a versão de leitura protegida do `ReentrancyGuard`, `nonReentrantView`).
- Não use o preço de uma pool como oráculo no mesmo bloco em que ela pode estar no meio de uma operação.

## Caso real
Em 2022 pesquisadores alertaram que pools da Curve (as que chamam `remove_liquidity` com callback de ETH) expunham
`get_virtual_price()` inconsistente durante o saque; protocolos que a usavam como oráculo (como Sentiment, 2023,
≈ 1 milhão de dólares) foram explorados. Em 2023 isso levou a correções com *locks* de leitura em várias pools.

## Checklist de auditoria
- [ ] Nenhuma função envia ETH/tokens (chamada externa) antes de atualizar o estado que as views usam.
- [ ] Views usadas como preço por outros contratos revertem durante operações em andamento.
- [ ] Os consumidores não confiam em `price()` de contratos que aceitam callbacks (ETH, ERC-777, ERC-1155).
- [ ] Testes cobrem a chamada de `liquidate`/`borrow` de dentro de um `receive()`.
