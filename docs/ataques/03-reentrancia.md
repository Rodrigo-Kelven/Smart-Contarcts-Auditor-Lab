# Ataque 3: Reentrância

Nível: precisa de **um contrato atacante** com uma função `receive()`/`fallback()` que chama de
volta o contrato-alvo. É o bug clássico do hack do The DAO (2016) e um dos motivos pelos quais
Ethereum teve o hard fork controverso que originou o Ethereum Classic.


## Resumo
`ReentrancyVault.withdraw()` manda o ETH do usuário (chamada externa, `INTERACTION`) **antes** de
zerar o saldo dele em `balances` (`EFFECT`). Isso viola o padrão **Checks-Effects-Interactions
(CEI)**: toda função deveria (1) checar pré-condições, (2) atualizar o próprio estado, e só depois
(3) interagir com contratos externos.

Se quem recebe o ETH for um contrato, o `receive()` dele executa **antes** de `withdraw()`
terminar — e o saldo do atacante no cofre ainda está com o valor original, porque a linha que o
zera só roda depois do `call`. O atacante chama `withdraw()` de novo, de dentro do `receive()`,
e o cofre manda o ETH outra vez. Isso se repete até o cofre ficar sem saldo (ou até o atacante
parar, ou até o limite de gas da transação).

## O que acontece com o dinheiro dos outros usuários
O atacante não desvia a transação de ninguém no meio do caminho. Todos depositam no **mesmo
cofre**, e é aí que o dano acontece:
1. Você e outros usuários depositam ETH no cofre, confiando que o dinheiro está guardado.
2. O atacante deposita uma quantia pequena (ex.: 1 ETH) para ganhar o direito de sacar.
3. Um contrato atacante pede o saque em loop, antes de o cofre atualizar o saldo dele.
4. Como o saldo do atacante nunca zera durante o loop, ele drena também o que você e os outros
   depositaram. Quando você for sacar, o cofre estará vazio.

## Checks-Effects-Interactions (CEI)

| Ordem correta | O que o `ReentrancyVault` faz |
|---|---|
| 1. Checks | `require(amount > 0, "sem saldo")` ✅ |
| 2. Effects | `balances[msg.sender] = 0` — **deveria vir aqui, mas vem depois** ❌ |
| 3. Interactions | `msg.sender.call{value: amount}("")` — **vem antes do Effect** ❌ |

Analogia: um caixa de banco que primeiro entrega o dinheiro do cofre e só depois apaga a ficha do
cliente no sistema — se o cliente conseguir pedir de novo antes da ficha ser apagada, o caixa
entrega de novo, achando que ainda há saldo.

## Arquivos
| Papel | Arquivo |
|---|---|
| Vulnerável | `src/vulnerable/ReentrancyVault.sol` (bug: `call` antes de zerar `balances`) |
| Corrigido | `src/fixed/ReentrancyVaultFixed.sol` (zera antes do `call` + `nonReentrant`) |
| Atacante | `src/exploits/ReentrancyAttacker.sol` |
| Teste Foundry | `test/exploits/Reentrancy.t.sol` |
| Contrato depositante (variante pool) | `src/mocks/PoolDepositor.sol` |
| Teste Foundry (variante pool) | `test/exploits/ReentrancyPool.t.sol` |

## Causa raiz
```solidity
function withdraw() external {
    uint256 amount = balances[msg.sender];
    require(amount > 0, "sem saldo");

    // INTERACTION primeiro -- aqui mora o bug.
    (bool success,) = msg.sender.call{value: amount}("");
    require(success, "transferencia falhou");

    // EFFECT depois -- tarde demais se o destinatário reentrar.
    balances[msg.sender] = 0;
    emit Withdrawn(msg.sender, amount);
}
```
O atacante:
```solidity
function attack() external payable {
    target.deposit{value: msg.value}();
    target.withdraw();                 // dispara o 1º saque
}

receive() external payable {
    if (reentryCount < MAX_REENTRIES && address(target).balance >= 1 ether) {
        reentryCount++;
        try target.withdraw() {} catch {} // reentra enquanto o cofre deixar
    }
}
```
Selector envolvido: `withdraw()` = `0x3ccfd60b`, `attack()` = `0x9e5faafc` (conferidos com
`cast sig`).

## Passo a passo do ataque
1. O atacante implanta `ReentrancyAttacker(cofre)`.
2. Chama `attack()` com 1 ETH: o contrato deposita 1 ETH no cofre e chama `withdraw()`.
3. O cofre vê `balances[atacante] == 1 ETH`, manda 1 ETH via `call` **antes** de zerar o saldo.
4. O `call` executa o `receive()` do atacante, que — vendo que `balances[atacante]` ainda é
   "1 ETH" do ponto de vista do cofre — chama `withdraw()` de novo.
5. O cofre repete o passo 3: manda outro 1 ETH (do saldo de **outros** usuários, não do
   atacante) e só então, na primeira chamada que finalmente retorna, zera o saldo.
6. O `receive()` repete isso até `MAX_REENTRIES` ou até o cofre esvaziar.

O atacante entra com 1 ETH e sai com muito mais — o excedente saiu do saldo de usuários legítimos
que tinham depósitos no mesmo cofre.

## Variante: pool com vários depositantes

O `ReentrancyVault` já é, estruturalmente, uma pool: `balances` é um mapping que aceita qualquer
número de depositantes, e a reentrância drena o saldo de **todos**, não só do atacante. O exemplo
acima usa 1 vítima (Alice) só para simplificar; `test/exploits/ReentrancyPool.t.sol` faz o mesmo
ataque com uma pool mais realista:

| Participante | Tipo | Depósito |
|---|---|---|
| Alice | EOA | 3 ETH |
| Bob | EOA | 2 ETH |
| Carol | EOA | 1,5 ETH |
| `PoolDepositor` (ex.: tesouraria de outro protocolo) | **contrato** | 4 ETH |
| Eve (nome convencional do atacante, de *eavesdropper*) | EOA, via `ReentrancyAttacker` | 1 ETH |

`PoolDepositor` (`src/mocks/PoolDepositor.sol`) é um contrato genérico que só repassa ETH para o
cofre (`depositFor() → vault.deposit{value: msg.value}()`) — representa qualquer contrato de
terceiros (um bot de staking, um cofre de DAO, a tesouraria de outro protocolo) que confiou no
mesmo `ReentrancyVault`.

```bash
forge test --match-contract ReentrancyPoolTest -vvvv
```
- `test_ExploitDrainsWholePool`: pool com 10,5 ETH (3 EOAs + 1 contrato). Eve entra com 1 ETH e
  sai com 6 ETH — o excedente de 5 ETH saiu do saldo de Alice/Bob/Carol/do contrato, não do bolso
  dela. A pool termina com 5,5 ETH (drenada).
- `test_ExploitFailsAgainstFixedPool`: mesmo ataque contra o cofre corrigido — Eve só recupera o
  próprio 1 ETH; o saldo de cada participante (`balanceOf`), **inclusive o do contrato
  depositante**, permanece exatamente igual ao depositado.

A lição da variante: o atacante não precisa de capital — ele precisa só de gas e de um contrato
com `receive()`. O dinheiro que ele rouba é sempre de terceiros que colocaram fé no mesmo cofre,
sejam pessoas ou outros contratos.

## Replicar no Foundry
```bash
forge test --match-contract ReentrancyTest -vvvv
```
- `test_ExploitDrainsVulnerableVault`: Alice depositou 5 ETH legitimamente; Eve ataca com 1 ETH e
  sai com mais de 1 ETH — o cofre de Alice foi drenado.
- `test_ExploitFailsAgainstFixedVault`: mesmo ataque contra `ReentrancyVaultFixed`: a 2ª chamada a
  `withdraw()` (dentro do `receive()`) reverte (`nonReentrant` bloqueia; e mesmo sem o guard, o
  saldo já estaria zerado pelo CEI). Eve só recebe o 1 ETH que ela mesma depositou.

`[PASS]` no vulnerável = o ataque funcionou. `[PASS]` no corrigido = o ataque foi barrado.

## Replicar no terminal (rede local)
```bash
./lab/demo.sh        # opção 1: reentrância
```
Também está no menu: `./lab/menu.sh` → cenário `reentrancia` (`lab/scenarios/reentrancia.json`).

## Replicar no Wallet Lab (pools de ETH, ao vivo)

`script/Deploy.s.sol` cria **3 pools vulneráveis** ("Pool Alfa", "Pool Beta", "Pool Gama" — 3
instâncias de `ReentrancyVault`, seedadas com 5/8/3 ETH) e mantém **1 pool corrigida**
(`ReentrancyVaultFixed`) para comparação. Com os bots do laboratório no ar
(`bots/index.js`, ações `pool+`/`pool-`), várias wallets diferentes depositam e sacam dessas pools
continuamente — o saldo muda sozinho, como numa pool de liquidez real.

O painel **Ataque 3 — Reentrância (pools de ETH)** do Wallet Lab
(`http://127.0.0.1:8787/`) mostra:
- as 4 pools (saldo atual, endereço);
- um botão **"Atacar com contrato reentrante"** por pool — implanta (com a sua carteira) um
  `ReentrancyAttacker` **novo a cada clique** e chama `attack()` com 1 ETH;
- um log das **últimas transações** (`Deposited`/`Withdrawn`) de todas as pools, lido via
  `eth_getLogs` — mostra quem depositou/sacou, quanto e em qual pool, incluindo a atividade dos
  bots.

| Pool | Resultado ao atacar |
|---|---|
| Alfa / Beta / Gama (vulneráveis) | o atacante sai com mais ETH do que o 1 ETH que colocou; a pool perde saldo |
| Corrigida | o atacante só recebe o próprio 1 ETH; o saldo da pool não muda |

Rota de apoio: `GET /artifact/ReentrancyAttacker.json` (`wallet-lab/server.js`) — serve ABI+bytecode
para o navegador montar a transação de deploy (sem `to`, `data` = bytecode + endereço da pool
codificado como argumento do construtor).

## Replicar na loja (carteira real do visitante)
O painel **🏦 Cofre com reentrância** da loja (`http://127.0.0.1:3001`) reproduz o ataque com a sua
própria carteira:

1. **Atacar com contrato reentrante**: a sua carteira implanta um `ReentrancyAttacker` apontando
   para o cofre do modo atual (vulnerável ou corrigido — o cofre já existe fixo desde o deploy do
   laboratório).
2. A mesma carteira assina `attack()` com 1 ETH; o depósito e o(s) saque(s) recursivo(s) acontecem
   dentro dessa única transação.
3. A tabela mostra o saldo do cofre e do seu contrato atacante antes/depois.

| Modo do seletor "Contratos" | Resultado |
|---|---|
| 🔓 vulneráveis | o atacante sai com mais ETH do que depositou; o saldo do cofre cai |
| 🔒 corrigidos | o atacante só recebe o 1 ETH que depositou; o saldo do cofre não muda |

Rotas: `GET /api/reentrancy/artifact/ReentrancyAttacker` (ABI+bytecode para o deploy no navegador),
`GET /api/reentrancy/status?vault=&attacker=` (saldos). O envio de transações passa só pelo proxy
`/api/rpc` com lista fechada de métodos, igual aos outros painéis.

## Como foi validado
- Foundry: os 2 testes passam (`forge test --match-contract ReentrancyTest`).
- Loja, e2e: `proofs.spec.js` implanta o atacante apontando para o cofre do modo atual e chama
  `attack()` com 1 ETH. Esperado: `stolenBalance() > 1 ether` em `SHOP_MODE=vulnerable`,
  `stolenBalance() == 1 ether` em `SHOP_MODE=fixed`.
- Simulação de campanha (`lab/campaign.sh` / `script/Campaign.s.sol`, função `_reentrancy`) mede
  saldo do cofre antes/depois do ataque.
- `dashboard/server.js` já tem uma heurística própria: várias emissões de `Withdrawn` do mesmo
  contrato dentro de uma única transação disparam um alerta de severidade crítica
  (`type: "Reentrancia"`).

## Correção
Duas camadas, uma suficiente isoladamente, as duas juntas como defesa em profundidade:

1. **Checks-Effects-Interactions**: zera o saldo **antes** da chamada externa.
   ```solidity
   balances[msg.sender] = 0;                         // EFFECT primeiro
   (bool success,) = msg.sender.call{value: amount}(""); // INTERACTION depois
   ```
   Mesmo que o `receive()` reentre, `balances[atacante]` já é 0 e `require(amount > 0)` bloqueia.
2. **`nonReentrant`** (OpenZeppelin `ReentrancyGuard`): trava a função inteira contra reentrada,
   independente da ordem interna — protege contra o caso de alguém, no futuro, adicionar uma nova
   função que quebre o CEI por engano.

## Caso real
O hack do **The DAO** (junho de 2016) usou exatamente esse padrão para drenar ~3,6 milhões de ETH
(valor histórico aproximado; não é parte deste material — confira o post-mortem antes de citar
números). O incidente levou a um hard fork controverso da rede Ethereum, que resultou na separação
entre Ethereum (ETH) e Ethereum Classic (ETC). Reentrância continua no topo de listas como o
SWC Registry (SWC-107) e o OWASP Smart Contract Top 10.

## Checklist de auditoria
- Busque toda função que faz `call{value: ...}`, `.transfer()` ou `.send()` **antes** de atualizar
  uma variável de estado relevante (`grep -n "call{value" src/` e leia as linhas seguintes).
- Pergunte: *depois dessa chamada externa, o que ainda falta atualizar no contrato?* Se a resposta
  não for "nada", há uma janela de reentrada.
- Confirme se a função tem `nonReentrant` (ou um mutex equivalente) quando lida com ETH/tokens e
  chama endereços arbitrários (destinatário controlado pelo usuário).
- Cuidado com **reentrância entre funções diferentes** (não só a mesma função chamando a si
  mesma) e com **reentrância somente-leitura** (uma `view` lida durante a janela de callback vê
  estado inconsistente) — fora do escopo deste documento, mas do mesmo gênero de bug.

## Fixação
1. Por que a ordem das linhas importa dentro de `withdraw()`? Porque a chamada externa devolve o
   controle de execução para o destinatário antes que a função termine; se o estado ainda não foi
   atualizado, o destinatário vê o mundo "congelado" no estado anterior.
2. O que `nonReentrant` faz, exatamente? Marca um "estou em execução" antes de rodar a função e
   reverte qualquer chamada reentrante que tente rodar a mesma função (ou qualquer outra marcada)
   enquanto esse marcador estiver ativo.
3. O CEI sozinho já resolveria este caso específico? Sim — mas o guard protege contra regressões
   futuras que reintroduzam a ordem errada em outra função.
4. Que pergunta o auditor faz? "Essa função manda ETH/token para um endereço controlado pelo
   chamador antes de terminar de atualizar o próprio estado?"
