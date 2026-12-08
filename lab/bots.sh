#!/usr/bin/env bash
# Bots autonomos do laboratorio: wallets que geram atividade aleatoria (ETH,
# tokens, swaps, liquidez, emprestimos, vaults) para a chain parecer viva.
# Rode em OUTRO terminal, com ./lab/lab.sh ja no ar.
#
# Uso: ./lab/bots.sh
# Variaveis: BOTS (10), INTERVAL_MS (2000), SEED (para reproduzir), QUIET=1,
# PORT (8545), CHAIN_ID (31337). Para ter mais de 10 bots, suba o lab com
# ANVIL_ACCOUNTS maior (os bots usam as contas a partir da #10).
set -euo pipefail

cd "$(dirname "$0")/../bots"
command -v node >/dev/null || { echo "[erro] node nao encontrado (precisa do Node.js 20+)."; exit 1; }
[ -d node_modules ] || { echo "==> Instalando dependencias dos bots (npm ci)..."; npm ci --silent; }

export RPC_URL="${RPC_URL:-http://127.0.0.1:${PORT:-8545}}"
exec node index.js
