#!/usr/bin/env bash
# Testes de resiliencia da rede local (enclave Kurtosis do lab). Nunca toca em endpoints externos.
#
# Uso: ./lab/chaos.sh stop-node <servico> | start-node <servico> | mempool-spam <n> | status
#      | verify-node <servico> | verify-progress
#   <servico> = nome na enclave (veja: kurtosis enclave inspect lab-chain), ex.: el-2-geth-lighthouse
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$PATH:$HOME/.foundry/bin:$HOME/.local/bin"
# shellcheck source=lab/chain-lib.sh
. lab/chain-lib.sh

ENCLAVE="${ENCLAVE:-lab-chain}"
LAB_CHAIN_ID=3151908  # network_id de lab/network.yaml

die() { echo "[erro] $*" >&2; exit 1; }

# Guardas: so a enclave e a chain do laboratorio.
[ "$ENCLAVE" = "lab-chain" ] || die "enclave '$ENCLAVE' nao e a do laboratorio (lab-chain)"
[ "$CHAIN_ID" = "$LAB_CHAIN_ID" ] || die "CHAIN_ID $CHAIN_ID diferente do laboratorio ($LAB_CHAIN_ID)"
LOCAL_RE='^https?://(127\.0\.0\.1|localhost)(:[0-9]+)?(/|$)'
[[ $RPC_URL =~ $LOCAL_RE ]] || die "RPC_URL fora do localhost: $RPC_URL"
[[ $BEACON_URL =~ $LOCAL_RE ]] || die "BEACON_URL fora do localhost: $BEACON_URL"
command -v kurtosis >/dev/null || die "'kurtosis' nao encontrado"
[ "$(cast chain-id --rpc-url "$RPC_URL" 2>/dev/null)" = "$LAB_CHAIN_ID" ] || die "RPC nao responde com o chain id do lab"

# Valida o nome contra os servicos da enclave; o no 1 e o que scripts e painel consultam.
check_node() {
  [[ "${1:-}" =~ ^(el|cl|vc)-[0-9]+- ]] || die "informe um servico el-*/cl-*/vc-* (kurtosis enclave inspect $ENCLAVE)"
  [[ "$1" =~ ^(el|cl|vc)-1- ]] && die "o no 1 e o ponto de acesso do lab (RPC/Beacon); pare o no 2 ou 3"
  local inspect; inspect="$(kurtosis enclave inspect "$ENCLAVE")" || die "kurtosis enclave inspect falhou"  # variavel: sem SIGPIPE do grep -q com pipefail
  grep -qx "$1" <<<"$(awk '{print $2}' <<<"$inspect")" || die "servico '$1' nao existe na enclave $ENCLAVE"
}

status() {
  local fin
  fin="$(curl -fsS "$BEACON_URL/eth/v1/beacon/states/head/finality_checkpoints")"
  echo "bloco EL    : $(cast block-number --rpc-url "$RPC_URL")"
  echo "slot (head) : $(curl -fsS "$BEACON_URL/eth/v1/beacon/headers/head" | grep -o '"slot":"[0-9]*"' | head -1 | tr -dc 0-9)"
  echo "epoca final.: $(grep -o '"finalized":{"epoch":"[0-9]*"' <<<"$fin" | tr -dc 0-9)"
  echo "epoca just. : $(grep -o '"current_justified":{"epoch":"[0-9]*"' <<<"$fin" | tr -dc 0-9)"
}

mempool_spam() {
  local n="${1:-}" i from to
  [[ "$n" =~ ^[0-9]+$ ]] && [ "$n" -ge 1 ] && [ "$n" -le 500 ] || die "n deve ser 1..500"
  for i in $(seq 0 $((n - 1))); do
    from=$((i % N_ACCOUNTS)); to=$(((i + 1) % N_ACCOUNTS))
    # --async: nao espera inclusao, assim as txs se acumulam no mempool
    cast send "$(account_addr "$to")" --value 1wei --private-key "$(account_key "$from")" \
      --rpc-url "$RPC_URL" --async >/dev/null
  done
  echo "$n txs enviadas (1 wei entre contas do lab)"
  echo "pendentes   : $(cast rpc txpool_status --rpc-url "$RPC_URL" 2>/dev/null || echo 'txpool_status indisponivel')"
}

# verify-node <svc>: o servico existe e esta RUNNING na enclave.
verify_node() {
  check_node "${1:-}"
  local inspect; inspect="$(kurtosis enclave inspect "$ENCLAVE")" || die "kurtosis enclave inspect falhou"
  awk -v s="$1" '$2 == s && /RUNNING/ { ok = 1 } END { exit !ok }' <<<"$inspect" || die "servico '$1' nao esta RUNNING"
  echo "ok: $1 RUNNING"
}

# verify-progress: o bloco EL avanca em ate ~60s (a chain nao esta parada).
verify_progress() {
  local a b i
  a="$(cast block-number --rpc-url "$RPC_URL")"
  for i in $(seq 1 30); do
    sleep 2; b="$(cast block-number --rpc-url "$RPC_URL")"
    [ "$b" -gt "$a" ] && { echo "ok: bloco $a -> $b"; return 0; }
  done
  die "head parado em $a"
}

case "${1:-}" in
  stop-node)  check_node "${2:-}"; kurtosis service stop "$ENCLAVE" "$2"; echo "parado: $2"; status ;;
  start-node) check_node "${2:-}"; kurtosis service start "$ENCLAVE" "$2"; echo "religado: $2"; status ;;
  mempool-spam) mempool_spam "${2:-}" ;;
  verify-node) verify_node "${2:-}" ;;
  verify-progress) verify_progress ;;
  status) status ;;
  *) sed -n '2,5p' "$0" | sed 's/^# \?//'; exit 1 ;;
esac
