#!/usr/bin/env bash
# ทดสอบทั้งระบบในเครื่อง: รัน Code.gs บนตัวจำลอง Apps Script แล้วเปิด index.html ด้วย Playwright
# ใช้: bash tools/test/run.sh   (ต้องมี node และ python3 + playwright)
set -e
cd "$(dirname "$0")/../.."
pkill -f gasemu.js 2>/dev/null || true
node tools/test/gasemu.js apps-script/Code.gs > /tmp/emlab_emu.log 2>&1 &
EMU=$!; trap 'kill $EMU 2>/dev/null' EXIT; sleep 1
sed -E 's|<meta name="emlab-api" content="[^"]*">|<meta name="emlab-api" content="http://localhost:8788/">|' index.html > /tmp/emlab_test.html
python3 tools/test/e2e.py
