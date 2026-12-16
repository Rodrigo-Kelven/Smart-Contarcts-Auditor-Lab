#!/usr/bin/env bash
# Menu unificado do laboratorio: cenarios por segmento (contracts, defi, network, shop).
# Cenarios forge rodam offline; os com "needs_network": true exigem a rede (chain-up.sh).
# Local e educacional: so contratos/enclave do proprio laboratorio.
#
# Uso: ./lab/menu.sh                       menu interativo (Ctrl+D sai)
#      ./lab/menu.sh --list                id<TAB>segmento<TAB>titulo
#      ./lab/menu.sh --run <id> <passo>    passo: attack|fix|verify|full|live
#      codigo de saida: 0 = ok, 1 = falhou, 2 = uso/rede indisponivel
set -uo pipefail
cd "$(dirname "$0")/.." || exit
# shellcheck source=lab/scenario-lib.sh
. lab/scenario-lib.sh

SEGMENTS="contracts defi network shop"

field() { jq -r --arg k "$2" '.[$k] // empty' "$SCENARIO_DIR/$1.json"; }

# A rede responde? (chain.env gravado pelo chain-up.sh + RPC com resposta)
network_up() {
  local env="${XDG_CACHE_HOME:-$HOME/.cache}/blockchain-security-lab/chain.env" url
  [ -f "$env" ] || return 1
  # shellcheck source=/dev/null
  url="$(. "$env"; echo "${RPC_URL:-}")"
  [ -n "$url" ] && PATH="$PATH:$HOME/.foundry/bin" cast chain-id --rpc-url "$url" >/dev/null 2>&1
}

# need_net <id>: recusa (retorno 2) se o cenario exige rede e ela nao responde.
need_net() {
  [ "$(field "$1" needs_network)" = "true" ] || return 0
  network_up && return 0
  echo "[aviso] '$1' exige a rede no ar e ela nao responde. Rode: ./lab/chain-up.sh" >&2
  return 2
}

# step <id> <passo>: executa um passo e devolve o codigo dele.
step() {
  local id="$1" s="$2" cmd
  [[ "$id" =~ ^[a-z0-9_]+$ ]] || { echo "[erro] id de cenario invalido '$id'." >&2; return 2; }
  [ -f "$SCENARIO_DIR/$id.json" ] || { echo "[erro] cenario '$id' nao existe (use --list)." >&2; return 2; }
  need_net "$id" || return 2
  case "$s" in
    attack|fix|verify) run_scenario "$id" "$s" ;;
    live)
      cmd="$(field "$id" live)"
      [ -n "$cmd" ] || { echo "[aviso] '$id' nao tem execucao ao vivo." >&2; return 2; }
      network_up || { echo "[aviso] execucao ao vivo exige a rede: ./lab/chain-up.sh" >&2; return 2; }
      echo "==> [$id] live: $cmd" >&2
      bash -c "$cmd" ;;
    full) full_cycle "$id" ;;
    *) echo "[erro] passo invalido '$s' (attack|fix|verify|full|live)." >&2; return 2 ;;
  esac
}

# Ciclo completo com resumo. Cada passo roda; PASS = codigo 0.
# Em cenarios forge o attack prova o exploit (PASS = exploit funciona no vulneravel) e o
# fix prova a falha do ataque no corrigido. Em cenarios de rede, attack perturba e fix restaura.
full_cycle() {
  local id="$1" s rc res="" bad=0
  for s in attack fix verify; do
    run_scenario "$id" "$s"; rc=$?
    if [ $rc -eq 0 ]; then res+="  $s: PASS"$'\n'; else res+="  $s: FAIL (codigo $rc)"$'\n'; bad=1; fi
  done
  echo; echo "== Resumo [$id] =="; printf '%s' "$res"
  [ $bad -eq 0 ] && echo "Resultado: PASS" || echo "Resultado: FAIL"
  return $bad
}

# Lista numerada agrupada por segmento; preenche IDS[].
IDS=()
show_list() {
  local seg id _s title n=0
  IDS=()
  for seg in $SEGMENTS; do
    local rows; rows="$(list_scenarios "$seg")" || return 1
    [ -n "$rows" ] || { [ "$seg" = shop ] && echo "[$seg] (nenhum cenario registrado ainda)"; continue; }
    echo "[$seg]"
    while IFS=$'\t' read -r id _s title; do
      n=$((n + 1)); IDS+=("$id")
      printf '  %2d) %-24s %s%s\n' "$n" "$id" "$title" "$([ "$(field "$id" needs_network)" = true ] && echo ' [rede]')"
    done <<<"$rows"
  done
}

shortcut() { # shortcut <nome> <comando...>: so avisa se falhar; nao encerra o menu
  echo "==> $*"; "$@" || echo "[aviso] '$*' terminou com erro (rede no ar?)." >&2
}

scenario_menu() {
  local id="$1" c
  while true; do
    echo; echo "== $id: $(field "$id" title) =="
    echo "  a) atacar   f) corrigir   v) retestar   c) ciclo completo   l) ao vivo   b) voltar"
    read -r -p "> " c || return 1
    case "$c" in
      a) step "$id" attack ;; f) step "$id" fix ;; v) step "$id" verify ;;
      c) step "$id" full ;; l) step "$id" live ;; b|"") return 0 ;;
      *) echo "opcao invalida" ;;
    esac
  done
}

interactive() {
  local c
  while true; do
    echo; echo "=== Laboratorio de seguranca blockchain ==="
    show_list || return 1
    echo "Atalhos: C) campaign  M) mev  B) bots  D) dashboard  S) chaos status  q) sair"
    read -r -p "numero ou atalho> " c || { echo; return 0; }
    case "$c" in
      q|Q) return 0 ;;
      C) shortcut ./lab/campaign.sh ;; M) shortcut ./lab/mev.sh ;;
      B) shortcut ./lab/bots.sh ;; D) shortcut ./lab/dashboard.sh ;;
      S) shortcut ./lab/chaos.sh status ;;
      ''|*[!0-9]*) [ -z "$c" ] || echo "opcao invalida" ;;
      *) if [ "$c" -ge 1 ] && [ "$c" -le "${#IDS[@]}" ]; then scenario_menu "${IDS[$((c - 1))]}" || return 0
         else echo "numero fora da lista"; fi ;;
    esac
  done
}

case "${1:-}" in
  "") interactive ;;
  --list) list_scenarios ;;
  --run) [ $# -eq 3 ] || { echo "uso: $0 --run <id> <attack|fix|verify|full|live>" >&2; exit 2; }; step "$2" "$3" ;;
  *) sed -n '2,9p' "$0" | sed 's/^# \?//'; exit 2 ;;
esac
