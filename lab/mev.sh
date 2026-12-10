#!/usr/bin/env bash
# Sanduiche (MEV) de verdade: um "searcher" observa o mempool publico e faz front-run
# + back-run numa troca da vitima. Compare o roteador vulneravel com o corrigido.
# Precisa de uma chain com mempool publico: a rede multi-node (./lab/chain-up.sh).
#
# Uso:  ./lab/mev.sh              (vitima no roteador VULNERAVEL)
#       ROUTER=fixed ./lab/mev.sh (vitima no roteador CORRIGIDO)
# Rode depois de ./lab/chain-up.sh e do deploy (./lab/lab.sh, pode sair em seguida).
# Variaveis: VICTIM_AMOUNT (10000), EVE_MULT (4). Veja o resultado ao vivo em ./lab/dashboard.sh.
set -euo pipefail
export PATH="$PATH:$HOME/.foundry/bin"
source "$(dirname "$0")/chain-lib.sh"
cd "$(dirname "$0")/../bots"
command -v node >/dev/null || { echo "[erro] node nao encontrado (precisa do Node.js 20+)."; exit 1; }
[ -d node_modules ] || { echo "==> Instalando dependencias dos bots (npm ci)..."; npm ci --silent; }
exec node mev.js
