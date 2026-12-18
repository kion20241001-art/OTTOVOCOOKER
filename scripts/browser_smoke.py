"""Browser checks against disposable local services, not mocked HTTP endpoints."""
import argparse
import json
import shutil
import subprocess
import tempfile
from pathlib import Path
from urllib.request import urlopen
from playwright.sync_api import sync_playwright,expect
from review_server import ROOT,review_stack

# Flutter embeds its HTML media inside open shadow roots.
PLAYERS="""(()=>{const videos=[];function visit(root){for(const el of root.querySelectorAll('*')){
if(el.tagName==='VIDEO')videos.push(el);if(el.shadowRoot)visit(el.shadowRoot);}}visit(document);return videos;})()"""

def run_checks(screens):
    checks=[];errors=[]
    def check(label,condition=True):
        if not condition:raise AssertionError(label)
        checks.append(label)
    with tempfile.TemporaryDirectory(prefix='ottovo-browser-') as directory:
        video=Path(directory)/'fixture.mp4'
        subprocess.run(['ffmpeg','-v','error','-f','lavfi','-i','color=c=0x718774:s=270x480:r=30','-t','12',
            '-c:v','libx264','-pix_fmt','yuv420p','-threads','1','-y',str(video)],check=True)
        with review_stack() as stack,sync_playwright() as p:
            browser=p.chromium.launch(executable_path=shutil.which('chromium'),args=['--host-resolver-rules=MAP terminal.local 127.0.0.1','--no-proxy-server'])
            context=browser.new_context(timezone_id='Asia/Shanghai',viewport={'width':1280,'height':900})
            page=context.new_page()
            page.on('pageerror',lambda error:errors.append(type(error).__name__))
            page.goto(stack['url']+'/content')
            def login(token):
                page.get_by_label('访问令牌').fill(token)
                page.get_by_role('button',name='进入后台',exact=True).click()
                expect(page.get_by_role('heading',name='把日常放进小厨房')).to_be_visible()
            login(stack['maker']);check('maker authenticates with server roles')
            screens.mkdir(parents=True,exist_ok=True)
            if not (screens/'admin-desktop.png').exists():page.screenshot(path=str(screens/'admin-desktop.png'),full_page=True)
            current=json.load(urlopen('http://127.0.0.1:8000/life-scenes/current?tz=Asia%2FShanghai'))
            page.get_by_label('场景标题').fill('<img src=x onerror=window.xss=1>')
            page.get_by_label('生活时段').select_option(str(current['slot']))
            page.get_by_label('画面说明').fill('仅浏览器测试使用')
            page.get_by_label('竖屏视频').set_input_files(str(video))
            page.get_by_role('button',name='上传并提交审核').click()
            expect(page.get_by_role('status')).to_contain_text('视频已通过校验',timeout=90000)
            check('real 12-second MP4 uploads, decodes and waits for review')
            check('stored HTML is escaped',page.locator('table img').count()==0 and page.evaluate('window.xss||0')==0)
            check('maker cannot self-publish',page.get_by_role('button',name='审核并发布').count()==0)
            page.set_viewport_size({'width':390,'height':844})
            check('admin has no page-wide overflow',page.evaluate('document.documentElement.scrollWidth<=window.innerWidth'))
            if not (screens/'admin-mobile.png').exists():page.screenshot(path=str(screens/'admin-mobile.png'),full_page=True)
            page.set_viewport_size({'width':1280,'height':900})
            page.get_by_role('link',name='预览',exact=True).click()
            expect(page.locator('video')).to_be_visible()
            page.locator('video').evaluate('(v)=>{v.muted=true;return v.play()}')
            page.wait_for_function('document.querySelector("video").currentTime>0.2')
            check('browser decodes and plays uploaded MP4')
            page.go_back();expect(page.get_by_role('heading',name='生活片段',exact=True)).to_be_visible()
            check('browser back restores video list')
            page.get_by_role('link',name='预览',exact=True).click()
            page.get_by_role('link',name='← 返回场景管理').click()
            expect(page.get_by_role('heading',name='生活片段',exact=True)).to_be_visible()
            check('preview return unmounts video',page.locator('video').count()==0)
            page.get_by_role('button',name='退出登录').click()
            expect(page.get_by_label('访问令牌')).to_be_visible()
            check('logout returns to login')
            login(stack['reviewer'])
            check('reviewer cannot upload',page.get_by_role('button',name='上传并提交审核').count()==0)

            phone=context.new_page();phone.set_viewport_size({'width':390,'height':844})
            phone.on('pageerror',lambda error:errors.append(type(error).__name__))
            phone.goto('http://127.0.0.1:4173/app/index.html')
            phone.wait_for_selector('flutter-view',timeout=30000)
            phone.wait_for_timeout(1800)
            if not (screens/'client-home.png').exists():phone.screenshot(path=str(screens/'client-home.png'))
            placeholder=phone.locator('flt-semantics-placeholder')
            if placeholder.count():placeholder.click(force=True)
            expect(phone.get_by_role('button',name='开始试摆',exact=True)).to_be_visible(timeout=15000)
            check('Flutter web renders approved home controls')

            page.get_by_role('button',name='审核并发布').click()
            expect(page.get_by_text('已发布',exact=True)).to_be_visible()
            check('independent reviewer publishes scene')
            phone.reload()
            phone.wait_for_function(PLAYERS+'.some(v=>!v.paused&&v.currentTime>0.2)',timeout=30000)
            check('Flutter plays current slot video muted',phone.evaluate(PLAYERS+'.filter(v=>!v.paused).every(v=>v.muted||v.volume===0)'))
            placeholder=phone.locator('flt-semantics-placeholder')
            if placeholder.count():placeholder.click(force=True)
            phone.get_by_role('button',name='NFC激活',exact=True).click()
            expect(phone.get_by_role('button',name='返回刚才的页面',exact=True)).to_be_visible()
            phone.wait_for_function(PLAYERS+'.every(v=>v.paused)')
            check('covering kitchen pauses video')
            phone.get_by_role('button',name='返回刚才的页面',exact=True).click()
            expect(phone.get_by_role('button',name='开始试摆',exact=True)).to_be_visible()
            phone.wait_for_function(PLAYERS+'.some(v=>!v.paused)')
            check('return resumes current scene')
            page.get_by_role('button',name='下架',exact=True).click()
            expect(page.get_by_text('已下架',exact=True)).to_be_visible()
            check('reviewer archives video')
            phone.reload();phone.wait_for_selector('flutter-view')
            phone.wait_for_timeout(1800)
            check('archived scene no longer selected',json.load(urlopen('http://127.0.0.1:8000/life-scenes/current?tz=Asia%2FShanghai'))['scene'] is None)
            check('no browser runtime exceptions',not errors)
            context.close();browser.close()
    return {'status':'passed','checks':checks,'browser_runtime_errors':errors}

if __name__=='__main__':
    parser=argparse.ArgumentParser();parser.add_argument('--screens',type=Path,default=Path(tempfile.gettempdir())/'ottovo-qa-screens')
    args=parser.parse_args()
    report=run_checks(args.screens)
    (ROOT/'docs/browser-tests.json').write_text(json.dumps(report,ensure_ascii=False,indent=2))
    print(json.dumps({'status':report['status'],'checks':len(report['checks'])}))

