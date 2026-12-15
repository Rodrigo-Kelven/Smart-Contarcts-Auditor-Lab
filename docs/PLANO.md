# Plano de estruturação e melhorias

Objetivo: transformar o laboratório num ambiente de **estudo de auditoria** de
protocolos DeFi: um protocolo de swap/empréstimo próprio (tipo Uniswap) como
alvo, atividade realista gerada por bots, e uma campanha que mede o estrago
dos ataques **antes e depois** das proteções.

Tudo roda **só em chain local, contra contratos deste repositório**. A camada
de consenso/rede fica no [catálogo](CATALOGO-DE-ATAQUES.md), de forma
conceitual.

Branch de trabalho: `feature/defi-audit-lab`. Uma fase por commit, cada uma
testada antes da seguinte.

## Estado atual (até a fase 8; fases 9 a 12 abaixo)

- 4 pares vulnerável/corrigido com teste de exploit (`test/exploits/`).
- `lab/lab.sh` (rede multi-node, túnel, deploy, menu) e `lab/demo.sh` (preparar vítima,
  atacar, corrigir, escolhendo a wallet).
- CI: forge (fmt/build/test), shellcheck, Slither, gitleaks.

## Fases

- [x] **Fase 1: documentação.** README reestruturado, guia didático,
      catálogo por segmento e este plano.
- [x] **Fase 2: carteiras públicas no MetaMask.** Mnemônica pública, N contas
      (`ANVIL_ACCOUNTS`), opção de menu que mostra chaves/mnemônica derivadas
      em tempo de execução, com aviso.
- [x] **Fase 3: protocolo MiniSwap + MiniLend** (`src/protocol/`, concluída):
  - Swap: fábrica, pares de produto constante com taxa 0,3 % e token LP,
    preço acumulado (TWAP), roteador com `amountOutMin` e `deadline`.
  - Empréstimo: juros por bloco, fator de saúde, liquidação com bônus.
  - Vault tipo ERC-4626.
  - Cada peça com variante **vulnerável** e **corrigida**, e testes
    (exploit no vulnerável, falha no corrigido) mais fuzz/invariantes na
    versão corrigida (k não diminui, solvência, contabilidade de cotas).
- [x] **Fase 4: bots autônomos** (`bots/`, Node + viem, concluída): wallets que trocam,
      transferem, fornecem liquidez e emprestam de forma aleatória
      (`SEED` reproduzível), para a chain parecer viva e o TVL ser realista.
- [x] **Fase 5: campanha antes/depois** (`lab/campaign.sh` +
      `script/Campaign.s.sol`, concluída): executa os 8 ataques contra o
      vulnerável e depois contra o protegido, em **simulação em memória** (sem
      alterar nenhuma chain), com `SCALES`, e emite relatório (tabela, `.md` e
      `.json`) com perdas em tokens e em USD nocional, total, % de redução e
      comparação com casos históricos (valores aproximados).

- [x] **Extra: painel ao vivo** (`dashboard/`, `lab/dashboard.sh`): blocos,
      transações, alertas de ataque por heurística, estado do protocolo e
      validadores simulados (rotulados como simulação).

- [x] **Fase 6: rede multi-node real** (`lab/chain-up.sh`, `lab/network.yaml`,
      `lab/chain-lib.sh`, concluída): Kurtosis + ethereum-package (3 nós
      geth/reth + lighthouse, 384 validadores, PoS). Passou a ser a **única** rede do
      laboratório (a Anvil foi removida): `lab.sh`, `demo.sh`, `bots.sh` e
      `dashboard.sh` assinam por chave (sem impersonation) e "restaurar" reimplanta os
      contratos. Portas fixas. Guia em [REDE-REAL.md](REDE-REAL.md).
- [x] **Fase 7: painel com consenso real** (concluída): Beacon API no painel
      (slot, época, proponente, atestações, validadores ativos, finalização).
- [x] **Fase 8: MEV real** (*Maximal Extractable Value*: lucro de quem insere ou reordena transações num bloco) (`bots/mev.js`, `lab/mev.sh`, concluída): searcher que
      observa o mempool e monta front-run/back-run por gorjeta; compara o roteador
      vulnerável (vítima perde ~30 %) com o corrigido (troca reverte).

- [x] **Fase 9: fundação e menu unificado** (concluída; plano
      [roadmap das 5 features](superpowers/plans/2026-12-11-roadmap-5-features.md), T0 e T5):
      registro de 19 cenários em `lab/scenarios/*.json` (`lab/scenario-lib.sh`) e
      `lab/menu.sh` (listar, atacar, corrigir, retestar, ciclo completo com PASS/FAIL,
      execução ao vivo). Resquícios da Anvil removidos do painel e do MEV.
- [x] **Fase 10: painel de mempool e bots de transferência** (concluída; plano T1 e T2):
      aba Mempool (`txpool_content`, com fallback para o bloco `pending`), evento SSE
      `mempool`, alerta de front/back-run pendente; `PROFILE=transfers` nos bots, matriz
      de fluxo entre wallets e "quem propôs cada bloco" no painel.
- [x] **Fase 11: cenários DeFi e resiliência de rede** (concluída; plano T3 e T4):
  - Cinco pares vulnerável/corrigido com teste de exploit em
    `test/exploits/NewScenarios.t.sol`: overflow (`unchecked`), proxy não
    inicializado, replay de assinatura, governança por flash loan e reentrância
    somente-leitura.
  - `lab/chaos.sh` (parar/religar nó na enclave, spam de mempool, `status`), recusa
    qualquer alvo que não seja a enclave `lab-chain` e o chain id do laboratório.
- [x] **Fase 12: loja didática com E2E** (concluída; plano T6): `shop/` com quatro
      falhas OWASP (preço vindo do cliente, IDOR, pagamento não conferido, XSS refletido)
      em variantes `vulnerable`/`fixed`; provas Playwright em três fases
      (`npm run e2e:all`); cenários `loja_*` no menu; bots com ação `shop` (`SHOP_URL`,
      só local) e eventos da loja no painel.

### Validação honesta das fases 9 a 12

Validado localmente:
- `./lab/menu.sh --list` lista os 19 cenários nos quatro segmentos.
- `forge test --match-path test/exploits/NewScenarios.t.sol`: 10 testes passam.
- Suíte offline da loja (`SHOP_PAYMENT=mock npm run e2e:all`): 4 provas explorando a
  vulnerável e 5 testes na corrigida (provas bloqueadas + compra normal).

**Não validado contra a rede real** (ficou pendente):
- `lab/chaos.sh` (`stop-node`, `start-node`, `mempool-spam`): não foi executado contra a
  enclave Kurtosis; só a sintaxe e as guardas foram revisadas.
- Pagamento on-chain da loja (`SHOP_PAYMENT=chain`): não foi exercitado com a chain no ar;
  os valores de WETH e destinatário só foram cobertos pelo modo `mock`, que não os confere.
- Ação `shop` dos bots (`SHOP_URL`): não foi executada contra a loja com a rede de pé.
- Aba Mempool no navegador: não foi verificada visualmente; só o código e o SSE.
- Fallback para o bloco `pending` (quando o nó não expõe `txpool_content`): não testado.

## Como medir o estrago (Fase 5)

- **Perda** = valor que sai do protocolo/vítima e vai ao atacante, menos o que
  o atacante precisou gastar.
- **Escala**: parâmetro `SCALE` multiplica a liquidez; mostra como o mesmo bug
  rende mais com mais TVL.
- **USD nocional**: preços configuráveis e **ilustrativos** (ex.: `ETH_USD=3000`).
  O relatório sempre avisa que não são cotações reais.
- **Protegido**: perda esperada ≈ 0; qualquer valor > 0 é um achado.

## Backlog (depois das fases)

- Guia didático (`COMO-OS-ATAQUES-FUNCIONAM.md`) ainda sem as cinco novas
  explicações da Fase 11 (overflow, proxy, replay, governança, read-only).
- Slither no CI também para `src/protocol` (a versão corrigida).
- Fuzzing mais longo e invariantes em CI noturno.
- Rede real: Blockscout (exige config do verificador), mev-boost/builder, painel
  consultando os 3 nós, Besu QBFT como alternativa leve, derrubar um nó no painel.
- Relatório de auditoria em Markdown gerado a partir dos testes.

## Princípios

- Tudo local e reproduzível; nada aponta para redes reais.
- Todo achado tem **prova (teste)** e **correção verificada**.
- Chaves usadas são só as públicas da mnemônica padrão do Foundry; nada de segredo no repositório.
