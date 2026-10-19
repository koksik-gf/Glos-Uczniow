#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Brak Node.js. Zainstaluj Node.js 20 lub nowszy, a następnie uruchom skrypt ponownie."
  exit 1
fi
if [[ ! -f .env ]]; then cp .env.example .env; fi
if [[ ! -d node_modules ]]; then npm install; fi
npm run setup-admin
exec npm start
