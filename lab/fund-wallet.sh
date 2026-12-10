#!/usr/bin/env bash
# Financia um endereco qualquer (ex.: a wallet do seu celular) com ETH extra na rede do
# laboratorio, sem precisar re-rodar o deploy. Transfere da conta #0 (tem 1M ETH).
#
# Uso: ./lab/fund-wallet.sh 0xEndereco [valor_em_ether]
set -euo pipefail
export PATH="$PATH:$HOME/.foundry/bin"
source "$(dirname "$0")/chain-lib.sh"

ADDRESS="${1:?Uso: ./lab/fund-wallet.sh 0xEndereco [valor_em_ether]}"
AMOUNT_ETH="${2:-25}"

echo "Financiando $ADDRESS com $AMOUNT_ETH ETH (transferencia da conta #0)..."
cast send "$ADDRESS" --value "$(cast to-wei "$AMOUNT_ETH" ether)" --private-key "$(account_key 0)" --rpc-url "$RPC_URL" >/dev/null
echo "Novo saldo: $(cast balance "$ADDRESS" --rpc-url "$RPC_URL" --ether) ETH"
