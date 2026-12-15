# Roadmap das 5 features do laboratório

> Para agentes: use superpowers:subagent-driven-development. Uma tarefa por agente, commit por tarefa.

**Objetivo:** estender o laboratório (Kurtosis PoS + contratos MiniSwap/MiniLend + bots + painel) com loja simulada, bots de transferência, painel de mempool, menu de cenários e novos cenários DeFi/rede.

**Escopo (restrição global):** tudo roda só na rede privada local do laboratório, contra contratos e uma loja fictícia deste repositório, com as chaves públicas da mnemônica do Foundry. Nada aponta para redes ou sites reais. Ameaças de consenso/rede que não podem ser reproduzidas com segurança (51 %, eclipse, BGP) continuam **conceituais** no catálogo; no lab entram só testes de resiliência na própria enclave (parar um nó, spam de mempool, atraso).

**Stack:** Foundry/Solidity, Node + viem, Bash, Kurtosis, painel SSE existente, Playwright (E2E da loja).

## Análise do estado atual (resumo)

| Feature | Já existe | Lacuna |
|---|---|---|
| F1 Loja tipo iFood + E2E | nada | app inteiro: catálogo, carrinho, checkout (pagamento em WETH on-chain), versão vulnerável e corrigida, suíte E2E em 3 fases |
| F2 Bots (mineração + transferências) | `bots/index.js` já faz ETH/token/swap/LP/lending/vault | PoS não tem mineração: o equivalente é visualizar deveres de validador/proponente; falta perfil "só transferências" e relatório de fluxo entre wallets |
| F3 Painel mempool | `pending` (contagem) em `snapshot()`; `bots/mev.js` observa o mempool | aba com txs pendentes (de, para, tipo, gas, gorjeta), idade, ligação com alertas de MEV |
| F4 Menu de testes/ataques | `lab.sh` (menu de wallets), `demo.sh`, `campaign.sh`, `mev.sh` dispersos | menu único dirigido por um registro de cenários (atacar, corrigir, retestar, relatório) |
| F5 DeFi + rede | 8 ataques DeFi/contratos, MEV real | planejados no PLANO: overflow, proxy não inicializado, replay de assinatura, governança por flash loan, read-only reentrancy; resiliência de rede na enclave |

## Ordem e dependências

```
T0 Fundação (registro de cenários + limpeza Anvil)
 ├─> T1 Painel mempool (F3)  ───────────────┐
 ├─> T2 Bots de transferência (F2) ─────────┤
 ├─> T3 Novos cenários DeFi (F5a) ──────────┼─> T5 Menu unificado (F4) ─> T6 Loja + E2E (F1) ─> T7 Integração/docs
 └─> T4 Resiliência de rede na enclave (F5b)┘
```

- T0 primeiro: define `lab/scenarios/*.json` (id, título, segmento, comando de ataque, de correção e de verificação) que T3, T4, T5 e T6 usam.
- T1, T2, T3, T4 são independentes (arquivos distintos) e rodam em paralelo.
- T5 depende do registro (T0) e consome cenários de T3/T4 e o painel de T1.
- T6 é o maior e vem por último: usa bots (clientes em segundo plano), painel (alertas) e menu (executar fases).
- T7 fecha: README, PLANO, catálogo, CI.

## Tarefas

### T0 Fundação
- Criar `lab/scenarios/` com um JSON por cenário existente (8 ataques) e `lab/scenario-lib.sh` (`list_scenarios`, `run_scenario <id> <attack|fix|verify>`).
- Limpar resquícios de Anvil (defaults 8545/31337 em `dashboard/server.js` e `bots/mev.js`, comentários `evm_revert`, `.env.example`).
- Verificação: listar 8 cenários; `forge test` verde.

### T1 Painel mempool (F3)
- `dashboard/server.js`: polling de `txpool_content` (geth) com fallback para bloco `pending`; evento SSE `mempool` com hash, from, to, tipo decodificado, gas price/priority fee, idade.
- `dashboard/index.html`: aba "Mempool" ordenada por gorjeta, destaque de swaps com slippage baixo, contador.
- Detecção: marcar pares front/back-run observados no pendente (reaproveitar a heurística de sanduíche).
- Verificação: com `./lab/bots.sh` ligado, a aba mostra txs entrando e saindo.

### T2 Bots de transferência e deveres de validador (F2)
- `bots/index.js`: perfil `PROFILE=transfers` (só ETH/token entre wallets, valores e intervalos configuráveis) e matriz de fluxo origem→destino no resumo.
- Mineração: documentar que PoS não minera; mostrar no painel "quem propôs cada bloco" (o campo `proposer` já existe).
- Verificação: `PROFILE=transfers ./lab/bots.sh` gera só transferências.

### T3 Novos cenários DeFi (F5a), contra contratos próprios
- Pares vulnerável/corrigido + teste de exploit + cenário JSON para: overflow (`unchecked`), proxy não inicializado, replay de assinatura, governança por flash loan, reentrância somente-leitura.
- Arquivos: `src/vulnerable|fixed|exploits/*`, `test/exploits/*.t.sol`, entradas em `lab/scenarios/`.
- Verificação: cada teste prova o exploit no vulnerável e a falha no corrigido.

### T4 Resiliência de rede na enclave (F5b)
- `lab/chaos.sh`: parar/religar um nó (via Kurtosis) e spam de mempool com contas do lab, observando finalização no painel/Beacon.
- Só atua na enclave do lab; recusa executar se `CHAIN_ID` não for o do lab.
- Verificação: derrubar 1 de 3 nós mantém a finalização; o painel registra o evento.

### T5 Menu unificado (F4)
- `lab/menu.sh`: cenários do registro agrupados por segmento (contratos, DeFi, rede, loja); para cada um: preparar, atacar, corrigir, retestar, relatório; integra `demo.sh`, `campaign.sh`, `mev.sh`, `chaos.sh`.
- Verificação: um cenário completo (atacar → corrigir → retestar) só pelo menu.

### T6 Loja simulada + E2E (F1)
- `shop/`: backend Node (catálogo, carrinho, pedidos, checkout com pagamento em WETH na chain local) e front simples; variantes `shop/vulnerable` e `shop/fixed` com falhas didáticas de aplicação web (preço vindo do cliente, IDOR em pedidos, pagamento on-chain não conferido, XSS refletido na busca).
- Playwright em 3 fases: (1) compra normal; (2) suíte de ataques contra a vulnerável (provas automatizadas, só em `127.0.0.1`); (3) mesma suíte contra a corrigida deve falhar e a compra normal continua passando.
- Bots passam a gerar pedidos como clientes; painel mostra pedidos e alertas da loja.
- Verificação: `npm run e2e` gera relatório antes/depois.

### T7 Integração e documentação
- README, `docs/PLANO.md` (linkar este plano), catálogo (novos status "existe"), CI, PR.

## Orquestração

Ondas: **[T0]** → **[T1, T2, T3, T4 em paralelo]** → **[T5]** → **[T6]** → **[T7]**. Cada agente edita arquivos próprios, faz commit por tarefa, e `ecc:code-reviewer` valida ao fim de cada onda.
