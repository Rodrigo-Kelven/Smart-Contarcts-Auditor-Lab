#!/usr/bin/env bash
# Wallet Lab: pagina para atacar os contratos com a SUA wallet (MetaMask). Abra http://127.0.0.1:8788
# Requer a rede no ar e o deploy feito (./lab/manage.sh). Variavel: WALLET_PORT (8788).
set -euo pipefail
source "$(dirname "$0")/chain-lib.sh"  # RPC_URL, CHAIN_ID
cd "$(dirname "$0")/../wallet-lab"
exec node server.js
