"""Run axe-core from a local runtime-only download against all five running views.

Requires .hcc/axe.min.js (official axe-core distribution) and Python Playwright.
No remote script is loaded by the application itself.
"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parents[1]
reports=[]
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    for route in ['/', '/memory', '/projects', '/models', '/audit']:
        page.goto('http://127.0.0.1:49502'+route)
        page.wait_for_load_state('networkidle')
        page.add_script_tag(path=str(root/'.hcc/axe.min.js'))
        result=page.evaluate("async()=>await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']}})")
        report={'route':route,'axe_version':result['testEngine']['version'],'violations':result['violations'],'incomplete':result['incomplete'],'passes':len(result['passes'])}
        reports.append(report)
        print(route,[(v['id'],len(v['nodes'])) for v in result['violations']],flush=True)
    browser.close()
(root/'.impeccable/review/final/accessibility.json').write_text(json.dumps(reports,indent=2)+'\n')
