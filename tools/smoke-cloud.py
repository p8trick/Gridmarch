# 云影冒烟（1.45 起）：着色器无报错；强度只在主画面那一次 render 里 > 0（转台 / 详细面板用同一套材质，必须为 0）；关掉后无云影；开 / 关的画面亮度确实不同；待机动画开着时时钟会走
from playwright.sync_api import sync_playwright
from PIL import Image
import json
URL = 'http://localhost:8099/index.html?go=battle&seed=1&units=1'
def luma(path):
    im = Image.open(path).convert('L').crop((60, 60, 820, 380)); px = list(im.getdata()); return sum(px) / len(px)
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    errs = []
    def page(q):
        pg = b.new_page(viewport={'width':874,'height':402})
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text[:200]) if (m.type == 'error' or 'Shader' in m.text or 'WebGLProgram' in m.text) else None)
        pg.goto(URL + q); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1500)
        return pg
    r = {}
    # 1) idle=0（时钟停在 0）：开 / 关的亮度对比；并记录每次 renderer.render 时的强度
    on = page('&idle=0')
    on.evaluate('''()=>{const B=window.battle,r=B.renderer,o=r.render.bind(r);window.__amt=[];r.render=function(s,c){window.__amt.push(+B.world.cloudAmt().toFixed(4));return o(s,c)}}''')
    on.evaluate('()=>window.battle.mark()'); on.wait_for_timeout(1200)
    r['amt_calls'] = on.evaluate('()=>window.__amt'); r['amt_after'] = on.evaluate('()=>window.battle.world.cloudAmt()')
    on.screenshot(path='/tmp/sc_on.png')
    r['tick_on'] = on.evaluate('()=>window.battle.world.cloudTick(10)')   # idle=0 → 不要求重画
    on.evaluate('()=>{window.battle.world.setCloud(false);window.battle.mark()}'); on.wait_for_timeout(1200)
    r['off_calls'] = on.evaluate('()=>window.__amt.slice(-1)'); r['tick_off'] = on.evaluate('()=>window.battle.world.cloudTick(10)')
    on.screenshot(path='/tmp/sc_off_toggle.png'); on.close()
    off = page('&idle=0&cloud=0'); off.evaluate('()=>window.battle.mark()'); off.wait_for_timeout(1200); off.screenshot(path='/tmp/sc_off.png'); off.close()
    r['luma'] = [round(luma(f'/tmp/sc_{n}.png'), 2) for n in ('on', 'off_toggle', 'off')]
    # 2) 待机动画开着：时钟会走
    pg = page(''); t0 = pg.evaluate('()=>window.battle.world.cloudTime()'); pg.wait_for_timeout(3500); t1 = pg.evaluate('()=>window.battle.world.cloudTime()'); r['clock'] = [round(t0, 2), round(t1, 2)]; pg.close()
    print(json.dumps(r, ensure_ascii=False))
    A = r['amt_calls']
    assert A and max(A) > 0.05 and A[-1] > 0.05, ('主画面 render 时强度应 > 0', A[-5:])
    assert r['amt_after'] == 0, ('主画面画完后强度应回到 0（转台 / 详细面板才不会有云影）', r['amt_after'])
    assert r['off_calls'] == [0] and r['tick_off'] is False, ('关掉后强度 0、时钟不要求重画', r['off_calls'], r['tick_off'])
    on_l, off_t, off_q = r['luma']
    assert on_l < off_q - 0.8 and on_l < off_t - 0.8, ('开着云影时画面应明显更暗（至少 0.8 / 255）', r['luma'])
    assert abs(off_t - off_q) < 0.5, ('运行中关掉 ≈ 启动时就关掉', r['luma'])
    assert on_l > off_q * 0.8, ('云影不能把画面压得太暗', r['luma'])
    assert r['clock'][1] > r['clock'][0] + 0.5, ('待机动画开着时云影时钟应该在走', r['clock'])
    assert not errs, errs
    print('云影冒烟测试通过 errors:', errs); b.close()
