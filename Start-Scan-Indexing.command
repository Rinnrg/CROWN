#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
mkdir -p data

URL_FILE="data/vercel-url.txt"
DEFAULT_URL=""
if [[ -f "$URL_FILE" ]]; then
  DEFAULT_URL="$(tr -d '\r\n' < "$URL_FILE")"
fi

printf 'Production Vercel URL'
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

if ! ORIGIN="$(node -e '
  try {
    const url = new URL(process.argv[1]);
    if (url.protocol !== "https:" || !/^\/?$/.test(url.pathname) || url.search || url.hash) process.exit(1);
    process.stdout.write(url.origin);
  } catch {
    process.exit(1);
  }
' "$VERCEL_URL")"; then
  echo "Gunakan origin HTTPS saja, contoh: https://nama-project.vercel.app"
  read -r -p "Tekan Enter untuk keluar."
  exit 1
fi

printf '%s' "$ORIGIN" > "$URL_FILE"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20.9 atau lebih baru harus dipasang terlebih dahulu."
  read -r -p "Tekan Enter untuk keluar."
  exit 1
fi

if [[ ! -d node_modules ]]; then
  npm install
fi

export SCAN_KEY=""
export SCAN_FRONTEND_URL="$ORIGIN"
export SCAN_ALLOWED_ORIGINS="$ORIGIN"

echo
echo "Agent lokal sedang dijalankan. Excel harus terpasang di Mac ini."
echo "Vercel akan terbuka otomatis setelah agent siap."
echo "Tekan Ctrl+C di jendela ini untuk menghentikan agent."
echo
npm run dev
