#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
cd "$ROOT"
node scripts/uninstall-agent.mjs
read -r -p "Tekan Enter untuk menutup."
