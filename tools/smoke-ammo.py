# 弹药耗尽提示冒烟测试（1.24；同 smoke-attack.py：Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台）：
# ① 火箭车（没有副武器）弹药 0、射程内有敌人 → 浮条里「攻击」变灰 + 小字「弹药耗尽」，点它弹提示、不进选目标；
# ② 坦克（有副武器）主炮弹药 0、邻格有敌人 → 「攻击」照常可点 + 小字「主炮弹药耗尽 · 改用副武器」；弹药补满后小字消失；
# ③ 详情卡片里弹药数字为 0 时标红（.zero）。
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
    mk = lambda typ, ammo, dx, dy: pg.evaluate('''([typ,ammo,dx,dy])=>{const B=window.battle,g=B.game;
        let fx=null;for(const k in g.owners){const [x,y]=k.split(',').map(Number);if(g.owners[k]===0&&g.terrain[y][x]==='factory'&&!g.units.some(u=>u.x===x&&u.y===y)&&!fx)fx=[x,y]}
        g.funds[0]=99999;g.built.clear();const r=B.produce(typ,fx[0],fx[1]);if(!r.ok)return {err:r.err};const a=r.unit;
        const free=(x,y)=>['plain','road'].includes(g.terrain[y]?.[x])&&!g.units.some(u=>u.x===x&&u.y===y);
        const red=g.units.find(u=>u.owner===1&&u.type==='inf');let cell=null;
        for(let ry=-3;ry<=3&&!cell;ry++)for(let rx=-3;rx<=3&&!cell;rx++){const x=fx[0]+rx,y=fx[1]+ry;if(free(x,y)&&free(x+dx,y+dy)&&(rx||ry))cell=[x,y]}
        a.x=cell[0];a.y=cell[1];a.moved=a.acted=false;a.ammo=ammo;B.world.placeAt(B.world.unitById(a.id),B.toWorld(cell));
        red.x=cell[0]+dx;red.y=cell[1]+dy;B.world.placeAt(B.world.unitById(red.id),B.toWorld([red.x,red.y]));B.syncActed();B.hud();return {id:a.id,x:cell[0],y:cell[1]}}''', [typ, ammo, dx, dy])
    info = lambda: pg.evaluate('''()=>{const bar=document.querySelector('#abar'),at=bar.querySelector('[data-act=attack]'),h=bar.querySelector('.ahint.m');
        return {bar:!bar.hidden,atk:!at.hidden,dis:at.classList.contains('dis'),hint:h.hidden?'':h.textContent,tg:window.battle.state().targeting}}''')
    def openbar(u):   # 点到浮条出现（前面可能还留着别的选中 / 浮条，第一下会被当成取消）
        for _ in range(4):
            tap(u['x'], u['y']); pg.wait_for_timeout(200)
            if pg.evaluate('([id])=>window.battle.state().acting===id', [u['id']]): break
        pg.wait_for_timeout(300)
    # ① 火箭车
    r = mk('rocket', 0, 3, 1); assert 'err' not in r, r
    openbar(r); s = info()
    assert s['bar'] and s['atk'] and s['dis'] and '弹药耗尽' in s['hint'], ('火箭车没弹药：攻击变灰 + 提示', s)
    pg.click('#abar [data-act=attack]'); pg.wait_for_timeout(300); assert not info()['tg'], '灰按钮不应进选目标'
    assert pg.evaluate('()=>!!document.querySelector(".toast,#toast,[class*=toast]")'), '点灰按钮应弹提示'
    pg.mouse.click(60, 340); pg.wait_for_timeout(500)
    # ② 坦克
    pg.evaluate('()=>{const B=window.battle;B.clearAct&&B.clearAct()}')
    t = mk('tank', 0, 1, 0); assert 'err' not in t, t
    openbar(t); s = info()
    assert s['bar'] and s['atk'] and not s['dis'] and '副武器' in s['hint'], ('坦克主炮空了：攻击照常 + 小字说明', s)
    pg.mouse.click(60, 340); pg.wait_for_timeout(500)
    pg.evaluate('([id])=>{window.battle.game.units.find(u=>u.id===id).ammo=9}', [t['id']])
    openbar(t); s = info()
    assert s['bar'] and s['atk'] and not s['dis'] and s['hint'] == '', ('有弹药时不加任何提示', s)
    # ③ 详情卡片弹药 0 标红
    pg.evaluate('([id])=>{window.battle.game.units.find(u=>u.id===id).ammo=0}', [t['id']]); pg.mouse.click(60, 340); pg.wait_for_timeout(400)
    tap(t['x'], t['y']); pg.wait_for_timeout(400)
    assert pg.evaluate('()=>!!document.querySelector("#battle #uCard .zero")'), '卡片里弹药 0 应标红'
    assert not errs, errs
    print('弹药提示冒烟测试通过', 'errors:', errs); b.close()
