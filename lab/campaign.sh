#!/usr/bin/env bash
# Campanha antes/depois: roda TODOS os ataques do laboratorio contra a suite
# vulneravel e depois contra a protegida, e mostra o estrago em numeros.
#
# Tudo acontece em simulacao em memoria (forge script, sem enviar transacoes):
# nao toca na Anvil nem em nenhuma rede. Contratos deste repositorio apenas.
#
# Uso: ./lab/campaign.sh
# Variaveis: SCALES ("1 10 100": multiplicam o TVL), ETH_USD (3000) e
# TKN_USD (1). Os precos sao NOCIONAIS, so para dar escala: nao sao cotacoes.
set -euo pipefail

cd "$(dirname "$0")/.."
export PATH="$HOME/.foundry/bin:$PATH"
command -v forge >/dev/null || { echo "[erro] forge nao encontrado."; exit 1; }

SCALES="${SCALES:-1 10 100}"
ETH_USD="${ETH_USD:-3000}"
TKN_USD="${TKN_USD:-1}"
OUT_DIR="reports"
STAMP="$(date +%Y%m%d-%H%M%S)"
RAW="$(mktemp)"
trap 'rm -f "$RAW"' EXIT

echo "==> Compilando e simulando os ataques (escalas: $SCALES)..." >&2
for s in $SCALES; do
  out="$(forge script script/Campaign.s.sol --sig 'run(uint256)' "$s" 2>&1)" || { echo "$out" | tail -20 >&2; exit 1; }
  echo "$out" | grep -E '^ *CAMP\|' | sed -E "s/^ *//; s/\| +/|/; s/^CAMP/$s/" >>"$RAW" || true
done
[ -s "$RAW" ] || { echo "[erro] a simulacao nao produziu resultados." >&2; exit 1; }

mkdir -p "$OUT_DIR"
MD="$OUT_DIR/campaign-$STAMP.md"
JSON="$OUT_DIR/campaign-$STAMP.json"

LC_ALL=C awk -F'|' -v eth="$ETH_USD" -v tkn="$TKN_USD" -v scales="$SCALES" -v md="$MD" -v js="$JSON" '
function commas(n,   s, r) {            # 1234567.8 -> 1,234,568
  s = sprintf("%.0f", n); r = ""
  while (length(s) > 3) { r = "," substr(s, length(s) - 2) r; s = substr(s, 1, length(s) - 3) }
  return s r
}
function usd(asset, milli) { return milli / 1000 * (asset == "ETH" ? eth : tkn) }
BEGIN {
  split(scales, SC, " "); first = SC[1]
  name["reentrancia"] = "Reentrancia (cofre)";             seg["reentrancia"] = "Smart Contract"
  name["tx_origin"] = "Phishing via tx.origin";            seg["tx_origin"] = "Smart Contract"
  name["controle_acesso"] = "Controle de acesso (tesouraria)"; seg["controle_acesso"] = "Smart Contract"
  name["flashloan_oraculo"] = "Flash loan + oraculo spot"; seg["flashloan_oraculo"] = "DeFi"
  name["sanduiche"] = "Sanduiche / MEV na troca";          seg["sanduiche"] = "DeFi"
  name["minilend_oraculo"] = "Flash loan no MiniLend";     seg["minilend_oraculo"] = "DeFi"
  name["liquidacao_abusiva"] = "Liquidacao abusiva";       seg["liquidacao_abusiva"] = "DeFi"
  name["inflacao_vault"] = "Inflacao do 1o depositor";     seg["inflacao_vault"] = "DeFi"
  n = split("reentrancia tx_origin controle_acesso flashloan_oraculo sanduiche minilend_oraculo liquidacao_abusiva inflacao_vault", ORD, " ")
}
{ sc = $1; id = $2; su = $3; asset = $4; m = $5
  M[sc, id, su] = m; A[id] = asset; U = usd(asset, m); tot[sc, su] += U }
END {
  # ---------- Markdown
  printf "# Campanha antes/depois das protecoes\n\n" > md
  printf "> Simulacao em memoria, contratos deste repositorio, nenhuma rede tocada.\n" >> md
  printf "> **Valores em USD sao NOCIONAIS** (ETH = US$ %s, token = US$ %s): servem para dar escala, nao sao cotacoes.\n\n", commas(eth), tkn >> md
  printf "## Detalhe por ataque (escala %sx)\n\n", first >> md
  printf "| Ataque | Segmento | Perda vulneravel | Perda protegida | USD vulneravel | USD protegida |\n|---|---|---:|---:|---:|---:|\n" >> md
  for (i = 1; i <= n; i++) { id = ORD[i]
    printf "| %s | %s | %s %s | %s %s | $%s | $%s |\n", name[id], seg[id], commas(M[first, id, "vulneravel"] / 1000), A[id], commas(M[first, id, "protegida"] / 1000), A[id], commas(usd(A[id], M[first, id, "vulneravel"])), commas(usd(A[id], M[first, id, "protegida"])) >> md }
  printf "\n## Total por escala (multiplica o TVL e o capital do atacante)\n\n" >> md
  printf "| Escala | Perda sem protecao | Perda com protecao | Reducao |\n|---:|---:|---:|---:|\n" >> md
  for (k = 1; k in SC; k++) { s = SC[k]; v = tot[s, "vulneravel"]; p = tot[s, "protegida"]
    printf "| %sx | $%s | $%s | %.1f%% |\n", s, commas(v), commas(p), (v > 0 ? (v - p) / v * 100 : 0) >> md }
  printf "\n## Para comparar: hacks reais (valores aproximados, conferir a fonte)\n\n" >> md
  printf "| Caso | Ano | Perda aprox. | Classe no catalogo |\n|---|---|---:|---|\n" >> md
  printf "| The DAO | 2016 | US$ 60 mi | reentrancia |\n| Parity (multisig) | 2017 | US$ 150 mi | controle de acesso |\n" >> md
  printf "| Beanstalk | 2022 | US$ 180 mi | flash loan + governanca |\n| Ronin Bridge | 2022 | US$ 600 mi | chaves/validadores (infra) |\n| Euler | 2023 | US$ 200 mi | doacao + liquidacao |\n" >> md
  printf "\n**Leitura:** o laboratorio usa TVL pequeno e um unico ataque por contrato; em producao o mesmo bug escala com o TVL e com a ordem de grandeza do capital emprestavel por flash loan. Na suite protegida qualquer valor acima de zero e um achado a investigar.\n" >> md
  close(md)

  # ---------- JSON
  printf "{\n  \"nocional_usd\": {\"eth\": %s, \"token\": %s},\n  \"resultados\": [\n", eth, tkn > js
  c = 0
  for (k = 1; k in SC; k++) for (i = 1; i <= n; i++) { id = ORD[i]; s = SC[k]
    printf "%s    {\"escala\": %s, \"ataque\": \"%s\", \"ativo\": \"%s\", \"perda_vulneravel\": %.3f, \"perda_protegida\": %.3f}", (c++ ? ",\n" : ""), s, id, A[id], M[s, id, "vulneravel"] / 1000, M[s, id, "protegida"] / 1000 >> js }
  printf "\n  ]\n}\n" >> js
  close(js)
}' "$RAW"

cat "$MD"
echo
echo "Relatorios: $MD e $JSON"
