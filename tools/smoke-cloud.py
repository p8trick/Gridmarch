# 云影天气冒烟（1.45 起，1.46 重写）：着色器无报错；强度只在主画面那一次 render 里 > 0；测试档必现且明显；关 / 晴不额外重画；自然档按种子给出指定天气；
# 菜单三档循环（自然 → 测试 → 关）；与「待机动画」无关（idle=0 时带 &weather= 照样走）
from playwright.sync_api import sync_playwright
from PIL import Image
import json
URL = 'http://localhost:8099/index.html?go=battle&seed=1&units=1&idle=0'
def luma(path):   # 取亮度中位数（比平均更能反映「大片云影」；1.46 的平均亮度只低 4% 时真机上完全看不出来）
    im = Image.open(path).convert('L').crop((60, 60, 820, 380)); px = sorted(im.get_flattened_data() if hasattr(im, 'get_flattened_data') else im.getdata()); return px[len(px) // 2]
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    errs = []
    def page(q):
        pg = b.new_page(viewport={'width':874,'height':402})
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append(m.text[:200]) if (m.type == 'error' or 'Shader' in m.text or 'WebGLProgram' in m.text) else None)
        pg.goto(URL + q); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1500)
        pg.mouse.move(437, 200)
        for _ in range(12):
            if pg.evaluate('()=>window.battle.cam.cells') >= 8.6: break
            pg.mouse.wheel(0, 150); pg.wait_for_timeout(400)
        pg.wait_for_timeout(1000); return pg
    HOOK = '''()=>{const B=window.battle,r=B.renderer,o=r.render.bind(r);window.__amt=[];window.__vis=[];r.render=function(s,c){window.__amt.push(+B.world.cloudAmt().toFixed(4));const g=s.getObjectByName&&s.getObjectByName("light_shafts");window.__vis.push(g?g.visible:null);return o(s,c)}}'''
    ADV = '()=>{const w=window.battle.world;for(let t=0;t<=90;t+=.1)w.cloudTick(t);window.battle.mark()}'   # 0.1 秒一步（真实游戏约 0.033 秒一步），光束才有足够的生成机会
    r = {}
    # 1) 测试档
    pg = page('&weather=test'); pg.evaluate(HOOK); pg.evaluate(ADV); pg.wait_for_timeout(3500)
    r['test_info'] = pg.evaluate('()=>window.battle.world.cloudInfo()'); r['test_amts'] = pg.evaluate('()=>window.__amt'); r['test_after'] = pg.evaluate('()=>window.battle.world.cloudAmt()')
    r['test_shafts'] = pg.evaluate('()=>window.battle.world.shaftInfo()'); r['test_vis'] = pg.evaluate('()=>window.__vis'); r['shafts_after'] = pg.evaluate('()=>window.battle.world.scene.getObjectByName("light_shafts").visible')
    pg.screenshot(path='/tmp/sc_test.png'); pg.close()
    # 2) 关
    pg = page('&weather=off'); pg.evaluate(HOOK); pg.wait_for_timeout(3000); r['off_amts'] = pg.evaluate('()=>window.__amt'); pg.evaluate('()=>window.battle.mark()'); pg.wait_for_timeout(1200); pg.screenshot(path='/tmp/sc_off.png'); pg.close()
    # 3) 晴（强制）：master 0，不额外重画
    pg = page('&weather=clear&wseed=11'); pg.evaluate(HOOK); pg.evaluate(ADV); pg.wait_for_timeout(3000)
    r['clear_info'] = pg.evaluate('()=>window.battle.world.cloudInfo()'); r['clear_amts'] = pg.evaluate('()=>window.__amt'); r['clear_shafts'] = pg.evaluate('()=>window.battle.world.shaftInfo()'); pg.close()
    # 4) 自然档·阴（强制种类）：天气 / 亮度
    pg = page('&weather=overcast&wseed=11'); pg.evaluate(ADV); pg.wait_for_timeout(1500); r['ov_info'] = pg.evaluate('()=>window.battle.world.cloudInfo()'); pg.screenshot(path='/tmp/sc_ov.png')
    # 5) 菜单三档循环：自然 → 测试 → 关 → 自然
    seq = []
    for _ in range(4):
        seq.append(pg.evaluate('()=>[document.getElementById("pCloudSt").textContent, window.battle.world.cloudInfo().mode, localStorage.getItem("gridmarch.cloud")]'))
        pg.evaluate('()=>document.querySelector("[data-act=cloud]").click()'); pg.wait_for_timeout(300)
    r['menu'] = seq; pg.close()
    r['luma'] = {n: round(luma(f'/tmp/sc_{n}.png'), 2) for n in ('test', 'off', 'ov')}
    print(json.dumps(r, ensure_ascii=False))
    T = r['test_amts']
    assert r['test_info']['mode'] == 'test' and r['test_info']['cov'] == .5 and r['test_info']['master'] == 1, ('测试档', r['test_info'])
    assert T and max(T) > .3 and T[-1] > .3, ('测试档主画面 render 时强度应 > 0', T[-5:])
    assert len(T) >= 3, ('测试档应持续重画（与待机动画无关）', len(T))
    assert r['test_after'] == 0, ('主画面画完后强度应回到 0（转台 / 详细面板才不会有云影）', r['test_after'])
    assert all(a == 0 for a in r['off_amts']) and len(r['off_amts']) <= 5 and len(r['off_amts']) < len(T), ('关档强度 0、不该有云影带来的额外重画（缩放缓动 / 悬停本来就有几次）', r['off_amts'], len(T))
    assert r['clear_info']['master'] == 0 and all(a == 0 for a in r['clear_amts']) and len(r['clear_amts']) <= 5 and len(r['clear_amts']) < len(T), ('晴天不该重画、强度 0', r['clear_info'], r['clear_amts'], len(T))
    assert r['test_shafts']['live'] >= 2, ('测试档应有云缝光束', r['test_shafts'])
    assert any(v is True for v in r['test_vis']) and r['shafts_after'] is False, ('光束只在主画面 render 时显示、渲完隐藏（转台 / 详细面板才没有）', r['test_vis'][-4:], r['shafts_after'])
    assert r['clear_shafts']['count'] == 0, ('晴天不该有光束', r['clear_shafts'])
    assert r['ov_info']['kind'] == 'overcast' and r['ov_info']['mode'] == 'natural', ('阴', r['ov_info'])
    L = r['luma']
    assert L['test'] < L['off'] * .88, ('测试档亮度中位数应比关掉低至少 12%', L)
    assert L['ov'] < L['off'] * .86, ('阴天亮度中位数应比关掉低至少 14%', L)
    assert L['test'] > L['off'] * .55, ('云影不能把画面压得太暗', L)
    m = r['menu']
    assert [x[1] for x in m] == ['natural', 'test', 'off', 'natural'] and [x[2] for x in m][1:] == ['2', '0', '1'], ('菜单应按 自然 → 测试 → 关 → 自然 循环', m)
    assert not errs, errs
    print('云影天气冒烟测试通过 errors:', errs); b.close()
