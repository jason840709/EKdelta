#!/bin/bash
# 雙擊即可製作 macOS 安裝檔（Apple 晶片）。需要先安裝 Node.js。
set -euo pipefail
cd "$(dirname "$0")/../.."
npm ci --no-audit --no-fund
npm --prefix desktop ci --no-audit --no-fund
npm --prefix desktop run dist:mac:arm64
open desktop/dist
