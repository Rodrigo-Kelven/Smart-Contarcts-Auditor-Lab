# Ataque 5: Proxy não inicializado

Nível: **não precisa de contrato atacante**. Basta uma carteira comum chamando `initialize()` antes de
quem implantou. É a versão "corrida pelo dono" do controle de acesso ausente (ataque 1): o dono ainda não
existe, então quem chegar primeiro é o dono.

## Resumo
Contratos upgradeable (Transparent, UUPS, Beacon) separam o **proxy**, que guarda o estado e o ETH, da
**lógica** (a implementação), que guarda o código. O proxy repassa cada chamada à lógica com `delegatecall`,
então a lógica escreve no armazenamento do proxy.

Como o `constructor` da lógica roda no armazenamento da própria lógica (e não no do proxy), a configuração
inicial (quem é o dono) é feita por uma função comum, `initialize()`, chamada em uma **segunda transação**,
depois do deploy. Entre as duas transações existe uma janela:

```solidity
function initialize(address newOwner) external {
    owner = newOwner;          // BUG: sem trava; qualquer um, quantas vezes quiser
}
function sweep(address payable to) external {
    require(msg.sender == owner, "nao e o dono");
    to.transfer(address(this).balance);
}
```

Quem chamar `initialize(eu)` primeiro vira o dono e chama `sweep(eu)` em seguida. Em redes com mempool
público, um bot enxerga o deploy e faz o *front-run* da transação de inicialização do dev.

Analogia: o cartório entrega a chave de um cofre novo e o dono ainda precisa ir ao balcão "cadastrar a
digital". Quem chegar ao balcão antes dele cadastra a própria digital, e o cofre passa a ser dele.

## Arquivos
| Papel | Arquivo |
|---|---|
| Vulnerável | `src/vulnerable/UninitializedProxy.sol` (`VaultLogic` + `VaultProxy`; bug: `initialize()` sem trava) |
| Corrigido | `src/fixed/UninitializedProxyFixed.sol` (flag `initialized` + init atômica no construtor do proxy) |
| Atacante | nenhum contrato: chamadas comuns de `initialize` e `sweep` |
| Teste Foundry | `test/exploits/NewScenarios.t.sol` (`UninitializedProxyTest`) |
| Cenário | `lab/scenarios/proxy_nao_inicializado.json` |
| Terminal | `lab/demo.sh` (opção 6) |
| Loja | card "Proxy não inicializado" (`shop/public/app.js`, tabela `ATTACKS`); rotas `/api/lab/artifact/*` e `/api/lab/proxy/attack` (`shop/app/shop.js`) |
| Prova e2e | `shop/e2e/proofs.spec.js` (`proxy: ...`) |

## Passo a passo do ataque
1. O dev implanta `VaultLogic` e depois `VaultProxy(impl)` com 5 ETH. Ainda **não** chamou `initialize()`:
   `owner() == 0x0`.
2. O atacante chama `initialize(atacante)` no proxy. Passa, porque nada impede. `owner` vira o atacante.
3. O atacante chama `sweep(atacante)`. Passa, porque agora ele é o dono. O proxy fica com 0 ETH.
4. Quando o dev chama `initialize(dev)`, já é tarde: no vulnerável a chamada até passa, mas o ETH já saiu.

## Replicar no Foundry
```bash
forge test --match-contract UninitializedProxyTest -vv
```
- `test_UninitializedProxyTakeover`: o dev implanta o proxy com 5 ETH e o atacante chega primeiro, inicializa
  e leva os 5 ETH.
- `test_UninitializedProxyFailsAgainstFixed`: com `VaultProxyFixed(impl, initData)` o `initialize(dev)` roda
  **dentro do construtor**; o atacante recebe `ja inicializado` e `nao e o dono`, e o proxy mantém os 5 ETH.

`[PASS]` no vulnerável = o ataque funcionou. `[PASS]` no corrigido = o ataque foi barrado.

## Replicar no terminal (rede local)
```bash
./lab/demo.sh        # opção 6: proxy não inicializado
```
Dentro do submenu: **1** a wallet que você escolher implanta lógica + proxy com X ETH (sem `initialize`),
**2** o atacante inicializa e saca (a tabela mostra `dono` passar de `0x000…` para o atacante e o ETH sair
do proxy), **3** a correção (o dev tenta chegar primeiro ao proxy velho; depois implanta lógica + proxy
corrigido com `initialize` atômico e reabastece), **2** de novo: as duas transações **revertem**
(`ja inicializado`, `nao e o dono`) e o proxy mantém o saldo.
Também está no menu: `./lab/menu.sh` → cenário `proxy_nao_inicializado`.

## Replicar na loja (carteira real do visitante)
Painel **🧩 Proxy não inicializado** da loja (`http://127.0.0.1:3001`):

1. Conecte uma carteira (MetaMask ou "gerar carteira").
2. **Implantar o proxy com 1 ETH (eu sou o dev)**: a sua carteira implanta a lógica e o proxy. No modo
   vulnerável o proxy nasce **sem dono** (a tabela mostra `ninguém (não inicializado)`). No corrigido o
   `initialize(eu)` vai dentro do construtor e o ETH só entra depois, já com dono.
3. **Atacante (conta #9): initialize(eu) + sweep(eu)**: o servidor, com a conta #9 do laboratório (chave
   pública do Foundry), simula e envia as duas chamadas, e o painel mostra o motivo de cada revert.

| Modo do seletor "Contratos" | Resultado |
|---|---|
| 🔓 vulneráveis | `initialize()` e `sweep()` passam; dono vira `ATACANTE`; proxy com 0 ETH |
| 🔒 corrigidos | `ja inicializado` e `nao e o dono`; dono continua sendo você; proxy com 1 ETH |

Rotas: `GET /api/lab/artifact/<Arquivo>/<Contrato>` (ABI + bytecode, lista fechada de quatro contratos) e
`POST /api/lab/proxy/attack {proxy}` (só a conta #9, só `initialize` e `sweep`).

## Como foi validado
- Foundry: os dois testes passam.
- Terminal: `demo.sh` opção 6 contra um `anvil` local: vulnerável, atacante vira dono e leva os 3 ETH; corrigido,
  as duas transações revertem com `ja inicializado` / `nao e o dono`.
- Loja, e2e: `proofs.spec.js` implanta o proxy do modo atual e chama `/api/lab/proxy/attack`. Esperado:
  `initialize.ok`, `sweep.ok` e proxy esvaziado em `SHOP_MODE=vulnerable`; tudo bloqueado em `fixed`.
  `cd shop && npm run e2e:attack -- --grep proxy` e `npm run e2e:fixed -- --grep proxy`.
- Navegador (carteira gerada): vulnerável mostra "Explorado", corrigido mostra "Bloqueado".

## Correção
Na vida real, blindar um sistema assim exige três travas. As duas primeiras protegem o **proxy** (o
cofre) e este laboratório implementa ambas; a terceira protege a **lógica** (o cérebro):
1. **Inicialização atômica**: passar `initData` no construtor do proxy, de modo que deploy e `initialize`
   ocorram na **mesma transação**. Não existe janela para *front-run* (é o que `VaultProxyFixed` faz, e o
   que `new ERC1967Proxy(impl, abi.encodeCall(...))` da OpenZeppelin faz).
2. **Trava de uso único**: o modificador `initializer` da OpenZeppelin (ou a flag `initialized` do
   `VaultLogicFixed`) faz o segundo `initialize()` reverter.
3. **Trancar a lógica**: chamar `_disableInitializers()` no construtor da implementação, para que ninguém
   a inicialize diretamente. Este laboratório **não** faz isso (veja o limite abaixo); foi a falta
   dessa trava que causou o congelamento da Parity em novembro de 2017.

### Limite deste laboratório: a implementação também precisa ser travada
`VaultLogicFixed` **não** tem `_disableInitializers()` no construtor. Isso significa que a **lógica,
chamada diretamente (fora do proxy)**, ainda pode ser inicializada por qualquer um. Aqui isso é inofensivo
(a lógica não guarda ETH e não tem `selfdestruct`), mas num UUPS real é grave: o atacante inicializa a
implementação, vira dono dela e usa `upgradeToAndCall` para trocar o código por um que faz `selfdestruct`
via `delegatecall`, e todos os proxies que apontam para ela ficam sem lógica. Em produção, o construtor da
implementação deve chamar `_disableInitializers()`.

## Caso real
- **Parity Multisig (julho de 2017)**: `initWallet` era chamável por qualquer um; o atacante virou dono de
  três carteiras e levou ~150 mil ETH.
- **Parity Multisig (novembro de 2017)**: a biblioteca (lógica compartilhada) não foi inicializada; um usuário
  a inicializou, virou dono e chamou `kill()`. Todas as carteiras que apontavam para ela ficaram
  congeladas, ~513 mil ETH.
- **Wormhole (fevereiro de 2022)**: a implementação UUPS da ponte na Ethereum estava sem inicializar. Um
  pesquisador reportou antes que fosse explorado e recebeu um bounty de US$ 10 milhões.

## Checklist de auditoria
- Todo contrato com `initialize()` usa `initializer`/`reinitializer` (ou trava equivalente)?
- O deploy do proxy passa o `initData` no construtor (init atômica)?
- O construtor da implementação chama `_disableInitializers()`?
- O script de deploy do projeto inicializa **proxy e implementação**, e há teste que prova isso?
- Existe algum `selfdestruct` ou `delegatecall` arbitrário alcançável pelo dono da implementação?

## Fixação
- Sem construtor, a inicialização é uma função pública: trate-a como a mais sensível do contrato.
- "Implantar" e "configurar" na mesma transação elimina a janela de *front-run*.
- Proteger o proxy não basta: a implementação, sozinha, também é um contrato com dono.
