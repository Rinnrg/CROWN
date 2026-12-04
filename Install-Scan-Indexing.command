#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
mkdir -p data

DEFAULT_URL=""
if [[ -f data/vercel-url.txt ]]; then
  DEFAULT_URL="$(tr -d '\r\n' < data/vercel-url.txt)"
fi

printf 'Alamat website Vercel'
if [[ -n "$DEFAULT_URL" ]]; then
  printf ' [%s]' "$DEFAULT_URL"
fi
printf ': '
read -r VERCEL_URL
VERCEL_URL="${VERCEL_URL:-$DEFAULT_URL}"

if [[ -z "$VERCEL_URL" ]]; then
  echo "Alamat Vercel wajib diisi."
  read -r -p "Tekan Enter untuk keluar."
  exit 1
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20.9 atau lebih baru harus dipasang terlebih dahulu."
  read -r -p "Tekan Enter untuk keluar."
  exit 1
fi

SCAN_FRONTEND_URL="$VERCEL_URL" node scripts/install-agent.mjs
echo
echo "Selesai. Agent akan berjalan otomatis saat login Mac."
echo "Vercel akan terbuka otomatis setelah agent siap."
read -r -p "Tekan Enter untuk menutup."
