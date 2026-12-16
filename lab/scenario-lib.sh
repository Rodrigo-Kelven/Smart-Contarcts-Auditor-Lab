# shellcheck shell=bash
# Registro de cenarios (use com `source`): le lab/scenarios/*.json.
# Campos: id, title, segment (contracts|defi|network|shop), attack, fix, verify
# (comandos de shell, rodados na raiz do repo), doc e, opcional, live (como rodar na rede).
# Funcoes: list_scenarios [segmento] | run_scenario <id> <attack|fix|verify>
# Tudo local: so contratos deste repositorio. Os comandos padrao sao forge test (offline).

SCENARIO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCENARIO_DIR="$SCENARIO_ROOT/lab/scenarios"

# list_scenarios [segmento] -> "id<TAB>segmento<TAB>titulo", um por linha.
list_scenarios() {
  command -v jq >/dev/null || { echo "[erro] jq nao encontrado." >&2; return 1; }
  jq -r --arg s "${1:-}" 'select($s == "" or .segment == $s) | [.id, .segment, .title] | @tsv' "$SCENARIO_DIR"/*.json
}

# run_scenario <id> <attack|fix|verify>: roda o comando do cenario; devolve o codigo dele.
run_scenario() {
  local id="${1:-}" step="${2:-}" f cmd
  case "$step" in attack|fix|verify) ;; *) echo "[erro] uso: run_scenario <id> <attack|fix|verify>" >&2; return 2 ;; esac
  [[ "$id" =~ ^[a-z0-9_]+$ ]] || { echo "[erro] id de cenario invalido '$id'." >&2; return 2; }
  f="$SCENARIO_DIR/$id.json"
  [ -f "$f" ] || { echo "[erro] cenario '$id' nao existe (veja list_scenarios)." >&2; return 2; }
  cmd="$(jq -er --arg k "$step" '.[$k]' "$f")" || { echo "[erro] cenario '$id' sem '$step'." >&2; return 2; }
  echo "==> [$id] $step: $cmd" >&2
  (cd "$SCENARIO_ROOT" && export PATH="$PATH:$HOME/.foundry/bin" && bash -c "$cmd")
}
