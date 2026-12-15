# Loja didática (delivery fictício)

App **fictício e 100% didático** para ensinar auditoria de aplicação web. Escuta só em `127.0.0.1`, usa dados falsos e a chain local do laboratório (chaves públicas da mnemônica do Foundry; a loja recebe na conta #9). Nenhum código daqui aceita URL fora de `127.0.0.1`/`localhost` (recusa e sai). Não há scanner genérico: cada prova conhece a falha plantada nesta loja.

Dependências: `viem`, `ethers` (só o bundle UMD do navegador, para a carteira gerada) e `@playwright/test` (servidor em `node:http`).

## Estrutura

- `server.js`: entrada. **Uma só loja** na porta 3001 (`SHOP_PORT` muda). O seletor "Contratos: vulneráveis / corrigidos" do topo escolhe o modo da sessão; `SHOP_MODE=vulnerable|fixed` só define o modo inicial.
- `app/shop.js`: catálogo, carrinho (por sessão/cookie), pedidos, checkout, pagamento. Mesmo código nas duas variantes; as falhas ficam atrás de `if (MODE === 'vulnerable')`, comentadas. Também expõe `/api/config`, `/api/mode`, `/api/treasury`, `/api/faucet` (conta #0, só local), `/api/rpc` (proxy JSON-RPC com lista fechada de métodos) e `/api/phishing/*` (painel de phishing via `tx.origin`, abaixo).
- `app/market.js` e `app/bots.js`: mercado AMM da aba Swap/Pool e bots configuráveis (seção abaixo). `public/swap.js` é o front dessa aba.
- `app/chain.js`: endereços de `UnprotectedTreasury` e `UnprotectedTreasuryFixed` (vêm do `broadcast/`) e cliente do RPC. O pedido é pago em **ETH** (1 unidade do catálogo = 0,01 ETH) com `deposit()` na tesouraria do modo.
- `e2e/`: `purchase.spec.js` (compra normal), `market.spec.js` (mercado e bots) e `proofs.spec.js` (as provas).

## Falhas plantadas (OWASP)

| # | Falha | Vulnerable | Fixed |
|---|---|---|---|
| 1 | Preço/total vindo do cliente (A04) | usa `total` do corpo do checkout | recalcula no servidor |
| 2 | IDOR em `GET /orders/:id` (A01) | não confere o dono | confere a sessão (cookie), 404 se alheio |
| 3 | Pagamento on-chain não conferido (A04/A08) | aceita qualquer `txHash` | exige `deposit()` na tesouraria do modo, valor >= total, evento `Deposited` do pagador e `txHash` único |
| 4 | XSS refletido na busca (A03) | termo cru no HTML | escapa + CSP |

Pagamento: o cliente assina um `deposit()` com ETH na tesouraria (MetaMask ou carteira gerada no navegador) e envia o `txHash` em `POST /api/orders/:id/pay`. Na variante fixed o checkout recebe `payer` (endereço do pagador, obrigatório on-chain) e o pagamento só vale se o `Deposited` vier desse endereço. Limite residual: `payer` é só declarado, sem assinatura; quem conhecer o `txHash` de um pagamento ainda não reivindicado e declarar o mesmo `payer` num pedido seu consegue reivindicá-lo (provar posse exigiria assinar uma mensagem com a chave do pagador). A variante vulnerable ignora o `payer`.

## Rodar

```bash
cd shop && npm ci && npx playwright install chromium   # uma vez
```

| Fase | Comando | Esperado |
|---|---|---|
| 1 | `npm run e2e` | compra normal passa nas duas variantes |
| 2 | `npm run e2e:attack` | as 4 provas **exploram** a vulnerable (PASS = falha explorada) |
| 3 | `npm run e2e:fixed` | as mesmas provas são **bloqueadas** na fixed e a compra normal continua passando |
| - | `npm run e2e:all` | as três fases + `reports/before-after.md` |

Os scripts sobem e derrubam o servidor sozinhos. Uma prova só: `npm run e2e:attack -- --grep preco` (`preco`, `idor`, `pagamento`, `xss`).

- **Offline (sem chain):** `SHOP_PAYMENT=mock npm run e2e:all`. XSS, IDOR e preço rodam completos; a prova de pagamento cobre só o replay de `txHash` (valor e destinatário exigem a chain).
- **Pagamento real:** com a rede no ar, `source ../lab/chain-lib.sh && npm run e2e:all` (exige `RPC_URL`/`CHAIN_ID`, sem defaults; testes usam as contas #7 e #8 e o faucet livre do WETH).

## Integração

- **Menu:** `./lab/menu.sh` lista o segmento `shop` (`loja_preco_cliente`, `loja_idor`, `loja_pagamento` [rede], `loja_xss`); `./lab/menu.sh --run loja_xss full`.
- **Bots:** `SHOP_URL=http://127.0.0.1:3001 SHOP_PAYMENT=chain ./lab/bots.sh` (loja iniciada com `npm start`) adiciona a ação `shop` (peso `SHOP_WEIGHT`, padrão 10; 0 sem `SHOP_URL`): o bot monta um pedido, paga em ETH (`deposit()`) e informa o `txHash`.
- **Painel:** `DASHBOARD_URL=http://127.0.0.1:<porta> SHOP_MODE=fixed npm start` envia eventos (pedido criado/pago, acesso negado, `txHash` reutilizado, pagamento recusado) ao `POST /event` do painel.

## Exploração da tesouraria (a parte nova)

Depois de pagar, o ETH dos pedidos fica na tesouraria. O painel "🏦 Tesouraria da loja" mostra dono e saldo e tem o botão **Atacar `withdrawAll()`** com a carteira conectada (por exemplo a sua `0x053E…`): no modo **vulnerável** a chamada passa e drena o dinheiro dos clientes; no **corrigido** reverte com `OwnableUnauthorizedAccount`. Os mesmos contratos são atacados no Wallet Lab (`docs/WALLET.md`).

## Phishing via `tx.origin` ("produtos grátis")

O painel "🎁 Produtos grátis" simula o golpe clássico de airdrop/mint falso: ao clicar em **Ativar simulação**, a sua própria carteira conectada (MetaMask ou gerada) implanta uma `TxOriginWallet`/`TxOriginWalletFixed` com 1 ETH e vira a dona dela de verdade (quem faz o deploy é o `owner`). O servidor então implanta a isca (`PhishingAttacker`) apontando para essa carteira. Clicar em **Resgatar grátis** chama `claimReward()` na isca: no modo **vulnerável**, a checagem `tx.origin == owner` passa (quem assinou foi você) e a sua carteira-vítima é drenada para o endereço "atacante"; no **corrigido**, a carteira usa `msg.sender` e a chamada reverte com `"nao autorizado"`. Explicação completa em `docs/COMO-OS-ATAQUES-FUNCIONAM.md`.

## Abas

A página tem três abas (hash na URL: `#delivery`, `#swap`, `#ataques`); carteira e seletor de contratos ficam no topo e valem para todas.

- **🛵 Delivery:** cardápio, carrinho, pagamento e o card "Produtos grátis" (phishing via `tx.origin`).
- **🔄 Swap/Pool:** mercado AMM estilo Uniswap (abaixo).
- **⚔️ Ataques:** tesouraria, reentrância e os ataques 4 a 12, com filtro por família (acesso/assinatura, aritmética/proxy, reentrância, AMM/MEV, oráculo/empréstimo/governança).

## Swap/Pool e bots

Na primeira chamada a `/api/market/*` a conta #0 implanta uma `MiniSwapFactory`, o `MiniSwapRouter` corrigido e 4 `MockERC20` com nomes aleatórios, e cria 5 pools com liquidez de ~US$ 20 mil a 100 mil por lado (preço de referência em US$ só para dimensionar TVL/volume). O estado fica em memória: reiniciar a loja recria o mercado.

- **Explorar:** preço, TVL, volume, nº de swaps e gráfico por pool (lidos dos eventos `Swap`/`Mint`/`Burn` do par) e atividade recente.
- **Swap / Liquidez:** cotação (`router.quote`), slippage configurável, `approve` + swap, adicionar e remover liquidez, tudo assinado pela carteira conectada. **Faucet** dá 1.000 de cada token; **Criar token / Criar pool** criam novos pelo servidor.
- **Bots:** campo "quantidade de bots" (1 a `BOTS_MAX`, padrão 100) e intervalo; Iniciar/Parar. Usam as contas da mnemônica pública a partir do índice 100 (os `bots/index.js` usam #10+, sem colisão), recebem 1 ETH de gas da conta #0 e fazem swaps (75%), adicionam (15%) e removem liquidez (10%) em pools aleatórias, sem esperar o bloco. Os bots aceitam qualquer preço (`amountOutMin = 0`): são vítimas naturais de sanduíche. Ex.: 30 bots a cada 2 s geraram ~1.280 tx/min sem falhas.
- Rotas: `GET /api/market/state`, `POST /api/market/{token/new,pool/new,faucet}`, `GET|POST /api/market/bots`.
- Sem chain (`SHOP_PAYMENT=mock`) a aba mostra um aviso.
