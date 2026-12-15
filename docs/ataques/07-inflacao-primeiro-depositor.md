# Ataque 7: Inflação do primeiro depositor (vault de cotas / ERC-4626)

Nível: **não precisa de contrato atacante**. O atacante só faz um depósito minúsculo, uma transferência direta
de tokens ao vault e um resgate. É o ataque clássico contra vaults ERC-4626, mercados de empréstimo "vazios"
(forks do Compound) e pools de liquidez recém-criados. O prejuízo cai sobre o **próximo depositante**.

## Resumo
Um vault de cotas (*shares*) guarda tokens de vários usuários e dá a cada um uma quantidade de **cotas**
proporcional ao que depositou. O preço da cota é `totalAssets / totalSupply`. Para um novo depósito:

```solidity
shares = assets * totalSupply / totalAssets;   // divisão inteira: arredonda PARA BAIXO
```

`MiniVaultVulnerable` tem duas falhas que se combinam:

1. **`totalAssets()` é `asset.balanceOf(this)`**, o saldo real do contrato. Qualquer um pode aumentá-lo
   mandando tokens direto ao contrato (`transfer`), sem passar por `deposit`: uma "doação".
2. **`deposit` aceita receber 0 cotas.** Não há `require(shares > 0)`.

Analogia: uma cooperativa que emite cotas pelo valor do cofre. Se o primeiro sócio tem 1 cota e joga 10.000
reais no cofre "de presente", cada cota passa a valer 10.000. O próximo sócio entra com 10.000 reais, e a
conta diz que ele comprou "0,99 cota", que arredonda para **0**. O dinheiro dele entrou no cofre, e o único
dono de cotas é o primeiro sócio.

## Arquivos
| Papel | Arquivo |
|---|---|
| Vulnerável | `src/protocol/MiniVault.sol` (`MiniVaultVulnerable`: `totalAssets` inflável + aceita 0 cotas) |
| Corrigido | `src/protocol/MiniVault.sol` (`MiniVaultFixed`: cotas e ativos virtuais + `require(shares > 0)`) |
| Atacante | nenhum contrato: `deposit(1)`, `transfer` ao vault, `redeem` |
| Token | `src/mocks/MockERC20.sol` (`mint` aberto, só no laboratório) |
| Teste Foundry | `test/protocol/VaultInflation.t.sol` |
| Cenário | `lab/scenarios/inflacao_vault.json` |
| Terminal | `lab/demo.sh` (opção 8) |
| Loja | card "Inflação do primeiro depositor" (`shop/public/app.js`, `ATTACKS.vault`); rotas `POST /api/lab/vault/new` e `/api/lab/vault/eve` (`shop/app/shop.js`) |
| Prova e2e | `shop/e2e/proofs.spec.js` (`inflacao: ...`) |

## Passo a passo do ataque
Números do laboratório: a vítima deposita `D = 10.000 TKN`; a Eve (nome convencional do atacante, de *eavesdropper*; conta #9) começa com
`D + 1 unidade`.

1. **Vault vazio.** A Eve deposita **1 unidade** (1 wei do token). Como `totalSupply == 0`, ela recebe
   `1` cota. Agora `totalSupply = 1` e `totalAssets = 1`.
2. **Doação.** A Eve faz `token.transfer(vault, D)`, direto, sem `deposit`. `totalSupply` continua `1`, mas
   `totalAssets = D + 1`. Cada cota "vale" ~10.000 TKN.
3. **Depósito da vítima.** A vítima faz `deposit(D)`:
   `shares = D × 1 / (D + 1) = 0,999…` → **0 cotas**. O vault pega os 10.000 TKN e emite 0 cotas.
4. **Resgate.** A Eve resgata sua única cota: `assets = 1 × (2D + 1) / 1`, ou seja, **tudo o que está no vault**
   (os 10.000 dela + os 10.000 da vítima).

Resultado: a Eve termina com `2D + 1` e a vítima com 0. O lucro dela (10.000 TKN) é exatamente o que a vítima perdeu.
Na rede real o atacante faz o passo 2 por *front-running* do depósito da vítima.

## Onde está o dinheiro?
É dinheiro real do vault: os 10.000 TKN **saem da carteira da vítima** (`approve` + `deposit`) e vão para o
vault, mas a vítima não recebe nenhuma cota que o represente. Quando a Eve resgata, o vault entrega a ela todo
o saldo. Quem perde é a vítima, e a doação de 10.000 da Eve volta para ela com a bonificação dos 10.000 da
vítima. Se o token fosse real (USDC, ETH), seria dinheiro real.

## Replicar no Foundry
```bash
forge test --match-contract VaultInflationTest -vv
```
- `test_FirstDepositorInflationStealsFromVulnerableVault`: a vítima recebe 0 cotas, a Eve sai com mais do que
  entrou e o vault zera.
- `test_FixedVaultResistsInflation`: a vítima recebe cotas, a Eve **perde** dinheiro e a vítima recupera
  praticamente tudo.
- `test_FixedVaultRejectsZeroShareDeposit`: o vault corrigido recusa um depósito que renderia 0 cotas.

## Replicar no terminal (rede local)
```bash
./lab/demo.sh        # opção 8: inflação do primeiro depositor
```
Dentro do submenu: **1** a wallet escolhida implanta um token e o vault vulnerável (ela será a vítima),
**2** executa os quatro passos (Eve deposita 1, doa 10.000, a vítima deposita 10.000 e a Eve resgata; o script
mostra `cotas da vitima: 0` e a Eve passando de 10.000 para 20.000), **3** implanta o vault corrigido para o mesmo
token, **2** de novo: a vítima recebe cotas e a **Eve termina com menos** do que começou.
Também está no menu: `./lab/menu.sh` → cenário `inflacao_vault`.

## Replicar na loja (carteira real do visitante)
Painel **🏦 Inflação do primeiro depositor** da loja (`http://127.0.0.1:3001`). Precisa reiniciar a loja se
ela foi iniciada antes deste ataque (as rotas `/api/lab/vault/*` são novas).

1. **Preparar**: o servidor cria um token e um vault **novos** (o estado se esgota, então a demo se repete),
   dá 10.000 TKN à sua carteira e `10.000 TKN + 1` à Eve; a Eve deposita 1 e doa 10.000.
2. **Depositar 10.000 TKN (eu sou a vítima)**: a sua carteira faz `approve` + `deposit`. O log mostra a conta
   que dá 0 cotas e a tabela mostra suas cotas e seus tokens.
3. **A Eve resgata a cota dela**: o log informa o lucro ou o prejuízo dela.

| Modo do seletor "Contratos" | Resultado |
|---|---|
| 🔓 vulneráveis | 0 cotas para a vítima; a Eve termina com 20.000 TKN (lucro de 10.000) |
| 🔒 corrigidos | a vítima recebe ~2 milhões de cotas; a Eve termina com ~5.000 TKN (prejuízo de ~5.000) e o vault guarda ~15.000 para a vítima |

## Como foi validado
- Foundry: os três testes passam.
- Terminal: `demo.sh` opção 8 contra um `anvil` local: vulnerável deixa a vítima com 0 cotas e a Eve com
  20.000; corrigido dá 1.999.999 cotas à vítima e a Eve fica abaixo do que começou.
- Loja, e2e: `proofs.spec.js` cria o vault do modo atual, a Eve infla, a vítima deposita 10.000 e a Eve resgata.
  Esperado: `cotas == 0` e Eve com mais de `D + 1` em `SHOP_MODE=vulnerable`; o contrário em `fixed`.
  `cd shop && npm run e2e:attack -- --grep inflacao` e `npm run e2e:fixed -- --grep inflacao`.
- Navegador (carteira gerada): vulnerável "Explorado" (lucro de 10.000 TKN), corrigido "Bloqueado" (prejuízo
  de ~5.000 TKN).

## Correção
Duas camadas em `MiniVaultFixed`:

1. **Cotas e ativos virtuais** (a técnica do ERC-4626 da OpenZeppelin ≥ 4.9):
   ```solidity
   shares = assets * (totalSupply + 1e6) / (totalAssets + 1);
   ```
   O vault finge ter 10^6 cotas e 1 unidade de ativo que não pertencem a ninguém. A doação passa a se
   repartir com essas cotas "mortas", e o atacante só recupera uma fração do que doou (no laboratório, ~5.000
   dos 10.000). Quanto maior o offset, mais cara fica a doação para o atacante.
2. **`require(shares > 0)`**: o depósito que renderia 0 cotas reverte em vez de tomar o dinheiro da vítima.

Defesas complementares: *seed* inicial queimando as primeiras cotas (como o `MINIMUM_LIQUIDITY` do Uniswap
V2), contabilidade interna de ativos (`totalAssets` por variável de estado, que ignora doações diretas),
`minShares` no `deposit` (a vítima exige um mínimo e reverte se o vault inflou) e criar o vault já com um
depósito inicial.

Limite deste laboratório: o `MiniVaultFixed` não oferece `minShares`, então a proteção depende só do vault.

## Caso real
- **Hundred Finance (abril de 2023, ~US$ 7 milhões)** e **Sonne Finance (maio de 2024, ~US$ 20 milhões)**:
  forks do Compound na Optimism com um mercado novo, vazio. O atacante depositou o mínimo, "doou" ativos ao
  contrato para inflar a taxa de câmbio das cotas e tomou emprestado muito mais do que o colateral valia.
  É a mesma matemática deste vault, aplicada a um mercado de empréstimo.
- A classe de bugs motivou os *virtual shares* e o *decimals offset* do ERC-4626 da OpenZeppelin.

## Checklist de auditoria
- `totalAssets` vem de uma contabilidade interna ou de `balanceOf(this)` (inflável)?
- `deposit` e `mint` exigem `shares > 0`? E `redeem`/`withdraw` exigem `assets > 0`?
- O vault usa cotas/ativos virtuais ou um depósito inicial queimado?
- O contrato oferece (ou o front exige) um `minShares` no depósito?
- Existe um mercado/pool recém-criado e vazio em produção?

## Fixação
- Divisão inteira arredonda para baixo, e quem decide o numerador e o denominador decide o arredondamento.
- Um saldo que qualquer um pode alterar por `transfer` não é uma contabilidade confiável.
- O primeiro depositor tem poder sobre o preço da cota: proteja o vault vazio.
