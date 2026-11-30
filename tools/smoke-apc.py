# 运输车装载 / 卸载冒烟测试（1.20；同 smoke-join.py：需要 Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台）：
# 点身边的运输车格 → 步兵不动、浮条只有「装载」（点别处取消）→ 点装载：步兵走过去、车门动画、步兵模型消失、车上载员 = 该步兵（引擎 cargo）；
# 再选中运输车原地待命位 → 浮条有「卸载」→ 点卸载 → 相邻格变蓝 → 点蓝格：步兵从车里走出来站到那一格，两边都变成已行动；
# 出错直接 assert。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(800)
    info = pg.evaluate('''()=>{const B=window.battle,g=B.game,a=g.units.find(u=>u.owner===0&&u.type==='inf');
      let fx=null;for(const k in g.owners){const [x,y]=k.split(',').map(Number);if(g.owners[k]===0&&g.terrain[y][x]==='factory'&&!g.units.some(u=>u.x===x&&u.y===y)&&!fx)fx=[x,y]}
      g.funds[0]=9999; const r=B.produce('apc',fx[0],fx[1]); if(!r.ok) return {err:r.err};
      const used=new Set(g.units.map(u=>u.x+','+u.y)); let cell=null;
      for(let d=1;d<=2&&!cell;d++)for(let dx=-d;dx<=d&&!cell;dx++)for(let dy=-d;dy<=d&&!cell;dy++){if(Math.abs(dx)+Math.abs(dy)!==d)continue;const x=a.x+dx,y=a.y+dy;if(['plain','road'].includes(g.terrain[y]?.[x])&&!used.has(x+','+y))cell=[x,y]}
      const u=r.unit; u.x=cell[0];u.y=cell[1];u.moved=u.acted=false; B.world.placeAt(B.world.unitById(u.id),B.toWorld(cell)); B.syncActed(); B.hud();
      return {a:[a.id,a.x,a.y],apc:[u.id,u.x,u.y],n:g.units.length}}''')
    assert 'err' not in info, info
    def scr(c):
        pg.evaluate('([x,y])=>{const B=window.battle,w=B.toWorld([x,y]);B.cam.target.x=w[0]*2;B.cam.target.z=w[1]*2;B.mark()}', c); pg.wait_for_timeout(500)
        return pg.evaluate('([x,y])=>{const B=window.battle,c=B.toWorld([x,y]),v=new B.THREE.Vector3(c[0]*2,B.world.surfaceY(c[0],c[1]),c[1]*2).project(B.cam.cam);return [(v.x+1)/2*874,(1-v.y)/2*402]}', c)
    def tap(c): pg.mouse.click(*scr(c)); pg.wait_for_timeout(400)
    wait_bar = lambda: pg.wait_for_function('()=>!document.querySelector("#abar").hidden', timeout=90000, polling=100)
    idle = lambda: pg.wait_for_function('()=>!window.battle.world.busy()', timeout=60000, polling=100)
    vis = lambda: pg.evaluate('''()=>{const bar=document.querySelector('#abar');const o={};for(const a of ['join','load','unload','capture','attack','wait'])o[a]=!bar.querySelector('[data-act='+a+']').hidden;return o}''')
    # ① 点运输车格：步兵不先走过去，浮条里直接只有「装载」；点别处 = 取消回到选中
    tap(info['a'][1:]); tap(info['apc'][1:]); wait_bar()
    assert vis() == {'join': False, 'load': True, 'unload': False, 'capture': False, 'attack': False, 'wait': False}, ('点车格后浮条只应有「装载」', vis())
    s = pg.evaluate('([a])=>{const g=window.battle.game,A=g.units.find(u=>u.id===a[0]);return {x:A.x,y:A.y,m:A.moved,n:g.units.length}}', [info['a']])
    assert (s['x'], s['y'], s['m'], s['n']) == (info['a'][1], info['a'][2], False, info['n']), ('弹菜单时步兵还没动', s)
    pg.mouse.click(60, 340); pg.wait_for_timeout(600); idle()
    assert pg.evaluate('()=>window.battle.state().sel') == info['a'][0] and pg.evaluate('()=>document.querySelector("#abar").hidden'), '取消后回到选中、浮条收起'
    # ② 真装载：点装载 → 走过去、开门、进车
    tap(info['apc'][1:]); wait_bar(); pg.click('[data-act=load]'); pg.wait_for_timeout(300); idle(); pg.wait_for_timeout(300); idle()
    r = pg.evaluate('([a,c])=>{const B=window.battle,g=B.game,apc=g.units.find(u=>u.id===c[0]);return {cargo:apc.cargo&&apc.cargo.id,gone:!g.units.some(u=>u.id===a[0])&&!B.world.unitById(a[0]),n:g.units.length}}', [info['a'], info['apc']])
    assert r['cargo'] == info['a'][0] and r['gone'] and r['n'] == info['n'] - 1, ('装载后：载员 = 该步兵，且画面里拿掉', r)
    # ③ 选中运输车，原地不动 → 浮条有「卸载」→ 点格卸载
    tap(info['apc'][1:]); tap(info['apc'][1:]); wait_bar()
    v = vis(); assert v['unload'] and v['wait'] and not v['load'], ('载人的车浮条应有「卸载」「待命」', v)
    pg.click('[data-act=unload]'); pg.wait_for_timeout(300)
    assert pg.evaluate('()=>window.battle.state().unloading'), '应进入卸载选格'
    cells = pg.evaluate('([c])=>{const g=window.battle.game;return [[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>[c[1]+dx,c[2]+dy]).filter(([x,y])=>["plain","road","forest","mountain","desert","swamp","shoal","bridge"].includes(g.terrain[y]?.[x])&&!g.units.some(u=>u.x===x&&u.y===y))}', [info['apc']])
    assert cells, '应有可卸格'; tgt = cells[0]
    tap(tgt); idle(); pg.wait_for_timeout(500); idle()
    r = pg.evaluate('([a,c,t])=>{const B=window.battle,g=B.game,apc=g.units.find(u=>u.id===c[0]),A=g.units.find(u=>u.id===a[0]);return {cargoLeft:!!apc.cargo,apcActed:apc.acted,ax:A&&A.x,ay:A&&A.y,aActed:A&&A.acted,w:!!B.world.unitById(a[0]),n:g.units.length}}', [info['a'], info['apc'], tgt])
    assert (not r['cargoLeft']) and r['apcActed'] and r['aActed'] and r['w'] and (r['ax'], r['ay']) == tuple(tgt) and r['n'] == info['n'], ('卸载后：步兵站到所选格、两边都已行动、画面里有步兵', r)
    assert not errs, errs
    print('运输车冒烟测试通过', 'errors:', errs); b.close()
