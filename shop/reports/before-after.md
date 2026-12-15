# Loja didatica: antes e depois

Gerado em 2026-12-15T16:07:57.696Z (loja ficticia em 127.0.0.1).

| Falha | OWASP | Antes (vulnerable, prova) | Depois (fixed, prova) |
|---|---|---|---|
| Preco/total vindo do cliente | A04 Insecure Design | EXPLORADA | BLOQUEADA |
| IDOR em GET /orders/:id | A01 Broken Access Control | EXPLORADA | BLOQUEADA |
| Pagamento on-chain nao conferido | A04/A08 Integridade | EXPLORADA | BLOQUEADA |
| XSS refletido na busca | A03 Injection | EXPLORADA | BLOQUEADA |
| Overflow em unchecked (token) | SWC-101 Integer Overflow | EXPLORADA | BLOQUEADA |
| Reentrancia somente-leitura (view) | A04 Insecure Design | EXPLORADA | BLOQUEADA |
| Governanca por flash loan (voto sem snapshot) | A04 Insecure Design | EXPLORADA | BLOQUEADA |
| Liquidacao abusiva (preco spot) | A04 Insecure Design | EXPLORADA | BLOQUEADA |
| Oraculo spot + flash loan | A04 Insecure Design | EXPLORADA | BLOQUEADA |
| Sanduiche / slippage ignorado (MEV) | A04 Insecure Design | EXPLORADA | BLOQUEADA |
| Inflacao do 1o depositor (vault ERC-4626) | A04 Insecure Design | EXPLORADA | BLOQUEADA |
| Replay de assinatura | SWC-121 Signature Replay | EXPLORADA | BLOQUEADA |
| Proxy nao inicializado | A01 Broken Access Control | EXPLORADA | BLOQUEADA |

Compra normal: vulnerable PASS, fixed PASS (na fase fixed: PASS).

Notas: "EXPLORADA" = a prova funcionou contra a vulneravel; "BLOQUEADA" = a mesma prova foi barrada na corrigida.
Com SHOP_PAYMENT=mock a prova de pagamento cobre so o replay de txHash (valor e destinatario exigem a chain real).
