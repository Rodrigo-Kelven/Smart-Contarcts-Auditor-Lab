# Roteiro da palestra e CI

## Roteiro sugerido da palestra

Para público misto (segurança + devs), de 45 a 60 minutos. Os comandos estão em [COMANDOS.md](COMANDOS.md).

1. **Fundamentos (8-10 min):** modelo de execução da EVM, determinismo, gás, por que "code is law" é
   perigoso, superfície de ataque de um contrato imutável.
2. **Princípios de segurança em blockchain (5-7 min):** gestão de chaves, modelo de ameaças de
   consenso (51 %, MEV (*Maximal Extractable Value*: lucro de quem insere ou reordena transações num bloco)), por que "não dá para dar patch" como em software tradicional.
3. **Demo ao vivo 1 — Reentrância (10 min):** o cofre, a wallet interagindo, o exploit com `-vvvv`
   (ou o ataque 1 do `./lab/demo.sh`), corrigir, rodar de novo e mostrar o revert.
4. **Demo ao vivo 2 — `tx.origin` / phishing (5 min):** o vetor de engenharia social por trás do bug técnico.
5. **Segurança específica de DeFi (10 min):** oráculos, flash loans, composability risk,
   governança/timelocks, rug pulls. Feche com a **demo 3: flash loan + manipulação de oráculo**
   (`FlashLoanOracleManipulationTest`).
6. **Metodologia de auditoria (5-7 min):** análise estática (Slither) → fuzzing/invariantes
   (Foundry) → revisão manual → bug bounty.
7. **Fechamento (5-10 min, opcional):** fork de mainnet reproduzindo um hack histórico, ou o
   painel ao vivo com bots e o sanduíche (`./lab/mev.sh`).

Preparação sugerida na véspera: `./lab/manage.sh up`, conferir `./lab/manage.sh status` e abrir o
painel (`:8787`) e o Wallet Lab (`:8788`).

## Qualidade e segurança (CI)

Dois workflows em `.github/workflows/` rodam a cada push na `main` e em todo pull request.

**`ci.yml`**
- `foundry`: `forge fmt --check`, `forge build` e `forge test` (o teste de fork é ignorado sem `MAINNET_RPC_URL`);
- `shellcheck`: valida os scripts de `lab/`;
- `slither`: análise estática de `src/fixed` e `src/mocks` (vulneráveis e exploits ficam de fora de
  propósito). O relatório vira artefato e **não bloqueia** o merge, pois ainda há achados a tratar,
  como `transfer` sem checar o retorno;
- `lab-menu-shop`: `./lab/menu.sh --list` e a suíte offline da loja (`SHOP_PAYMENT=mock npm run e2e:all`,
  sem chain; o pagamento on-chain não entra na CI).

**`security.yml`**: `gitleaks` procura segredos no histórico.

Para rodar localmente o mesmo que a CI:

```bash
forge fmt --check && forge build && forge test
```

Regras do repositório (chaves, escopo, reportar falhas): [SECURITY.md](../SECURITY.md).
