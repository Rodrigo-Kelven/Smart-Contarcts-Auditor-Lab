# Rede local "de verdade" (multi-node, PoS)

O laboratório roda numa rede Ethereum local completa, subida com
[Kurtosis](https://docs.kurtosis.com) e o pacote
[`ethpandaops/ethereum-package`](https://github.com/ethpandaops/ethereum-package).
Foi escolhida no lugar de um dev node de nó único (como a Anvil) porque este não tem p2p,
consenso, validadores nem disputa por posição no bloco: justamente o que uma auditoria
precisa enxergar (validação, finalização, MEV (*Maximal Extractable Value*: lucro de quem insere ou reordena transações num bloco)).

Primeira vez com Kurtosis? Leia o guia simples em [KURTOSIS.md](KURTOSIS.md). Quer cada
contêiner, as portas e a arquitetura completa? Veja [KURTOSIS-APROFUNDADO.md](KURTOSIS-APROFUNDADO.md).
Todos os comandos explicados: [COMANDOS.md](COMANDOS.md). MetaMask e moedas: [WALLET.md](WALLET.md).

| | Dev node de nó único | Esta rede (Kurtosis) |
|---|---|---|
| Nós | 1 | 3 execução (2 geth + 1 reth) + 3 consenso (lighthouse) |
| Consenso | nenhum (automine) | PoS: LMD-GHOST + Casper FFG |
| Validadores | nenhum | 384 reais, atestando a cada slot |
| Bloco | na hora, a cada tx | 1 por slot (3 s), produzido por um validador |
| Mempool | não existe | público, ordenado por gorjeta (prioridade) |
| Sanduíche/MEV | ordem manual | front-run e back-run reais, por gorjeta |
| `evm_snapshot`, `setBalance`, impersonation | sim | **não existem** |
| Subir | 1 s | ~3 min na primeira vez (imagens Docker) |
| Recursos | mínimos | ~10 contêineres (Docker) |

## Subir e usar

Pré-requisitos: Docker, Foundry e o [Kurtosis CLI](https://docs.kurtosis.com/install)
(basta o binário no `PATH`, por exemplo `~/.local/bin`).

```bash
./lab/chain-up.sh      # sobe a rede; grava ~/.cache/blockchain-security-lab/chain.env
./lab/lab.sh           # deploy + menu
./lab/demo.sh          # demos de ataque/correção (outro terminal)
./lab/bots.sh          # atividade aleatória
./lab/dashboard.sh     # painel com validadores REAIS (Beacon API)
./lab/mev.sh           # sanduíche de verdade no mempool
./lab/chain-down.sh    # derruba tudo
```

A rede é definida em [lab/network.yaml](../lab/network.yaml): participantes, 3 s por slot,
as 20 contas públicas do Foundry com 1 milhão de ETH cada e **portas fixas**
(`port_publisher`): RPC do nó 1 em `http://127.0.0.1:32003`, Beacon em 33001 e o **Dora**
(explorador de slots, épocas e validadores) em 36000. O `chain-up.sh` imprime tudo isso e
grava em `chain.env`, que os demais scripts leem ([lab/chain-lib.sh](../lab/chain-lib.sh)).

## MetaMask passo a passo

1. **Adicionar a rede**: seletor de rede → Adicionar rede → manualmente. Nome
   `Lab Real`, URL RPC `http://127.0.0.1:32003`, ID da cadeia `3151908`, símbolo `ETH`.
2. **Informar a wallet**: rode `./lab/lab.sh` e cole o endereço quando ele pedir. O deploy
   envia **50 ETH + 10 000 WETH + 10 000 XMR** para ele.
3. **Ver os tokens**: *Importar tokens* com os endereços `TokenA (WETH)` e `TokenB (XMR)`
   impressos no deploy.
4. **Mais saldo**: menu do `lab.sh`, opção 2 (ETH ou tokens) ou
   `./lab/fund-wallet.sh <endereco> <ETH>`. O saldo aparece em até 1 slot (3 s).
5. **Assinar pelo MetaMask**: menu opção 6 mostra as chaves públicas das contas do
   laboratório; importe uma no MetaMask para enviar transações pela extensão.
6. **Depois de derrubar e subir a rede** a cadeia recomeça no bloco 0 com o mesmo chain id,
   e o MetaMask pode ignorar blocos "antigos" ou reclamar de nonce: Configurações →
   Avançado → *Limpar dados da aba de atividade*.

Verificado por linha de comando: deploy financiando uma wallet externa (50 ETH + 10 000
WETH/XMR), ETH extra pelo menu (50 → 55) e mint/transferência de tokens. A conexão pela
**extensão MetaMask** em si precisa ser conferida por você (passos acima).

## Como os scripts assinam

Não há impersonation: cada transação é assinada com a chave da conta, derivada **em tempo
de execução** da mnemônica pública do Foundry (`key_of` em `lab/chain-lib.sh`). Por isso só
as contas do laboratório assinam pelo terminal; a *sua* wallet do MetaMask recebe saldo e
assina pela própria extensão. A opção "Restaurar" da demo reimplanta os contratos
(endereços novos): não existe `evm_revert`, e fundos perdidos continuam perdidos, como numa
chain de verdade. A campanha (`lab/campaign.sh`) é simulação em memória e não usa a rede.

## Painel com consenso real

O painel lê a Beacon API: slot e época, proponente do slot, atestações no bloco,
validadores ativos, épocas justificada e finalizada, peers e versão do cliente. Sem
finalização por mais de 4 épocas ele avisa que menos de 2/3 dos validadores estão atestando.

## Sanduíche (MEV) real: `lab/mev.sh`

Um *searcher* (conta #1) observa as transações **pendentes**. Ao ver uma troca da vítima
(conta #3), envia um *front-run* com gorjeta maior e um *back-run* com gorjeta menor; o
produtor do bloco ordena por gorjeta e o sanduíche se forma. O relatório mostra bloco e
posição de cada transação.

```bash
./lab/mev.sh                 # vítima no roteador VULNERÁVEL
ROUTER=fixed ./lab/mev.sh    # vítima no roteador CORRIGIDO
```

Resultado de referência (10 000 WETH, pool de exemplo):

| Roteador da vítima | Vítima | Atacante |
|---|---|---|
| Vulnerável (ignora `amountOutMin`) | recebe ~30 % menos | **lucro** de ~2 885 WETH |
| Corrigido (respeita `amountOutMin`) | troca reverte, só perde o gás | **prejuízo** de ~201 WETH em taxas |

Na vida real nada garante que as três transações caiam no mesmo bloco; quando isso não
acontece, o relatório diz "dividido" e o resultado varia.

## Testes de resiliência: `lab/chaos.sh`

Atua só na enclave `lab-chain` (recusa se `ENCLAVE`/`CHAIN_ID` não forem os do lab ou se o RPC não for local).

```bash
./lab/chaos.sh status                    # bloco, slot e épocas justificada/finalizada (Beacon API)
./lab/chaos.sh stop-node el-2-geth-lighthouse   # nomes: kurtosis enclave inspect lab-chain
./lab/chaos.sh start-node el-2-geth-lighthouse
./lab/chaos.sh mempool-spam 100          # 100 txs de 1 wei entre contas do lab, sem esperar inclusão
```

Resultado esperado: com 1 de 3 nós parado (2/3 dos validadores ativos, acima do limiar de 2/3 da
finalização), a chain segue produzindo blocos e a época finalizada continua avançando; ao religar,
o nó sincroniza sozinho. Parando 2 de 3, a finalização para (a época finalizada fica congelada) até
religar. O nó 1 não pode ser parado, pois é o ponto de acesso dos scripts e do painel.

## Limitações conhecidas

- **Blockscout** do pacote não sobe nesta versão (o verificador de contratos exige
  configuração extra), então foi removido; blocos e transações ficam no painel e
  slots/validadores no Dora.
- Só o nó 1 é consultado pelo painel e pelos scripts; os outros servem para consenso e para
  derrubar nós (`kurtosis service stop lab-chain el-2-geth-lighthouse`).
- O túnel do `lab.sh` aponta para o RPC do nó 1; não há acesso direto pela LAN.
- Alternativa mais leve, se precisar: Hyperledger Besu privado (QBFT) em docker-compose
  (consenso BFT, sem camada beacon). Não implementada aqui.
