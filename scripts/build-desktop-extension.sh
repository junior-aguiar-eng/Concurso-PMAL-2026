#!/usr/bin/env bash
# Gera treinador-pmal-oficial.mcpb para instalação no Claude Desktop.
# Uso: PMAL_SEED_DB=/caminho/pmal-study-seed.db ./scripts/build-desktop-extension.sh
# Compatibilidade com o comando antigo; o builder Python usa staging isolado.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
args=()
[[ -z "${PMAL_SEED_DB:-}" ]] || args+=(--seed "$PMAL_SEED_DB")
exec "${PMAL_PYTHON:-python}" "$ROOT/scripts/build_desktop_extension.py" "${args[@]}"
