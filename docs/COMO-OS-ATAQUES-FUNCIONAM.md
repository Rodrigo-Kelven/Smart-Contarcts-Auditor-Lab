# Como os ataques funcionam (guia didático)

Este guia explica, sem pressupor experiência em segurança, **por que** cada
vulnerabilidade do laboratório existe, **como** o ataque acontece passo a passo
e **como** a correção o impede. Todos os exemplos rodam só na rede local
(Kurtosis), com contratos deste repositório.

> Valores de hacks reais citados aqui são **aproximados**; confira o
> post-mortem de cada caso antes de usá-los em uma apresentação.

## Antes de tudo: cinco ideias sobre contratos

1. **Contrato é código imutável com dinheiro dentro.** Depois do deploy, o
   código não muda. Um bug fica lá para sempre, e qualquer pessoa no mundo
   pode chamá-lo.
2. **Tudo é transação, e a transação é atômica.** Ou todos os passos dão certo,
   ou tudo é desfeito (`revert`). Isso é o que torna o *flash loan* possível.
3. **`msg.sender` × `tx.origin`.** `msg.sender` é quem chamou a função
   *diretamente*. `tx.origin` é quem assinou a transação *original*, mesmo que
   ela tenha passado por vários contratos no caminho.
4. **Contratos podem chamar contratos.** Quando seu contrato envia ETH com
   `call`, o destinatário (se for um contrato) **ganha o controle da execução**
   por um instante.
5. **Contratos leem preços de algum lugar.** De onde vem esse preço é uma das
   decisões de segurança mais importantes de um protocolo DeFi.

---

## 1. Reentrância

**Analogia.** Um caixa de banco entrega o dinheiro e *só depois* anota o saque
na ficha. Um cliente esperto pede o saque de novo, no meio da entrega, antes da
anotação. O caixa confere a ficha (ainda cheia) e paga outra vez, e outra.

**Passo a passo no laboratório** (`src/vulnerable/ReentrancyVault.sol`):

| # | O que acontece | Cofre | Atacante |
|---|---|---|---|
| 0 | Usuários legítimos depositaram | 3 ETH | — |
| 1 | O atacante deposita 1 ETH e chama `withdraw()` | 4 ETH | saldo registrado: 1 |
| 2 | O cofre lê o saldo (1) e envia 1 ETH **antes** de zerá-lo | 3 ETH | recebe 1 |
| 3 | O recebimento aciona o `receive()` do atacante, que chama `withdraw()` de novo | 3 ETH | saldo registrado ainda é 1 |
| 4 | O cofre paga de novo… (o ciclo se repete) | 2, 1, 0 ETH | acumula |
| 5 | Só no fim o cofre zera o saldo, tarde demais | 0 ETH | sai com 4 ETH |

**Causa raiz:** a função fez a *interação* (enviar ETH) antes do *efeito*
(atualizar o saldo).

**Correção** (`src/fixed/ReentrancyVaultFixed.sol`): duas camadas.
1. *Checks-Effects-Interactions*: zerar o saldo **antes** de enviar o ETH.
2. `nonReentrant`: uma trava que faz a segunda entrada reverter.

**O que um auditor procura:** qualquer chamada externa (`call`, `transfer`,
`safeTransfer`, callbacks de token) seguida de escrita em estado.

**Caso real:** *The DAO* (2016) perdeu cerca de 3,6 milhões de ETH (na época,
dezenas de milhões de dólares), o que levou à divisão Ethereum / Ethereum
Classic. A variante moderna é a **reentrância somente-leitura**: a função em si
não é reentrada, mas outro protocolo lê um estado intermediário e inconsistente.

---

## 2. `tx.origin` e phishing

**Analogia.** Um cofre que abre para "quem assinou o pedido de entrega" em vez
de "quem está na porta". Se você assina um papel entregue por um golpista
(achando que é um brinde), o cofre acha que *você* está pedindo.

**Passo a passo** (`src/vulnerable/TxOriginWallet.sol`, `src/exploits/PhishingAttacker.sol`):

1. A carteira só libera fundos se `tx.origin == owner`.
2. O atacante publica um contrato-isca com a função `claimReward()` (nome
   atraente, ex.: um "airdrop").
3. A vítima, dona da carteira, chama `claimReward()`. `tx.origin` = vítima.
4. Dentro da isca, o contrato chama `carteira.transfer(atacante, saldo)`.
5. Para a carteira, `tx.origin` ainda é a vítima. A checagem **passa** e o
   dinheiro sai, sem a vítima nunca ter chamado a carteira.

**Causa raiz:** autenticar por *quem começou a cadeia* em vez de *quem chamou*.

**Correção:** `msg.sender == owner`. Dentro da isca, `msg.sender` é a isca, não
a vítima, e a checagem falha.

**O que um auditor procura:** qualquer uso de `tx.origin` para autorização.

---

## 3. Controle de acesso ausente

**Analogia.** Um cofre com porta de aço e uma maçaneta dos fundos destrancada.

**Passo a passo** (`src/vulnerable/UnprotectedTreasury.sol`):

1. O construtor grava o `owner`, mas a função `withdrawAll()` **nunca o consulta**.
2. Qualquer endereço chama `withdrawAll()` e recebe todo o saldo.

Não há contrato atacante nem truque: o erro é **esquecer uma linha**.

**Correção:** `Ownable` + modifier `onlyOwner`. Quem não é dono recebe o erro
`OwnableUnauthorizedAccount`.

**Caso real:** *Parity Multisig* (2017): uma biblioteca compartilhada ficou sem
inicialização e sem proteção; alguém virou "dono" dela e a destruiu, deixando
centenas de milhares de ETH (algo na casa de US$ 150 milhões na época) **presos
para sempre**. Antes disso, outro bug de acesso permitira o roubo de cerca de
US$ 30 milhões.

**O que um auditor procura:** liste *todas* as funções `external`/`public` e,
para cada uma, pergunte: "quem deveria poder chamar isto?". Funções de
administração, `initialize`, `mint`, `upgrade`, `setX` são as mais críticas.

---

## 4. Flash loan + manipulação de oráculo

**Analogia.** Você precisa provar que tem muito dinheiro para um banco te
emprestar muito. Um amigo te empresta R$ 1 milhão por **um minuto**, sem
garantia, com a condição de recebê-lo de volta antes do minuto acabar. Você usa
o dinheiro para inflar o preço de algo que o banco usa como referência, pega um
empréstimo enorme com base nesse preço falso, devolve o milhão ao amigo e fica
com a diferença.

**Peças** (`src/mocks/`, `src/vulnerable/LendingPoolVulnerable.sol`):

- **Flash loan** (`SimpleFlashLender`): empresta sem colateral, desde que o
  valor volte **na mesma transação**. Como a transação é atômica, o prestador
  não corre risco: se não voltar, tudo reverte.
- **AMM (*Automated Market Maker*: corretora descentralizada em que um pool de duas moedas define o preço pela razão das reservas)** (`SimpleAMM`): pool de duas moedas em que o preço é `reservaB / reservaA`.
- **Pool de empréstimo vulnerável**: usa esse preço **instantâneo** da AMM para
  avaliar o colateral.

**Passo a passo** (`src/exploits/FlashLoanOracleAttacker.sol`):

1. Pega 20.000 WETH emprestados (sem capital próprio).
2. Vende os 20.000 WETH na AMM. O WETH fica "abundante" lá: o preço do WETH em XMR
   despenca e o atacante recebe XMR.
3. Deposita o XMR recebido como colateral no pool de empréstimo.
4. O pool consulta o preço **na mesma AMM que acabou de ser distorcida**. Com
   o WETH "barato", cada XMR de colateral permite pegar **mais WETH** emprestado.
5. Toma emprestado esse valor inflado, devolve o flash loan e embolsa a
   diferença (no laboratório: 4.000 WETH de lucro).

**Causa raiz:** usar o **preço à vista de uma única pool** como fonte de
verdade. Quem tem muito capital momentâneo (e o flash loan dá isso de graça)
controla esse preço dentro de uma transação.

**Correção** (`src/fixed/LendingPoolFixed.sol`): ler o preço de um oráculo
independente da pool (`ExternalPriceOracle`). Em produção: Chainlink, TWAP
(média de preço no tempo), várias fontes e checagem de dados velhos.

**Casos reais:** *Harvest Finance* (2020, algumas dezenas de milhões de dólares),
*Cream Finance* (2021, ~US$ 130 milhões), *Mango Markets* (2022, ~US$ 110
milhões): em todos, preços manipuláveis alimentaram decisões de empréstimo.

---

# Mais exemplos (para ampliar a palestra)

Estes ainda não têm contrato no laboratório (alguns estão no
[plano](PLANO.md)), mas aparecem constantemente em auditorias.

### 5. Overflow/underflow de inteiros
**Ideia:** um contador "dá a volta" como o hodômetro de um carro (0 − 1 vira
um número gigante).
**Padrão:** `saldo - valor` sem checagem em Solidity antigo (< 0.8) ou dentro
de `unchecked`.
**Caso:** *BeautyChain* (2018): uma multiplicação estourava e gerava saldo
astronômico.
**Defesa:** Solidity ≥ 0.8 (checa por padrão); revisar cada bloco `unchecked`.

### 6. `delegatecall` e proxies mal inicializados
**Ideia:** emprestar *o código* de outro contrato para rodar sobre o **seu
próprio** estado. Se o outro contrato tem uma função `initialize()` aberta,
qualquer um vira dono.
**Caso:** Parity (2017), e vários proxies *upgradeable* sem `initializer`.
**Defesa:** `initializer` do OpenZeppelin, `_disableInitializers()` na
implementação, cuidado com colisão de *storage layout*.

### 7. Retorno de chamada não verificado
**Ideia:** `token.transfer(...)` pode retornar `false` (em vez de reverter) e o
contrato seguir como se tivesse funcionado, contabilizando um pagamento que não
aconteceu.
**Defesa:** `SafeERC20` e checar o resultado de `call`. (O Slither aponta isso
nos mocks do laboratório.)

### 8. ETH forçado (`selfdestruct`)
**Ideia:** um contrato pode receber ETH à força, mesmo sem função `receive`. Se
a lógica compara `address(this).balance == X`, ela pode ser quebrada.
**Defesa:** nunca usar `balance` como contabilidade; manter saldo interno em
variável própria.

### 9. Replay de assinatura
**Ideia:** uma assinatura válida para "pagar 1 ETH" serve de novo, e de novo.
**Defesa:** *nonce* por assinatura, `chainId` e domínio (EIP-712), prazo de
validade.

### 10. Inflação do primeiro depositor (vaults ERC-4626)
**Ideia:** num vault em que as "cotas" valem `ativos / cotas`, o primeiro
depositor pode depositar 1 unidade, **doar** muito dinheiro direto ao contrato
e inflar o preço da cota. O depositor seguinte, ao arredondar para baixo, recebe
**zero cotas** e perde o depósito.
**Defesa:** cotas/ativos virtuais (offset), depósito mínimo inicial queimado.

### 11. Front-running e sandwich (MEV)
**Ideia:** transações pendentes são públicas. Um bot vê sua compra grande, compra
**antes** (subindo o preço), deixa a sua executar a um preço pior e vende
**depois** com lucro. Você paga a diferença.
**Defesa (do protocolo e do usuário):** limite de *slippage* (`amountOutMin`),
`deadline`, envio por relays privados, e *commit-reveal* onde fizer sentido.

### 12. Phishing de `approve` e "drainers"
**Ideia:** o usuário assina uma permissão ilimitada (`approve`/`permit`) para
um contrato de um site falso; depois o golpista move os tokens à vontade.
**Defesa:** limites exatos de aprovação, revogar permissões antigas, ler o que
se assina, uso de carteira de hardware e carteiras separadas.

### 13. Governança comprada por flash loan
**Ideia:** votos proporcionais a tokens em carteira no momento da votação:
toma-se emprestado, vota-se, devolve-se, tudo numa transação.
**Caso:** *Beanstalk* (2022, ~US$ 182 milhões).
**Defesa:** votos por *snapshot* de blocos anteriores, *timelock* entre
aprovação e execução, quórum e delegação.

---

## Como um auditor pensa (resumo)

1. **Mapeie** o dinheiro: onde entra, onde fica, quem pode tirá-lo.
2. **Mapeie** os poderes: quem pode mudar parâmetros, fazer upgrade, pausar.
3. **Liste as dependências externas** (oráculos, tokens, outros protocolos) e
   pergunte "e se mentirem, atrasarem ou forem manipulados?".
4. **Procure** os padrões acima função por função.
5. **Prove** com um teste (como os de `test/exploits/`): exploit funciona no
   vulnerável, falha no corrigido.
6. **Automatize** o que der: Slither (estático), fuzzing e invariantes (Foundry).

Próximo passo: o [catálogo completo de ataques](CATALOGO-DE-ATAQUES.md) por
segmento, com defesa e status de cada um no laboratório.
