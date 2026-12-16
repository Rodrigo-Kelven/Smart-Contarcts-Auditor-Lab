# shellcheck shell=bash
# Biblioteca comum (use com `source`): carrega a rede multi-node (Kurtosis) e as contas do lab.
#
# Requer a rede no ar (./lab/chain-up.sh), que grava ~/.cache/blockchain-security-lab/chain.env
# com RPC_URL, BEACON_URL, CHAIN_ID e DORA_URL. Nao ha impersonation nem metodos de dev
# nodes: toda tx e assinada com a chave da conta, derivada da mnemonica PUBLICA do Foundry.
#
# Define: MNEMONIC, N_ACCOUNTS, CACHE_DIR, RPC_URL, BEACON_URL, CHAIN_ID, PORT.
# Funcoes: account_addr <i>, account_key <i>, key_of <endereco>, list_accounts.

# Mnemonica padrao do Foundry: PUBLICA, so serve para esta chain local.
MNEMONIC="test test test test test test test test test test test junk"
N_ACCOUNTS=20  # as 20 contas pre-financiadas em lab/network.yaml
CACHE_DIR="${XDG_CACHE_HOME:-$HOME/.cache}/blockchain-security-lab"
CHAIN_ENV="$CACHE_DIR/chain.env"
[ -f "$CHAIN_ENV" ] || { echo "[erro] rede nao encontrada. Rode antes: ./lab/chain-up.sh"; exit 1; }
set -a
# shellcheck disable=SC1090  # chain.env e gerado por chain-up.sh (caminho dinamico)
. "$CHAIN_ENV"
set +a
# shellcheck disable=SC2034  # usada por quem faz source desta lib
PORT="${RPC_URL##*:}"

account_addr() { cast wallet address --mnemonic "$MNEMONIC" --mnemonic-index "$1"; }
account_key() { cast wallet private-key --mnemonic "$MNEMONIC" --mnemonic-index "$1"; }

# key_of <endereco> -> chave privada da conta do laboratorio correspondente (ou retorna 1).
key_of() {
  local i
  for i in $(seq 0 $((N_ACCOUNTS - 1))); do
    if [ "$(account_addr "$i" | tr 'A-F' 'a-f')" = "$(echo "$1" | tr 'A-F' 'a-f')" ]; then account_key "$i"; return 0; fi
  done
  return 1
}

# list_accounts -> um endereco por linha (derivados da mnemonica).
list_accounts() { local i; for i in $(seq 0 $((N_ACCOUNTS - 1))); do account_addr "$i"; done; }
