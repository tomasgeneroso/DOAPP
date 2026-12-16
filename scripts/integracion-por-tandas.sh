#!/usr/bin/env bash
# Corre la integración (tests/integration y tests/routes) por tandas: la suite entera en un solo proceso de jest se queda sin
# memoria (pasa los 2 GB), y cada tanda arranca un proceso nuevo. Lista de salida 1.6.
#
#   scripts/integracion-por-tandas.sh            todas las tandas, una detrás de otra
#   scripts/integracion-por-tandas.sh 3 8        solo la parte 3 de 8 (la usa el CI, una parte por máquina)
#
# Necesita una base cuyo nombre diga «test» (DB_NAME): cada archivo BORRA y rehace el esquema. Nunca dos corridas a la vez sobre
# la misma base.
set -uo pipefail

PARTE="${1:-}"
PARTES="${2:-}"
POR_TANDA="${POR_TANDA:-25}"
export NODE_OPTIONS="${NODE_OPTIONS:---experimental-vm-modules --max-old-space-size=6144}"

mapfile -t TODOS < <(ls tests/integration/*.test.ts tests/routes/*.test.ts 2>/dev/null | sort)

ARCHIVOS=()
if [[ -n "$PARTE" && -n "$PARTES" ]]; then
  for i in "${!TODOS[@]}"; do
    if (( i % PARTES == PARTE - 1 )); then ARCHIVOS+=("${TODOS[$i]}"); fi
  done
else
  ARCHIVOS=("${TODOS[@]}")
fi

echo "Integración: ${#ARCHIVOS[@]} de ${#TODOS[@]} archivos, tandas de $POR_TANDA."
FALLO=0
for ((i = 0; i < ${#ARCHIVOS[@]}; i += POR_TANDA)); do
  TANDA=("${ARCHIVOS[@]:i:POR_TANDA}")
  echo "::group::Tanda $((i / POR_TANDA + 1)) (${#TANDA[@]} archivos)"
  npx jest --selectProjects integration --runInBand --forceExit "${TANDA[@]}" || FALLO=1
  echo "::endgroup::"
done

if (( FALLO )); then echo "❌ Falló al menos una tanda: buscá «●» en la salida."; exit 1; fi
echo "✅ Todas las tandas pasaron."
