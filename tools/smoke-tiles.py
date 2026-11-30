# 底色 / 预估面板冒烟（1.14）：
# 1) 移动范围底色铺到被单位占着的格子（友军 / 敌军都算），但这些格子不是落点（reach 不含）；点自己范围里的友军单位 = 重新选它。
# 2) 山 / 河 / 浅滩 / 海 / 沙 / 沼泽格的底色：整格铺满（不是缩小的一块）、关深度测试（不被地形盖住）。
# 3) 选目标时点伤害预估面板 = 攻击这个目标。
# 需要 Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0')
    pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=90000); pg.wait_for_timeout(800)
    # 2) 各种粗糙地形的底色
    r = pg.evaluate('''()=>{const B=window.battle,W=B.world,g=B.game;const kinds={};const T=g.terrain;
        const cells=[];for(let y=0;y<T.length;y++)for(let x=0;x<T[y].length;x++){const w=B.toWorld([x,y]);const wt=W.water.typeAt(w[0],w[1]);const k=T[y][x]==="mountain"?"mountain":wt||T[y][x];if(["mountain","river","shoal","sea","swamp","desert"].includes(k)&&(kinds[k]=(kinds[k]||0)+1)<=3)cells.push(w)}
        W.showPreview(cells,null,"move");const hl=W.scene.children.find(o=>o.children&&o.children.some(c=>c.name==="tileFill"));
        const fills=hl.children.filter(c=>c.name==="tileFill");return {kinds,n:cells.length,fills:fills.length,noDepth:fills.filter(f=>f.material.depthTest===false).length,sizes:[...new Set(fills.map(f=>f.geometry.parameters.width))]}}''')
    assert r['fills'] == r['n'] and r['noDepth'] > 0 and r['sizes'] == [1.84], ('粗糙地形底色', r)
    pg.screenshot(path='/tmp/tiles.png'); pg.evaluate('window.battle.world.clearRange()')
    # 1) 占用格底色
    s = pg.evaluate('''()=>{const B=window.battle,g=B.game;const u=g.units.find(o=>o.owner===0&&o.type==="inf"&&!o.moved&&!o.acted);
        const mate=g.units.find(o=>o.owner===0&&o!==u);const foe=g.units.find(o=>o.owner===1);
        mate.x=u.x+1;mate.y=u.y;foe.x=u.x;foe.y=u.y+1;B.pick(u.id);
        const sel=B.world.units.find(o=>o.rangeCells);const has=(x,y)=>sel.rangeCells.some(c=>c[0]===B.toWorld([x,y])[0]&&c[1]===B.toWorld([x,y])[1]);
        return {mate:has(mate.x,mate.y),foe:has(foe.x,foe.y),id:u.id,mateId:mate.id}}''')
    assert s['mate'] and s['foe'], ('友军 / 敌军占着的格子应有底色', s)
    # 3) 点预估面板 = 攻击
    pg.evaluate('window.battle.world.clearRange()')
    a = pg.evaluate('''()=>{const B=window.battle,g=B.game;const t=g.units.find(o=>o.owner===0&&o.type==="tank");const foe=g.units.find(o=>o.owner===1);
        t.acted=false;t.moved=false;foe.x=t.x+1;foe.y=t.y;B.pick(t.id);B.cam.panTo(B.toWorld([t.x,t.y])[0]*2,B.toWorld([t.x,t.y])[1]*2,.01);return {t:t.id,f:foe.id,hp:foe.hp}}''')
    pg.wait_for_timeout(600)
    xy = pg.evaluate('''(id)=>{const B=window.battle,u=B.game.units.find(o=>o.id===id),w=B.toWorld([u.x,u.y]),v=new B.THREE.Vector3(w[0]*2,.5,w[1]*2).project(B.cam.cam);return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight]}''', a['t'])
    pg.mouse.click(*xy); pg.wait_for_timeout(300); pg.mouse.click(*xy); pg.wait_for_timeout(400)   # 选中 → 点自己脚下 = 原地待命条
    pg.click('#abar [data-act=attack]'); pg.wait_for_timeout(500)
    fc = pg.evaluate('document.querySelectorAll("#battle .fc, .fc").length'); assert fc >= 1, ('选目标应出预估面板', fc)
    pg.click('.fc'); pg.wait_for_timeout(2500)
    hp = pg.evaluate('(id)=>{const u=window.battle.game.units.find(o=>o.id===id);return u?u.hp:0}', a['f']); assert hp < a['hp'], ('点预估面板应攻击目标', hp, a['hp'])
    assert not errs, errs
    print('PASS smoke-tiles', r['kinds'], s)
    b.close()
