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

## Estado atual

- 4 pares vulnerável/corrigido com teste de exploit (`test/exploits/`).
- `lab/lab.sh` (Anvil, túnel, deploy, menu) e `lab/demo.sh` (preparar vítima,
  atacar, corrigir, escolhendo a wallet).
- CI: forge (fmt/build/test), shellcheck, Slither, gitleaks.

## Fases

- [x] **Fase 1: documentação.** README reestruturado, guia didático,
      catálogo por segmento e este plano.
- [x] **Fase 2: carteiras da Anvil no MetaMask.** Mnemônica pública, N contas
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

## Como medir o estrago (Fase 5)

- **Perda** = valor que sai do protocolo/vítima e vai ao atacante, menos o que
  o atacante precisou gastar.
- **Escala**: parâmetro `SCALE` multiplica a liquidez; mostra como o mesmo bug
  rende mais com mais TVL.
- **USD nocional**: preços configuráveis e **ilustrativos** (ex.: `ETH_USD=3000`).
  O relatório sempre avisa que não são cotações reais.
- **Protegido**: perda esperada ≈ 0; qualquer valor > 0 é um achado.

## Backlog (depois das fases)

- Exemplos extras do guia: overflow, proxy não inicializado, replay de
  assinatura, governança por flash loan.
- Slither no CI também para `src/protocol` (a versão corrigida).
- Fuzzing mais longo e invariantes em CI noturno.
- Relatório de auditoria em Markdown gerado a partir dos testes.

## Princípios

- Tudo local e reproduzível; nada aponta para redes reais.
- Todo achado tem **prova (teste)** e **correção verificada**.
- Chaves usadas são só as públicas da Anvil; nada de segredo no repositório.
