#!/usr/bin/env bash
# Derruba e remove a rede multi-node criada por ./lab/chain-up.sh
set -euo pipefail
kurtosis enclave rm -f "${ENCLAVE:-lab-chain}"
