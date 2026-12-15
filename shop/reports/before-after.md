# Loja didatica: antes e depois

Gerado em 2026-12-15T19:46:49.532Z (loja ficticia em 127.0.0.1).

| Falha | OWASP | Antes (vulnerable, prova) | Depois (fixed, prova) |
|---|---|---|---|
| Preco/total vindo do cliente | A04 Insecure Design | EXPLORADA | BLOQUEADA |
| IDOR em GET /orders/:id | A01 Broken Access Control | EXPLORADA | BLOQUEADA |
| Pagamento on-chain nao conferido | A04/A08 Integridade | EXPLORADA | BLOQUEADA |
| XSS refletido na busca | A03 Injection | EXPLORADA | BLOQUEADA |
| Overflow em unchecked (token) | SWC-101 Integer Overflow | nao executado | nao executado |
| Reentrancia somente-leitura (view) | A04 Insecure Design | nao executado | nao executado |
| Governanca por flash loan (voto sem snapshot) | A04 Insecure Design | nao executado | nao executado |
| Liquidacao abusiva (preco spot) | A04 Insecure Design | nao executado | nao executado |
| Oraculo spot + flash loan | A04 Insecure Design | nao executado | nao executado |
| Sanduiche / slippage ignorado (MEV) | A04 Insecure Design | nao executado | nao executado |
| Inflacao do 1o depositor (vault ERC-4626) | A04 Insecure Design | nao executado | nao executado |
| Replay de assinatura | SWC-121 Signature Replay | nao executado | nao executado |
| Proxy nao inicializado | A01 Broken Access Control | nao executado | nao executado |

Compra normal: vulnerable PASS, fixed PASS (na fase fixed: PASS).

Notas: "EXPLORADA" = a prova funcionou contra a vulneravel; "BLOQUEADA" = a mesma prova foi barrada na corrigida.
Com SHOP_PAYMENT=mock a prova de pagamento cobre so o replay de txHash (valor e destinatario exigem a chain real).
