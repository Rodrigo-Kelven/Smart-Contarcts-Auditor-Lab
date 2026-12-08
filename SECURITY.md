# Política de Segurança

Este repositório é um laboratório **educacional**. Os contratos em `src/vulnerable` são
vulneráveis de propósito — não faça deploy deles em redes reais.

## Escopo e uso permitido
- Os ataques, exploits e simulações deste repositório são para **estudo e auditoria de
  contratos próprios, em chain local** (Anvil). Nada aqui deve ser apontado para redes,
  contratos ou carteiras de terceiros.
- A camada de consenso/rede da blockchain está apenas descrita, de forma conceitual, em
  `docs/CATALOGO-DE-ATAQUES.md`.

## Reportar vulnerabilidade
Abra um *Security Advisory* privado no GitHub (aba Security → Report a vulnerability).
Não abra issues públicas para falhas reais (ex.: em `src/fixed`).

## Regras do repositório
- Nunca commitar chaves privadas reais, mnemônicos, `.env` ou RPC URLs com token.
- As únicas chaves permitidas são as contas padrão públicas do Anvil (chain id 31337).
- Secret scanning (gitleaks) roda em todo push/PR (`.github/workflows/security.yml`).
- Recomenda-se habilitar no GitHub: branch protection em `main`, Dependabot, secret scanning
  + push protection e 2FA obrigatório na organização.
