#!/usr/bin/env bash
# Bots autonomos do laboratorio: wallets que geram atividade aleatoria (ETH,
# tokens, swaps, liquidez, emprestimos, vaults) para a chain parecer viva.
# Rode em OUTRO terminal, com a rede no ar (./lab/chain-up.sh) e o deploy feito (./lab/lab.sh).
#
# Uso: ./lab/bots.sh
# Variaveis: BOTS (10), INTERVAL_MS (2000), SEED (para reproduzir), QUIET=1,
# PROFILE=transfers (so ETH/token entre wallets; padrao: tudo), ETH_MIN/ETH_MAX, TOKEN_MIN/TOKEN_MAX.
# Ex.: PROFILE=transfers ETH_MAX=0.5 INTERVAL_MS=500 ./lab/bots.sh
# Os bots usam as contas a partir da #10; a rede tem 20 contas financiadas (BOTS ate 10).
set -euo pipefail

source "$(dirname "$0")/chain-lib.sh"  # RPC_URL, CHAIN_ID da rede multi-node
cd "$(dirname "$0")/../bots"
command -v node >/dev/null || { echo "[erro] node nao encontrado (precisa do Node.js 20+)."; exit 1; }
[ -d node_modules ] || { echo "==> Instalando dependencias dos bots (npm ci)..."; npm ci --silent; }

exec node index.js
