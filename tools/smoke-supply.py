# 补给冒烟测试（1.25；同 smoke-attack.py：Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台）：
# ① 运输车选中 → 浮条出现「补给」（旁边没人缺补给时不出现）→ 点它：相邻友军弹药燃料补满、运输车变已行动、头顶飘「补给」；
# ② 回合开始自动补给：弹药清零的友军停在运输车旁，结束两次回合（红军回合过去、又轮回蓝军）→ 弹药自动补满，没有报错。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(800)
    scr = lambda ex, ey: pg.evaluate('''([ex,ey])=>{const B=window.battle,[cx,cz]=B.toWorld([ex,ey]),v=new B.THREE.Vector3(cx*2,B.world.surfaceY(cx,cz),cz*2).project(B.cam.cam);
        const cv=document.querySelector("#battle canvas").getBoundingClientRect();return [cv.left+(v.x+1)/2*cv.width, cv.top+(1-v.y)/2*cv.height]}''', [ex, ey])
    def center(ex, ey):
        pg.evaluate("([ex,ey])=>{const B=window.battle,[cx,cz]=B.toWorld([ex,ey]);B.cam.target.x=cx*2;B.cam.target.z=cz*2;B.mark()}", [ex, ey]); pg.wait_for_timeout(700)
    def tap(ex, ey): center(ex, ey); xy = scr(ex, ey); pg.mouse.click(xy[0], xy[1]); pg.wait_for_timeout(300)
    def openbar(u):
        for _ in range(4):
            tap(u['x'], u['y']); pg.wait_for_timeout(200)
            if pg.evaluate('([id])=>window.battle.state().acting===id', [u['id']]): break
        pg.wait_for_timeout(300)
    sc = pg.evaluate('''()=>{const B=window.battle,g=B.game;
        let fx=null;for(const k in g.owners){const [x,y]=k.split(',').map(Number);if(g.owners[k]===0&&g.terrain[y][x]==='factory'&&!g.units.some(u=>u.x===x&&u.y===y)&&!fx)fx=[x,y]}
        g.funds[0]=99999;const free=(x,y)=>['plain','road'].includes(g.terrain[y]?.[x])&&!g.units.some(u=>u.x===x&&u.y===y);
        let cell=null;for(let ry=-4;ry<=4&&!cell;ry++)for(let rx=-4;rx<=4&&!cell;rx++){const x=fx[0]+rx,y=fx[1]+ry;if(free(x,y)&&free(x+1,y)&&(rx||ry))cell=[x,y]}
        const mk=(typ,c)=>{g.built.clear();const r=B.produce(typ,fx[0],fx[1]);const u=r.unit;u.x=c[0];u.y=c[1];u.moved=u.acted=false;B.world.placeAt(B.world.unitById(u.id),B.toWorld(c));return u};
        const apc=mk('apc',cell),tank=mk('tank',[cell[0]+1,cell[1]]);tank.ammo=0;tank.fuel=5;B.syncActed();B.hud();
        return {apc:{id:apc.id,x:apc.x,y:apc.y},tank:tank.id}}''')
    vis = lambda: pg.evaluate("()=>!document.querySelector('#abar [data-act=supply]').hidden && !document.querySelector('#abar').hidden")
    openbar(sc['apc']); assert vis(), '旁边有缺弹药的友军 → 应出现「补给」'
    pg.click('#abar [data-act=supply]'); pg.wait_for_timeout(500)
    r = pg.evaluate('([a,t])=>{const g=window.battle.game,A=g.units.find(u=>u.id===a),T=g.units.find(u=>u.id===t);return {apcActed:A.acted,ammo:T.ammo,fuel:T.fuel,pop:document.querySelectorAll(".dmg.heal").length}}', [sc['apc']['id'], sc['tank']])
    assert r['apcActed'] and r['ammo'] > 0 and r['fuel'] > 5 and r['pop'] >= 1, ('手动补给后：坦克补满、运输车行动结束、飘字', r)
    # ② 自动补给
    pg.evaluate('([a,t])=>{const g=window.battle.game;g.units.find(u=>u.id===t).ammo=0;g.units.find(u=>u.id===a).acted=false;window.battle.syncActed()}', [sc['apc']['id'], sc['tank']])
    def endturn():
        pg.wait_for_function('()=>!window.battle.world.busy()', timeout=60000, polling=100); pg.wait_for_timeout(2500)
        pg.click('#hudL'); pg.wait_for_timeout(300); pg.click('.endp .sbtn.gold'); pg.wait_for_timeout(2500)
    endturn(); endturn(); pg.wait_for_timeout(3000)
    a = pg.evaluate('([t])=>({ammo:window.battle.game.units.find(u=>u.id===t).ammo,turn:window.battle.game.turn})', [sc['tank']])
    assert a['turn'] == 0 and a['ammo'] > 0, ('回合开始自动补给', a)
    assert not errs, errs
    print('补给冒烟测试通过', 'errors:', errs); b.close()
