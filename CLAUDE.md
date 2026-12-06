# Notes for Claude (emulsion-lab)

Owner: ภก.นที อิ่มใจจิตร์ — converse in Thai. Virtual Lab for pharmacy students (University of Phayao), labs 5.1/5.2 (HLB) and 6.1/6.2 (Liquid Paraffin emulsion).

## Layout
- `index.html` — single-file app (≈650 KB). Backend URL is in `<meta name="emlab-api" content="…/exec">` near the top. **Never blank or change this URL** unless the owner asks.
  - Empty meta = offline/claude.ai mode (local storage only); same file serves both.
  - Deploy-mode code: search `DEPLOY MODE: Google Apps Script backend` (api(), gasDb() shim mapping the old claude.ai db API, submitReport(), renderStudentsAdmin()).
- `apps-script/Code.gs` — backend. Students in Script Properties (`stu_<sid>`), workspaces as Drive files, submissions → Drive queue files → `flush()` (1-min trigger, and on teacher `tSubs`) writes Sheets in batch. Hot student paths must NOT touch SpreadsheetApp (load test showed Sheets is the bottleneck).
- `apps-script/appsscript.json` — manifest pushed by clasp (webapp: USER_DEPLOYING / ANYONE_ANONYMOUS).
- `.github/workflows/deploy-gas.yml` — on push to `main` touching `apps-script/**`: clasp@2.4.2 push + deploy to the deployment id parsed from the emlab-api URL in index.html (secret DEPLOYMENT_ID only as fallback).
- GitHub Pages serves `main` root.

## Workflow rules (proposed to owner 2026-12-06; default until they choose otherwise)
1. Work on branch `dev`; preview: `https://raw.githack.com/LOT222/emulsion-lab/dev/index.html` (talks to the production backend).
2. Merge into `main` only after the owner says to publish ("ขึ้นจริง"). Avoid publishing during class hours unless asked.
3. Changes that need `setup()` re-run (new sheets/folders/triggers) cannot be done by CI — tell the owner to run `setup` in the Apps Script editor.
4. Never commit secrets (`.clasprc.json`, `.clasp.json`).

## Testing
- `bash tools/test/run.sh` runs the real `Code.gs` in `tools/test/gasemu.js` (minimal Apps Script emulator on :8788) and drives `index.html` with Playwright (`tools/test/e2e.py`). Extend the emulator when Code.gs uses new GAS APIs.
- `tools/loadtest.html` — real-backend load test with `TEST-` ids; "ลบข้อมูลทดสอบ" calls `tPurgeTest`.
- Real 100-student load test (2026-12-06): 100/100 submitted, 0 failures; login median 2.7 s.
