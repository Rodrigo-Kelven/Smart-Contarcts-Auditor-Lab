# Laboratório de Segurança Blockchain / Smart Contracts / DeFi

Um laboratório **local** para aprender e demonstrar auditoria de segurança em blockchain,
smart contracts e DeFi. Ele sobe uma rede Ethereum de verdade no seu notebook (validadores,
vários nós, mempool), implanta contratos **vulneráveis** ao lado das versões **corrigidas** e
deixa você **atacar, corrigir e provar a correção**, por testes, por scripts ou pela sua
própria wallet do MetaMask.

> ⚠️ **Tudo roda numa rede isolada (chain id 3151908), sem valor real.** As chaves usadas são as
> da mnemônica padrão do Foundry: **públicas**. Nunca as use em rede real e nunca importe uma
> chave real aqui. Regras do repositório: [SECURITY.md](SECURITY.md).

## Perdido? Comece por aqui

O laboratório tem quatro peças. Entender isto já resolve metade da confusão:

| Peça | O que é | Onde mora |
|---|---|---|
| **Rede** | Uma blockchain Ethereum local (Kurtosis + Docker) | `lab/chain-up.sh`, `lab/network.yaml` |
| **Contratos** | O que se ataca: vulneráveis (`src/vulnerable`) e corrigidos (`src/fixed`) | `src/`, `test/` |
| **Ferramentas** | Painel, bots, MEV (*Maximal Extractable Value*: lucro de quem insere ou reordena transações num bloco), campanha, loja didática | `lab/`, `dashboard/`, `bots/`, `shop/` |
| **Você** | Terminal e MetaMask (a sua wallet) | `wallet-lab/`, [docs/WALLET.md](docs/WALLET.md) |

### Trilha de aprendizado (siga na ordem)

| Passo | Objetivo | Comando / onde | Precisa de rede? |
|---|---|---|---|
| **0** | Ver um ataque funcionar e ser barrado | `forge test --match-contract UnprotectedTreasuryTest -vvvv` | não |
| **1** | Subir o ambiente todo | `./lab/manage.sh up` | cria a rede |
| **2** | Ver a rede viva | Painel `http://127.0.0.1:8787` · Dora `http://127.0.0.1:36000` | sim |
| **3** | Ligar a sua wallet e criar moedas | [docs/WALLET.md](docs/WALLET.md) · `./lab/wallet-lab.sh` | sim |
| **4** | Estudar os ataques, um por um | `./lab/menu.sh` · [guia didático](docs/COMO-OS-ATAQUES-FUNCIONAM.md) | alguns |
| **5** | Extras: sanduíche real, bots, campanha, caos | [docs/COMANDOS.md](docs/COMANDOS.md) | sim |

O **passo 0** não precisa de rede nem de Docker: é o melhor jeito de começar.

## Pré-requisitos

- [Foundry](https://getfoundry.sh/) (`forge`, `cast`).
- Docker e o [Kurtosis CLI](https://docs.kurtosis.com/install) no `PATH` (só para a rede).
- Node.js 20+ (painel, bots, loja e Wallet Lab).
- MetaMask (navegador ou celular) para a parte de wallet.
- Recursos: ~8 GB de RAM livres e ~5 GB de disco para as imagens da rede.
- Opcional: [Slither](https://github.com/crytic/slither) (análise estática) e um RPC de arquivo de mainnet (fork).

Dependências do Solidity (uma vez):

```bash
forge install foundry-rs/forge-std --no-git
forge install OpenZeppelin/openzeppelin-contracts --no-git
```

## Os comandos que você mais vai usar

| Comando | O que faz |
|---|---|
| `./lab/manage.sh up` | Sobe **tudo**: rede, deploy, painel, bots e loja corrigida |
| `./lab/manage.sh status` | Mostra o que está ligado (ON/off) |
| `./lab/manage.sh` | Menu para ligar/desligar cada peça |
| `./lab/manage.sh down` | Derruba tudo e **remove** a rede |
| `./lab/menu.sh` | Cenários de ataque: atacar, corrigir, retestar |
| `./lab/wallet-lab.sh` | Atacar com a **sua** wallet (`http://127.0.0.1:8788`) |
| `forge test --no-match-path "test/fork/*" -vvvv` | Todas as provas, sem rede |

Todos os scripts, com opções, variáveis e o que esperar: **[docs/COMANDOS.md](docs/COMANDOS.md)**.

## O que abrir no navegador

| O que | Endereço | Para quê |
|---|---|---|
| Painel do laboratório | `http://127.0.0.1:8787` | Blocos, transações decodificadas, alertas de ataque, mempool |
| Wallet Lab | `http://127.0.0.1:8788` | Atacar contratos com o MetaMask |
| **Dora** | `http://127.0.0.1:36000` | Explorador do **consenso** (slots, épocas, validadores) |
| Loja (seletor vulnerável / corrigida) | `:3001` | Aplicação web didática, paga em ETH na tesouraria |
| RPC da rede (MetaMask, `cast`) | `http://127.0.0.1:32003` | Chain id `3151908`, símbolo `ETH` |

O Dora **não** lista transações: para ver o que seu ataque fez, use o painel (`:8787`) ou
`cast receipt <hash> --rpc-url http://127.0.0.1:32003`. Entenda o porquê em [docs/KURTOSIS.md](docs/KURTOSIS.md).

## Documentação

| Documento | Leia quando |
|---|---|
| [docs/COMANDOS.md](docs/COMANDOS.md) | Quiser saber **o que cada script faz** e como rodar |
| [docs/KURTOSIS.md](docs/KURTOSIS.md) | Quiser entender a **rede** (o que é Kurtosis, o que sobe, o que é o Dora) |
| [docs/WALLET.md](docs/WALLET.md) | For ligar o **MetaMask**, dar saldo, criar moedas e atacar com a sua wallet |
| [docs/COMO-OS-ATAQUES-FUNCIONAM.md](docs/COMO-OS-ATAQUES-FUNCIONAM.md) | Quiser **entender cada ataque** (analogias, passo a passo, casos reais) |
| [docs/TESTES-E-PROTOCOLO.md](docs/TESTES-E-PROTOCOLO.md) | Quiser o **catálogo de contratos**, os testes e o mini-protocolo DeFi |
| [docs/CATALOGO-DE-ATAQUES.md](docs/CATALOGO-DE-ATAQUES.md) | Quiser a lista de ataques por camada (contratos, DeFi, blockchain) e as defesas |
| [docs/AUDITORIA-DE-BYTECODE.md](docs/AUDITORIA-DE-BYTECODE.md) | Quiser **auditar um contrato pelo bytecode**: seletores, opcodes e o que o auditor procura |
| [docs/SOLUCAO-DE-PROBLEMAS.md](docs/SOLUCAO-DE-PROBLEMAS.md) | Algo **deu errado** |
| [docs/REDE-REAL.md](docs/REDE-REAL.md) | Quiser a comparação com um dev node, o MEV e os testes de resiliência |
| [docs/KURTOSIS-APROFUNDADO.md](docs/KURTOSIS-APROFUNDADO.md) | Quiser o "por baixo do capô": cada contêiner, p2p, portas, recursos |
| [docs/PALESTRA-E-CI.md](docs/PALESTRA-E-CI.md) | For **apresentar** o laboratório ou mexer na CI |
| [docs/PLANO.md](docs/PLANO.md) | Quiser o roadmap e o status das fases |
| [shop/README.md](shop/README.md) | Quiser a loja didática e suas 4 falhas web |

## Como as peças se conectam

```
 Kurtosis (Docker): 3 nós Ethereum + 384 validadores        RPC :32003 · Beacon :33001 · Dora :36000
   │
   ├─ deploy (Deploy.s.sol, DeployProtocol.s.sol) ──▶ contratos vulneráveis + corrigidos + tokens WETH/XMR
   │                                                     (endereços em broadcast/)
   ├─ MetaMask / Wallet Lab :8788 ──────────────────▶ você ataca com a sua wallet
   ├─ painel :8787 · bots · mev · loja :3001 ──▶ observam e geram atividade na mesma rede
   └─ forge test ───────────────────────────────────▶ provas em memória (não usam a rede)
```

## Estrutura de pastas

| Pasta | Conteúdo |
|---|---|
| `src/` | Contratos: `vulnerable/`, `fixed/`, `exploits/`, `mocks/`, `protocol/` |
| `test/` | Provas dos ataques (`exploits/`, `protocol/`) e fork opcional (`fork/`) |
| `script/` | Deploy dos contratos e a campanha antes/depois |
| `lab/` | Scripts de operação (`manage.sh`, `chain-up.sh`, `menu.sh`…) e `scenarios/*.json` |
| `wallet-lab/` | Página para atacar com o MetaMask |
| `dashboard/` | Painel: monitor ao vivo + Swap/Pool (40 pools, até 200 bots) + ataques (carteira MetaMask ou gerada) |
| `bots/` | Bots de atividade e o searcher de MEV |
| `shop/` | Loja didática com falhas web e provas Playwright |
| `docs/` | Toda a documentação |
| `broadcast/`, `reports/`, `out/`, `cache/` | Gerados (endereços de deploy, relatórios, build) |

## Perguntas rápidas

- **Por onde começo?** Passo 0 da trilha acima.
- **Subi a rede, e agora?** `./lab/manage.sh status`; abra o painel e rode `./lab/menu.sh`.
- **Quero atacar com a minha wallet.** [docs/WALLET.md](docs/WALLET.md).
- **Reiniciei a rede e os contratos sumiram.** `./lab/manage.sh start deploy`.
- **Qualquer outro erro.** [docs/SOLUCAO-DE-PROBLEMAS.md](docs/SOLUCAO-DE-PROBLEMAS.md).
