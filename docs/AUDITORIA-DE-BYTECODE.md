# Auditoria de bytecode: seletores de função e o que o auditor procura

Este guia mostra como ler um contrato **sem o código-fonte**, só pelo bytecode. Ele explica como diagnosticar os seletores de função e quais funções, assinaturas e opcodes um auditor examina primeiro.

Relacionado: [Controle de acesso ausente](ataques/01-controle-de-acesso.md) · [Catálogo de ataques](CATALOGO-DE-ATAQUES.md) · [Como os ataques funcionam](COMO-OS-ATAQUES-FUNCIONAM.md).

---

## 1. Conceitos básicos

### 1.1 Seletor de função (function selector)

Quando você chama uma função, o primeiro dado do `calldata` são **4 bytes** que dizem à EVM qual função executar. Esses 4 bytes são os primeiros 4 bytes do `keccak256` da assinatura canônica da função:

```
selector = primeiros_4_bytes( keccak256("withdrawAll()") ) = 0x853828b6
```

Regras da assinatura canônica:

- Não tem espaços nem nomes de parâmetros: `transfer(address,uint256)`.
- Os tipos aparecem por extenso: `uint256`, nunca `uint`.
- O tipo de retorno **não** entra na assinatura.

Você pode calcular qualquer seletor com o Foundry:

```bash
cast sig "withdrawAll()"                 # 0x853828b6
cast 4byte 0x853828b6                    # busca o nome no banco público (4byte.directory)
```

### 1.2 Como o bytecode usa o seletor

O bytecode de um contrato Solidity começa com um **dispatcher**: ele lê os 4 primeiros bytes do calldata e compara com cada seletor conhecido. No bytecode isso aparece como uma sequência repetida:

```
PUSH4 0x853828b6   ; seletor da função
EQ                 ; compara com o calldata
PUSH2 <destino>    ; endereço do corpo da função
JUMPI              ; pula se for igual
```

Por isso, procurar `PUSH4 <valor>` no bytecode dá a **lista das funções externas** do contrato, mesmo sem o fonte.

### 1.3 Ferramentas para extrair os seletores

| Ferramenta | Uso |
|---|---|
| `cast code <endereço> --rpc-url <rpc>` | baixa o bytecode implantado de um contrato |
| `cast disassemble <bytecode>` | converte o bytecode em opcodes legíveis |
| `cast 4byte <seletor>` | resolve um seletor para o nome da função |
| `cast sig "<assinatura>"` | calcula o seletor de uma assinatura |
| `cast selectors <bytecode>` | lista os seletores presentes no bytecode |

### 1.4 Bancos de assinaturas online

O seletor é um hash, então não dá para "desfazer" `0x853828b6` e chegar ao nome. Os bancos abaixo guardam assinaturas já conhecidas: você cola o seletor e eles devolvem a assinatura original (`0x853828b6` → `withdrawAll()`). São gratuitos.

| Banco | Endereço | Observação |
|---|---|---|
| 4byte.directory | <https://www.4byte.directory/> | Colaborativo: qualquer pessoa registra assinaturas. É a base que o `cast 4byte` consulta. |
| OpenChain Signature Database | <https://openchain.xyz/signatures> | Alternativa com busca por seletor e por assinatura, também consultável por API. |

Como usar:

1. Cole o seletor (ex.: `0x853828b6`) no campo de busca do site.
2. Leia a assinatura devolvida. Se houver **mais de uma**, há colisão ou assinaturas falsas registradas: veja a seção 6.
3. Para conferir, calcule o caminho inverso: `cast sig "withdrawAll()"` deve dar o mesmo seletor.

Se o seletor não aparece em nenhum banco, a função provavelmente é personalizada. Nesse caso, só a leitura dos opcodes (seção 3.5) mostra o que ela faz.

### 1.5 Exploradores com simulação e trace de transação

Os bancos de assinaturas resolvem *qual função* foi chamada; para entender *o que a chamada fez* (fluxo de valor entre contratos, mudanças de estado, quem recebeu o quê), um bloco explorer comum não basta — é preciso um explorador com trace de chamadas.

| Ferramenta | Endereço | O que oferece |
|---|---|---|
| Phalcon Explorer (BlockSec) | <https://blocksec.com/explorer> (docs: <https://docs.blocksec.com/phalcon/phalcon-explorer>) | Simulação e debug de transação, fluxo de invocação (call trace) entre contratos, código-fonte verificado, mudanças de saldo e de estado, e gas profiler. Cobre mais de 20 redes públicas (Ethereum, BSC, Arbitrum, Base, Polygon, Solana, Linea, testnets como Sepolia/Hoodi). |

Como usar: cole o hash de uma transação já confirmada numa rede suportada, ou use a simulação para testar uma transação hipotética antes de enviá-la. O fluxo de invocação mostra cada `CALL`/`DELEGATECALL` feito, na ordem, com os valores e o estado antes/depois — útil para confirmar visualmente o que os opcodes (seção 3) só mostram em texto bruto.

Limite para este laboratório: o Phalcon Explorer só indexa redes públicas que ele suporta. A chain local do Kurtosis (seção 5) não é uma delas, então, para transações daqui, o trace tem de ser lido com `cast run <hash> --rpc-url <rpc> -vvvv` ou via opcodes (seção 3.5).

---

## 2. Diagnóstico de um bytecode real

Ao analisar os opcodes e os seletores presentes no bytecode enviado, foram identificadas as funções abaixo:

| Seletor | Assinatura | Papel |
|---|---|---|
| `0x8da5cb5b` | `owner()` | consulta o dono do contrato |
| `0x715018a6` | `renounceOwnership()` | renuncia à propriedade |
| `0xf2fde38b` | `transferOwnership(address)` | transfere a propriedade |
| `0xd0e30db0` | `deposit()` | recebe ETH e emite um evento |
| `0x853828b6` | `withdrawAll()` | saca todo o saldo do contrato |

Todos os seletores foram conferidos com `cast sig` e batem com as assinaturas.

### 2.1 O que o conjunto de funções revela

- `owner`, `renounceOwnership` e `transferOwnership` são exatamente a interface do `Ownable` da OpenZeppelin. Há controle de acesso baseado em **um único dono**.
- `deposit` e `withdrawAll` formam uma **tesouraria**: entra ETH por `deposit()`, e o dono tira tudo por `withdrawAll()`.
- Não há `withdraw(uint256)` nem saldo por usuário. Um contrato assim não tem o padrão clássico de reentrância, que depende de saldos individuais atualizados depois da chamada externa. Essa conclusão vem do conjunto de funções e deve ser **confirmada lendo os opcodes** (ver seção 5).

### 2.2 Qual contrato do laboratório é esse

O conjunto de funções é o do [`UnprotectedTreasuryFixed`](../src/fixed/UnprotectedTreasuryFixed.sol): `Ownable` mais `deposit()` mais `withdrawAll()` com `onlyOwner`.

A versão vulnerável, [`UnprotectedTreasury`](../src/vulnerable/UnprotectedTreasury.sol), tem `owner()`, `deposit()` e `withdrawAll()`, mas **não tem** `renounceOwnership` nem `transferOwnership`. Ela guarda o `owner` e nunca o usa em `withdrawAll()`.

| Função | `UnprotectedTreasury` (vulnerável) | `UnprotectedTreasuryFixed` (corrigido) |
|---|---|---|
| `owner()` | sim | sim |
| `transferOwnership(address)` | não | sim |
| `renounceOwnership()` | não | sim |
| `deposit()` | sim | sim |
| `withdrawAll()` | **sem checagem de dono** | `onlyOwner` |

Dica de auditoria: comparar o conjunto de seletores de dois bytecodes já diz se eles são o mesmo contrato, ou se um deles recebeu o `Ownable`. O diagnóstico acima corresponde ao contrato **corrigido**.

### 2.3 Limite do diagnóstico por seletores

Os seletores dizem **quais funções existem**, não **quem pode chamá-las**. O bytecode que tem `withdrawAll()` pode estar protegido (`Fixed`) ou aberto (`UnprotectedTreasury`). Para saber qual dos dois é, você precisa:

1. Ler o corpo da função: procurar `CALLER` seguido de `SLOAD` e `EQ` antes do `CALL` que envia o ETH.
2. Ou testar em rede local: chamar `withdrawAll()` com uma conta que não é o dono. O script [`lab/exploit-manual.sh`](../lab/exploit-manual.sh) faz isso (ver [WALLET.md](WALLET.md)).

---

## 3. O que um auditor procura

Auditores focam em funções que **movem fundos**, **mudam permissões**, **trocam a lógica** ou **fazem chamadas externas**. As tabelas abaixo agrupam as assinaturas mais visadas por categoria. Todos os seletores foram verificados com `cast sig`.

### 3.1 Movimentação de fundos e saques (risco crítico)

Funções que transferem ETH ou tokens ERC-20/ERC-721 são o alvo número um para reentrância, roubo de liquidez e drenagem por falta de validação.

| Seletor | Assinatura | O que o auditor verifica |
|---|---|---|
| `0x3ccfd60b` | `withdraw()` | Se segue o padrão *Checks-Effects-Interactions* e valida o saldo antes de enviar. |
| `0x2e1a7d4d` | `withdraw(uint256)` | Se há validação contra saque maior que o saldo do usuário. |
| `0x853828b6` | `withdrawAll()` | Se só o dono pode chamar. Se puder só o dono, há risco de centralização (*rug pull*). Se qualquer um puder, é a vulnerabilidade de controle de acesso. |
| `0xa9059cbb` | `transfer(address,uint256)` | Uso correto de `SafeERC20`: alguns tokens não retornam `bool`. |
| `0x23b872dd` | `transferFrom(address,address,uint256)` | Se o `allowance` é descontado corretamente. |
| `0x095ea7b3` | `approve(address,uint256)` | Aprovações infinitas (`type(uint256).max`) e risco de *front-running*. |

### 3.2 Controle de acesso e privilégios (centralização)

Auditores mapeiam toda função protegida por modificadores como `onlyOwner` ou `onlyRole`, para achar pontos únicos de falha ou risco de golpe pelos criadores.

| Seletor | Assinatura | O que o auditor verifica |
|---|---|---|
| `0xf2fde38b` | `transferOwnership(address)` | Se a transferência é em duas etapas (`acceptOwnership`, seletor `0x79ba5097`), para evitar perda de acesso por endereço errado. |
| `0x715018a6` | `renounceOwnership()` | Se renunciar trava o contrato para sempre, por exemplo um contrato pausado sem dono. |
| `0x2f2ff15d` | `grantRole(bytes32,address)` | Quem detém o `DEFAULT_ADMIN_ROLE` e pode criar novos administradores. |
| `0x8456cb59` | `pause()` | Se o administrador pode congelar os fundos dos usuários arbitrariamente. |
| `0x3f4ba83a` | `unpause()` | Condições para retomar as operações. |

### 3.3 Criação e destruição de supply (tokens)

Em tokens e protocolos DeFi, funções que alteram a oferta total podem destruir o valor do ativo se ficarem expostas.

| Seletor | Assinatura | O que o auditor verifica |
|---|---|---|
| `0x40c10f19` | `mint(address,uint256)` | Se há teto (*cap*) ou se o dono pode cunhar tokens infinitos. |
| `0x42966c68` | `burn(uint256)` | Se o usuário só consegue queimar os próprios tokens. |
| `0x79cc6790` | `burnFrom(address,uint256)` | Se exige aprovação explícita do dono dos tokens antes da queima. |
| `0xf9f92be4` | `blacklist(address)` | Capacidade de censurar endereços e impedir transferências. |

### 3.4 Atualização de lógica e proxies (upgradability)

Contratos atualizáveis (UUPS, Transparent Proxy, Diamond) permitem trocar todo o código por trás do endereço principal.

| Seletor | Assinatura | O que o auditor verifica |
|---|---|---|
| `0x3659cfe6` | `upgradeTo(address)` | Se a atualização é protegida contra chamadores não autorizados. |
| `0x4f1ef286` | `upgradeToAndCall(address,bytes)` | Se o `delegatecall` executado na atualização pode alterar o *storage* de forma maliciosa. |
| `0x8129fc1c` | `initialize()` | **Crítico**: se foi chamada no deploy. Se ficar aberta, qualquer atacante assume o controle do proxy. |

### 3.5 Funções especiais e opcodes de baixo nível

Além dos seletores, auditores varrem o bytecode em busca de instruções perigosas e de funções sem nome.

| Item | O que é | Por que preocupa |
|---|---|---|
| `receive()` / `fallback()` | Executadas quando o contrato recebe ETH puro ou uma chamada com seletor inexistente. | Lógica complexa pode estourar o limite de gás (2300 em `transfer`/`send`) ou abrir brecha de reentrada. |
| `DELEGATECALL` (`0xf4`) | Executa código de outro contrato **no contexto e no storage** do atual. | Principal fonte de falhas catastróficas quando o endereço-alvo é manipulável. |
| `SELFDESTRUCT` (`0xff`) | Destrói o contrato e envia o saldo à força para um endereço, ignorando `receive()`. | Está depreciado nas versões recentes da EVM, mas ainda aparece em contratos legados. |
| `CALL` (`0xf1`) | Chamada externa com valor. | Ponto onde a reentrância acontece: o estado precisa estar atualizado **antes** dele. |
| `CALLER` (`0x33`) | Empurra `msg.sender` na pilha. | Quando aparece antes de um `EQ` contra um `SLOAD`, é a assinatura de uma checagem de dono. |
| `ORIGIN` (`0x32`) | Empurra `tx.origin`. | Usado como autenticação, permite ataque de phishing. |

---

## 4. Checklist rápido de triagem

Ao receber um bytecode desconhecido, nesta ordem:

1. **Baixar e desmontar**: `cast code <endereço>`, depois `cast disassemble`.
2. **Listar os seletores** e resolver os nomes com `cast 4byte`.
3. **Marcar funções que movem fundos** (seção 3.1) e perguntar: quem pode chamar?
4. **Marcar funções de privilégio** (seção 3.2) e perguntar: há dono único? Há `renounceOwnership`?
5. **Procurar `DELEGATECALL`, `SELFDESTRUCT` e `initialize()`** (seções 3.4 e 3.5).
6. **Confirmar a proteção de cada função sensível**: `CALLER` + `SLOAD` + `EQ` + `JUMPI` antes do `CALL`.
7. **Reproduzir em rede local** com uma conta que não é dona. Se a chamada passar, a proteção não existe.

---

## 5. Prática no laboratório

Os passos abaixo reproduzem o diagnóstico com os contratos do repositório.

```bash
# 1. Compilar e pegar o bytecode implantado de cada versão
forge build
jq -r '.deployedBytecode.object' out/UnprotectedTreasury.sol/UnprotectedTreasury.json      > /tmp/vuln.hex
jq -r '.deployedBytecode.object' out/UnprotectedTreasuryFixed.sol/UnprotectedTreasuryFixed.json > /tmp/fixed.hex

# 2. Listar os seletores de cada um e comparar
cast selectors "$(cat /tmp/vuln.hex)"
cast selectors "$(cat /tmp/fixed.hex)"

# 3. Desmontar e procurar a checagem de dono em withdrawAll
cast disassemble "$(cat /tmp/fixed.hex)" | grep -nE 'CALLER|SLOAD|EQ|CALL$'
```

O resultado esperado é que o corrigido tenha `transferOwnership` e `renounceOwnership` a mais, e `CALLER` seguido de `EQ` no caminho de `withdrawAll`. O vulnerável vai direto ao `CALL` sem comparar o `CALLER`.

Para confirmar na prática, rode o ataque de controle de acesso com uma conta que não é dona:

```bash
./lab/exploit-manual.sh
```

Veja o passo a passo em [ataques/01-controle-de-acesso.md](ataques/01-controle-de-acesso.md).

---

## 6. Cuidados com a análise de bytecode

- **Seletor igual não é função igual.** Colisões de seletor existem (4 bytes são poucos). Confirme pelo comportamento, não só pelo nome.
- **O 4byte.directory e o OpenChain são colaborativos** (seção 1.4). Um nome resolvido pode ser de outra função que colide, ou de uma assinatura falsa registrada de propósito. Trate como pista.
- **O Phalcon Explorer (seção 1.5) é um serviço externo e só cobre redes públicas suportadas** — não enxerga a chain local do Kurtosis. Além disso, é uma ferramenta de terceiros: não cole hashes/endereços sensíveis que você não queira associar publicamente a uma conta.
- **Proxies escondem a lógica.** O bytecode do proxy só tem o `fallback` com `DELEGATECALL`. Analise também o contrato de implementação.
- **Bytecode ofuscado.** Funções sem nome público e *selectors* calculados em tempo de execução escapam da lista simples. Nesses casos, a leitura de opcodes é obrigatória.
- **Só teste em contratos seus ou em laboratório.** Chamar funções de contratos de terceiros sem autorização não é auditoria.
