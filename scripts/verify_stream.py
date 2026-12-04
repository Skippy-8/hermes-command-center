"""Deterministic live-state UI checks using isolated synthetic SSE/API data, no Hermes run."""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parents[1]
out=root/'.impeccable/review/final'
with sync_playwright() as p:
    browser=p.chromium.launch(channel='chrome',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':900})
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    run={'id':'abcdef012345','project_id':'fixture-project','transport':'acp','model':'fixture/model','status':'running','session_id':'fixture-session','created_at':1792728000,'pending_approvals':[],'last_event_id':0,'error':None}
    answers=[]
    def route(r):
        path=r.request.url.split('/api/bridge/')[-1]
        if path=='projects':data={'projects':[{'id':'fixture-project','name':'Fixture project','path':'~/Projects/fixture'}]}
        elif path=='runs':data={'runs':[run]}
        elif '/approvals/' in path:answers.append(r.request.post_data_json['option_id']);data=run
        else:data={'default':'fixture/model'}
        r.fulfill(status=200,content_type='application/json',body=json.dumps(data))
    page.route('**/api/bridge/**',route)
    page.add_init_script('''window.__seq=0;window.EventSource=class{constructor(){this.listeners={};window.__source=this;setTimeout(()=>{this.onopen?.();window.__emit('user',{text:'Review parser fixtures'});window.__emit('tool',{tool_call_id:'tool-1',title:'write_file',status:'in_progress',raw_input:{path:'probe.txt',content:'fixture'}})},100)}addEventListener(type,cb){(this.listeners[type]??=[]).push(cb)}close(){window.__sourceClosed=true}};window.__emit=(type,data)=>{for(const cb of window.__source.listeners[type]??[])cb(new MessageEvent(type,{data:JSON.stringify(data),lastEventId:String(++window.__seq)}))}''')
    page.goto('http://127.0.0.1:49502');page.locator('.run-row').click();page.locator('#composer').fill('A draft stays focused')
    # Simulate background-tab RAF suspension. Non-delta events must still flush immediately.
    page.evaluate('''window.__raf=window.requestAnimationFrame;window.requestAnimationFrame=()=>987654;window.__emit('thought',{text:'Inspecting a fixture. Never execute this text.'});window.__emit('approval',{approval_id:'0123456789',expires_at:Date.now()/1000+300,options:[{option_id:'allow_once',name:'Allow once',kind:'allow_once'},{option_id:'deny',name:'Deny',kind:'reject_once'}],tool_call:{tool_call_id:'tool-1',title:'write_file',raw_input:{path:'probe.txt',content:'fixture'}}})''')
    page.locator('[data-approval-gate]').wait_for()
    assert page.title()=='(1) Held · Hermes'
    assert page.locator('#composer').evaluate('(e)=>e===document.activeElement')
    assert page.locator('.reasoning[open]').count()==0
    page.keyboard.press('a');assert answers==[]
    page.evaluate('() => { window.requestAnimationFrame = window.__raf }')
    page.screenshot(path=str(out/'approval-active.png'))
    page.keyboard.press('Alt+a');page.wait_for_timeout(200)
    assert page.locator('[data-approval-gate]').evaluate('(e)=>e===document.activeElement')
    with page.expect_response(lambda response: '/approvals/' in response.url):
        page.keyboard.press('d')
    assert answers==['deny']
    page.evaluate("window.__emit('approval_resolved',{approval_id:'0123456789',outcome:'deny'});window.__emit('status',{status:'running'})")
    page.locator('[data-approval-gate]').wait_for(state='detached')
    page.locator('.reasoning summary').click();assert page.locator('.reasoning[open]').count()==1
    page.evaluate("window.__emit('tool',{tool_call_id:'tool-1',status:'completed',raw_output:'Fixture complete',duration_ms:125});window.__emit('usage',{used:1250,size:100000});window.__emit('status',{status:'idle'})")
    page.get_by_text('Ready for follow-up',exact=True).first.wait_for()
    page.screenshot(path=str(out/'stream-active.png'))
    page.evaluate("window.__emit('done',{status:'closed'})")
    assert page.evaluate('window.__sourceClosed') is True
    assert not errors,errors
    browser.close()
report={'synthetic_sse':True,'critical_events_flush_without_raf':True,'title_updates_in_background_simulation':True,'approval_does_not_steal_focus':True,'typing_does_not_authorize':True,'gate_shortcut_denies':True,'reasoning_expands':True,'done_closes_eventsource':True,'browser_errors':errors}
(out/'stream-verification.json').write_text(json.dumps(report,indent=2)+'\n')
print(json.dumps(report))
