#!/usr/bin/env python3
"""前端流程測試（2026-12-24 第三輪：A-1、A-2、A-3、E、D）。不開瀏覽器：tests/fe_sim.js 的假 DOM＋假後端載入 src/app.js 原檔。

用法：python3 tests/test_flows.py
MZTLOSS_APP_JS＝改測別份 app.js（用來證明第二輪的程式過不了）
"""
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
APP = Path(os.environ.get("MZTLOSS_APP_JS") or (ROOT / "src" / "app.js"))


def main() -> int:
    proc = subprocess.run(["node", str(ROOT / "tests" / "flows.js"), str(APP)], capture_output=True, text=True, timeout=120)
    if proc.returncode != 0:
        print("FAIL  node 執行錯誤：\n" + proc.stderr.strip())
        return 1
    rows = [json.loads(l) for l in proc.stdout.strip().splitlines() if l.startswith("{")]
    bad = 0
    for r in rows:
        if r["ok"]:
            print(f"  ok   {r['name']}\n       {r['detail']}")
        else:
            bad += 1
            print(f"  FAIL {r['name']}\n       {r['detail']}")
    print(f"\n{len(rows) - bad}/{len(rows)} 通過")
    return 1 if bad or not rows else 0


if __name__ == "__main__":
    sys.exit(main())
