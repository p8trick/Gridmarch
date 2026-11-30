# 战车炮口冒烟测试（1.23）：蓝军坦克摆到红军单位邻格并故意背对它 → 选中、原地点攻击、点红格 → 打完：
# 目标没死 = 炮塔继续朝着敌人（不回正）；目标被打死 = 炮塔缓缓回正。同 smoke-attack.py：Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台。
import math
from playwright.sync_api import sync_playwright
def run(pg, kill):
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0')
    pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(800)
    scr = lambda ex, ey: pg.evaluate('''([ex,ey])=>{const B=window.battle,[cx,cz]=B.toWorld([ex,ey]),v=new B.THREE.Vector3(cx*2,B.world.surfaceY(cx,cz),cz*2).project(B.cam.cam);
        const cv=document.querySelector("#battle canvas").getBoundingClientRect();return [cv.left+(v.x+1)/2*cv.width, cv.top+(1-v.y)/2*cv.height]}''', [ex, ey])
    def center(ex, ey):
        pg.evaluate("([ex,ey])=>{const B=window.battle,[cx,cz]=B.toWorld([ex,ey]);B.cam.target.x=cx*2;B.cam.target.z=cz*2;B.mark()}", [ex, ey]); pg.wait_for_timeout(900)
    def tap(ex, ey): center(ex, ey); xy = scr(ex, ey); pg.mouse.click(xy[0], xy[1]); pg.wait_for_timeout(300)
    sc = pg.evaluate('''async()=>{const B=window.battle,g=B.game,D=await import('/src/rules/data.js');
        let fx=null;for(const k in g.owners){const [x,y]=k.split(',').map(Number);if(g.owners[k]===0&&g.terrain[y][x]==='factory'&&!g.units.some(u=>u.x===x&&u.y===y)&&!fx)fx=[x,y]}
        g.funds[0]=99999; const r=B.produce('tank',fx[0],fx[1]); if(!r.ok) return {err:r.err}; const a=r.unit; a.moved=a.acted=false;
        for(const d of g.units.filter(o=>o.owner===1)){for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){const x=d.x+dx,y=d.y+dy,t=g.terrain[y]&&g.terrain[y][x];
          if(!t||D.TERRAINS[t].cost.tread==null||g.units.some(o=>o.x===x&&o.y===y))continue;
          a.x=x;a.y=y;const w=B.world.unitById(a.id);B.world.placeAt(w,B.toWorld([x,y]));w.yaw=Math.atan2(-dx,-dy)-1.0;B.world.placeAt(w,B.toWorld([x,y]));w.yaw=Math.atan2(-dx,-dy)-1.0;B.syncActed();d.hp=100;return {a:a.id,ax:x,ay:y,d:d.id,dx:d.x,dy:d.y}}}return null}''')
    assert sc and 'err' not in sc, sc
    if kill: pg.evaluate('([id])=>{window.battle.game.units.find(o=>o.id===id).hp=3}', [sc['d']])
    yaw = lambda: pg.evaluate('([id])=>window.battle.world.unitById(id).model._aim.yaw', [sc['a']])
    st = lambda: pg.evaluate('()=>window.battle.state()')
    tap(sc['ax'], sc['ay']); assert st()['sel'] == sc['a'], st()
    tap(sc['ax'], sc['ay']); assert pg.is_visible('#abar [data-act=attack]'), '原地应有攻击'
    pg.click('#abar [data-act=attack]'); pg.wait_for_timeout(300); tap(sc['dx'], sc['dy'])
    pg.wait_for_function('()=>window.battle.world.units.every(o=>!o.path&&!o.atk&&!o.dying&&!(o.fireQ>0)&&!(o.model&&o.model.fireState&&o.model.fireState().active))', timeout=120000); pg.wait_for_timeout(300)
    y0 = yaw(); alive = pg.evaluate('([id])=>window.battle.game.units.some(o=>o.id===id)', [sc['d']])
    if kill:
        assert not alive, '目标应被打掉'
        pg.wait_for_function('([id])=>Math.abs(window.battle.world.unitById(id).model._aim.yaw)<1', arg=[sc['a']], timeout=60000, polling=200)
        print('歼灭 → 炮塔回正', round(y0, 1), '→', round(yaw(), 1))
    else:
        assert alive and abs(y0) > 20, ('没打死时炮塔应朝着敌人', y0, alive)
        pg.wait_for_timeout(2500); y1 = yaw(); assert abs(y1 - y0) < 1, ('没打死不应回正', y0, y1)
        print('没歼灭 → 炮塔保持朝向', round(y0, 1), round(y1, 1))
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    errs = []
    for kill in (False, True):
        pg = b.new_page(viewport={'width':874,'height':402}); pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
        run(pg, kill); pg.close()
    assert not errs, errs
    print('战车炮口冒烟测试通过', 'errors:', errs); b.close()
