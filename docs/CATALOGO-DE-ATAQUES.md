# Catálogo de ataques por segmento

Visão de auditoria de **o que pode dar errado** em cada camada, com a defesa
correspondente. É um catálogo **conceitual e defensivo**; o laboratório só
reproduz, em chain local e contra contratos próprios, os itens marcados como
`existe` ou `planejado`.

Legenda de status: **existe** = já no laboratório · **planejado** = no
[plano](PLANO.md) · **conceitual** = só explicado aqui.
Explicação passo a passo dos principais: [guia didático](COMO-OS-ATAQUES-FUNCIONAM.md).
Valores de casos reais são aproximados; confira a fonte.

## 1. Smart Contracts (o código)

| Ataque | Como funciona (1 linha) | Caso real | Defesa | Status |
|---|---|---|---|---|
| Reentrância | Chamada externa antes de atualizar o estado permite entrar de novo | The DAO (2016) | CEI + `nonReentrant` | existe |
| Controle de acesso ausente/fraco | Função sensível sem verificação de quem chama | Parity (2017) | `onlyOwner`/roles, revisar toda função pública | existe |
| `tx.origin` para autorização | Autentica por quem iniciou a cadeia, não por quem chamou | Padrão clássico de phishing | `msg.sender` | existe |
| Overflow/underflow | Aritmética "dá a volta" | BeautyChain (2018) | Solidity ≥ 0.8, cuidado com `unchecked` | existe (`test/exploits/NewScenarios.t.sol`) |
| `delegatecall` / proxy não inicializado | Código alheio roda sobre seu estado; `initialize` aberta | Parity (2017) | `initializer`, `_disableInitializers`, layout de storage | existe (`test/exploits/NewScenarios.t.sol`) |
| Retorno não verificado | `transfer` retorna `false` e o fluxo segue | Vários | `SafeERC20`, checar `call` | conceitual (Slither já aponta nos mocks) |
| ETH forçado (`selfdestruct`) | Saldo alterado à força quebra lógica baseada em `balance` | Padrão clássico | Contabilidade interna própria | conceitual |
| Replay de assinatura | Assinatura reutilizada em outra tx/cadeia | Vários | Nonce, EIP-712, `chainId`, prazo | existe (`test/exploits/NewScenarios.t.sol`) |
| Colisão de storage (proxy) | Variáveis de proxy e implementação se sobrescrevem | Vários | Slots EIP-1967, ferramentas de layout | conceitual |
| DoS por laço/pagamento em massa | Um destinatário que reverte trava todo o fluxo | Padrões de leilão | Pull payment, limites de laço | conceitual |
| Aleatoriedade fraca | `blockhash`/`timestamp` são previsíveis | Jogos on-chain | VRF (ex.: Chainlink) | conceitual |
| Dependência de timestamp | Validador ajusta o horário em pequena margem | Vários | Tolerâncias, não usar para valor crítico | conceitual |
| Race do `approve` | Gasto da permissão antiga e da nova | ERC-20 clássico | `increaseAllowance`, zerar antes | conceitual |
| Upgrade malicioso/admin comprometido | Quem controla o upgrade controla os fundos | Vários | Multisig, timelock, auditoria do upgrade | conceitual |

## 2. Protocolos DeFi (a economia)

| Ataque | Como funciona (1 linha) | Caso real | Defesa | Status |
|---|---|---|---|---|
| Manipulação de oráculo (preço spot) | Flash loan distorce o preço lido pelo protocolo | Harvest (2020), Cream (2021), Mango (2022) | TWAP, Chainlink, múltiplas fontes, staleness | existe |
| Flash loan (amplificador) | Capital sem garantia dentro de uma tx | Presente em vários dos acima | Não depender de estado instantâneo | existe |
| Sandwich / front-running (MEV (*Maximal Extractable Value*: lucro de quem insere ou reordena transações num bloco)) | Bot compra antes e vende depois da sua tx | Contínuo na Ethereum | `amountOutMin`, `deadline`, relays privados | existe (`test/protocol/SandwichAttack.t.sol`) |
| Inflação do primeiro depositor (vault) | Doação infla a cota; próximo depositor recebe 0 | Forks de Compound/ERC-4626 | Offset virtual, depósito inicial queimado | existe (`test/protocol/VaultInflation.t.sol`) |
| Liquidação abusiva | Preço manipulado liquida posições saudáveis | Vários | Fator de fechamento, TWAP, bônus limitado | existe (`test/protocol/MiniLendOracle.t.sol`) |
| Governança por flash loan | Toma emprestado, vota, devolve | Beanstalk (2022, ~US$ 182 mi) | Snapshot, timelock, quórum | existe (`test/exploits/NewScenarios.t.sol`) |
| Reentrância somente-leitura | Protocolo B lê estado inconsistente do A no meio da execução | Vários | Travar leituras sensíveis | existe (`test/exploits/NewScenarios.t.sol`) |
| Doação / erro de contabilidade | Saldo "doado" quebra a verificação de saúde | Euler (2023, ~US$ 197 mi) | Invariantes, fuzzing, auditoria de cada caminho | conceitual |
| Rug pull / mint oculto | Dono retira liquidez ou imprime tokens | Frequente em tokens pequenos | Liquidez travada, renúncia de poderes, auditoria | conceitual |
| Token com taxa/rebase | Valor recebido ≠ valor enviado quebra contas | Vários | Medir saldo antes/depois, lista de tokens | conceitual |
| Impacto de preço / slippage | Trocas grandes em pool rasa distorcem o preço | Pools de baixa liquidez | Limite de impacto, liquidez mínima | conceitual |
| Erro de inicialização / raiz de confiança | Valor padrão vira "prova válida" | Nomad (2022, ~US$ 190 mi) | Testes de caminho feliz **e** de valores zero | conceitual |
| Falha na verificação de assinaturas | Bridge aceita mensagem falsa | Wormhole (2022, ~US$ 325 mi) | Verificação rigorosa, auditoria dedicada | conceitual |

> **Loja didática (`shop/`):** a aplicação web de exemplo reproduz, em `127.0.0.1` e com
> dados fictícios, quatro falhas de aplicação (preço vindo do cliente, IDOR em pedidos,
> pagamento on-chain não conferido, XSS refletido na busca). Os cenários `loja_*` ficam no
> `./lab/menu.sh`. Detalhes e provas em [shop/README.md](../shop/README.md). O pagamento
> real depende da chain no ar; o modo offline (`SHOP_PAYMENT=mock`) não confere valor nem
> destinatário.

## 3. A própria blockchain (consenso, rede, infraestrutura, carteiras)

O laboratório roda numa rede multi-node (validadores, atestações e finalização reais,
veja `docs/REDE-REAL.md`), mas ataques a **consenso, rede e infraestrutura** (51 %, eclipse,
BGP) não são reproduzidos aqui. Ficam no catálogo como **conceituais**, para orientar
modelos de ameaça e auditorias de infraestrutura.

| Ameaça | Como funciona (1 linha) | Defesa | Status |
|---|---|---|---|
| Ataque de 51% / maioria de validadores | Quem controla a maioria reescreve histórico recente | Descentralização, custo econômico alto, confirmações extras | conceitual |
| Reorg / double spend | Transação "confirmada" é desfeita numa reorganização | Esperar finalidade, mais confirmações | conceitual |
| Mineração egoísta / *time-bandit* | Reter blocos ou reescrever para capturar valor | Incentivos do protocolo, finalidade rápida | conceitual |
| Long-range (PoS) | Chaves antigas reescrevem história remota | Pontos de controle fracos (*weak subjectivity*) | conceitual |
| Eclipse | Isolar um nó de rede só com pares maliciosos | Diversidade de pares, conexões de saída fixas | conceitual |
| Sybil | Muitas identidades falsas para influenciar a rede | Custo de identidade (stake/PoW) | conceitual |
| MEV (extração por ordenação) | Quem ordena transações lucra com a ordem | PBS, relays privados, *intents* | conceitual |
| DoS (spam, mempool, nó) | Entupir a rede ou os nós | Taxas, limites de gás, rate limit | conceitual |
| Resiliência: nó parado e spam de mempool (na enclave do lab) | Um nó fora ou mempool cheio atrasa a inclusão; a finalização deve continuar com a maioria | Vários nós, limites de gás, monitoramento do painel | existe (`lab/chaos.sh`, cenário `no_parado`, `mempool_spam`; só na enclave do lab) |
| Sequestro de BGP/DNS do front-end ou RPC | Usuário é levado a um site/RPC falso | DNSSEC, ENS/IPFS, verificação de contratos | conceitual |
| RPC exposto sem controle | Endpoint de nó aberto na internet vira alvo | Autenticação, rede privada, limites | conceitual (relevante ao túnel do lab) |
| Comprometimento de chaves de validadores/ponte | Poucas chaves controlam muito valor | Multisig robusto, HSM, limites de saque, monitoramento | conceitual (Ronin, 2022, ~US$ 625 mi) |
| Ataques a pontes (*bridges*) | Falha numa verificação libera fundos do outro lado | Auditoria, limites, pausas de emergência | conceitual (Poly Network, 2021) |
| Cadeia de suprimentos (npm, front-end) | Dependência ou site adulterado altera o que o usuário assina | Travar versões, SRI, revisão de dependências | conceitual |
| Phishing, drainers, envenenamento de endereço | Usuário assina o que não entende ou copia endereço falso | Hardware wallet, simular tx, listas de endereços | conceitual |
| Vazamento de seed/chave | Chave privada exposta compromete tudo | HSM, multisig, nunca colar em sites | conceitual |

## Como usar este catálogo numa auditoria

1. Defina o **escopo**: contratos, protocolo, infraestrutura ou os três.
2. Percorra a tabela do segmento e marque, para cada linha, "aplicável?" e
   "como foi verificado?" (teste, revisão, ferramenta).
3. Priorize por **impacto × facilidade** (dinheiro em risco vs. capital e
   conhecimento necessários).
4. Registre cada achado com: descrição, causa raiz, prova (teste), correção
   sugerida e verificação da correção. O laboratório automatiza essa estrutura
   em `test/exploits/` e, na Fase 5, na campanha antes/depois.
