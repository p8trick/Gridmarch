"""1.80 回合天气冒烟（要先起静态服务 python3 -m http.server 8099）：
① &wx=snow / rain / clear 锁死整局：状态条带「雪 / 雨」、雨雪画面跟着规则、雪天步兵移动范围缩到 2 格、雨天侦察车离开公路少 1 点；
② 随机天气（seed=3：第 3 天下雨、第 4 天晴）：真点结束回合 → 第 3 天开始弹提示 + 画面下雨 + 状态条带「雨」→ 两方都结束进第 4 天 → 画面恢复晴；
③ 画质里关掉「雨雪画面特效」只关画面，规则不变。"""
import sys
from playwright.sync_api import sync_playwright
BASE = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8099'
def open_pg(b, qs, init=None):
    ctx = b.new_context(viewport={'width': 800, 'height': 480})
    if init: ctx.add_init_script(init)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto(f'{BASE}/index.html?go=battle&units=1&idle=0&weather=off&{qs}')
    pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=90000); pg.wait_for_timeout(600)
    return pg, errs
JS_REACH = '''async(type)=>{const E=await import('/src/rules/engine.js');const g=window.battle.game;const u=g.units.find(o=>o.owner===0&&o.type===type);if(!u)return null;
  const r=E.reachable(g,u);return Math.max(...[...r.keys()].map(k=>{const [x,y]=k.split(',').map(Number);return Math.abs(x-u.x)+Math.abs(y-u.y)}))}'''
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    # ① 固定天气
    out = {}
    for kind in ['clear', 'snow', 'rain']:
        pg, errs = open_pg(b, f'seed=7&wx={kind}')
        out[kind] = pg.evaluate('()=>({hud:document.querySelector("#hDay").textContent,fx:window.battle.precipMode()})')
        out[kind]['inf'] = pg.evaluate(JS_REACH, 'inf'); out[kind]['tank'] = pg.evaluate(JS_REACH, 'tank')
        assert not errs, (kind, errs); pg.close()
    print(out)
    assert out['clear']['fx'] == 'off' and '雪' not in out['clear']['hud'] and '雨' not in out['clear']['hud'], out['clear']
    assert out['snow']['fx'] == 'snow' and '雪' in out['snow']['hud'], out['snow']
    assert out['rain']['fx'] == 'rain' and '雨' in out['rain']['hud'], out['rain']
    assert out['snow']['inf'] == out['clear']['inf'] - 1 and out['snow']['tank'] == out['clear']['tank'] - 1, ('雪天步兵 / 轻坦移动范围应各少 1 格', out)
    assert out['rain']['inf'] == out['clear']['inf'] and out['rain']['tank'] == out['clear']['tank'], ('雨天步兵 / 履带不受影响', out)
    # ② 随机天气：seed=3 第 3 天雨、第 4 天晴；真点结束回合
    pg, errs = open_pg(b, 'seed=3&wx=random')
    def end_turn():
        d0 = pg.evaluate('()=>[window.battle.game.day,window.battle.game.turn]')
        pg.click('#hudL'); pg.wait_for_selector('.endp .sbtn.gold', state='visible', timeout=5000); pg.click('.endp .sbtn.gold')
        pg.wait_for_function('d0=>{const g=window.battle.game;return g.day!==d0[0]||g.turn!==d0[1]}', arg=d0, timeout=20000); pg.wait_for_timeout(3800)
    for _ in range(4): end_turn()   # 1蓝 1红 2蓝 2红 → 第 3 天蓝方开始
    st = pg.evaluate('()=>({day:window.battle.game.day,turn:window.battle.game.turn,hud:document.querySelector("#hDay").textContent,fx:window.battle.precipMode(),toast:(document.querySelector("#gmToast")||{}).textContent||""})')
    print(st)
    assert st['day'] == 3 and st['fx'] == 'rain' and '雨' in st['hud'], st
    for _ in range(2): end_turn()   # 3蓝 3红 → 第 4 天
    st = pg.evaluate('()=>({day:window.battle.game.day,hud:document.querySelector("#hDay").textContent,fx:window.battle.precipMode()})')
    print(st)
    assert st['day'] == 4 and st['fx'] == 'off' and '雨' not in st['hud'], ('恶劣天气后的第二天应晴、画面恢复', st)
    assert not errs, errs; pg.close()
    # ③ 关画面特效：规则不变
    pg, errs = open_pg(b, 'seed=7&wx=snow', 'localStorage.setItem("gridmarch.precipFx","0")')
    r = pg.evaluate('()=>({fx:window.battle.precipMode(),hud:document.querySelector("#hDay").textContent})'); r['inf'] = pg.evaluate(JS_REACH, 'inf')
    print(r)
    assert r['fx'] == 'off' and '雪' in r['hud'] and r['inf'] == out['snow']['inf'], ('关特效只关画面，规则照算', r)
    assert not errs, errs; b.close()
print('回合天气冒烟通过')
