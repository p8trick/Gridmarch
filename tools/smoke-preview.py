# 范围预览冒烟（1.12，取代旧的 smoke-range）：真点按棋盘 + 真按住详细面板里的「移动范围 / 攻击范围」键。
# 1) 选中自己的自行火炮：蓝格在，面板只有「攻击范围」键（移动范围已经显示）；按住 = 只剩射程环格子（2~3 格，盲区不在），松手 = 蓝格回来；全程没有自动画的轮廓。
# 2) 点已行动的己方坦克：只有「移动范围」键（坦克是直射，没有攻击范围键）；按住出格子，松手清空。
# 3) 点敌方单位：同样有键，按住出格子，松手清空。
# 需要 Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0')
    pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=90000); pg.wait_for_timeout(800)
    setup = pg.evaluate('''()=>{const B=window.battle,g=B.game;g.funds[0]=99999;let f=null;for(let y=0;y<g.terrain.length&&!f;y++)for(let x=0;x<g.terrain[y].length;x++)if(g.terrain[y][x]==="factory"&&g.owners[x+","+y]===0&&!g.units.some(u=>u.x===x&&u.y===y)){f=[x,y];break}
        B.produce("arty",f[0],f[1]);const a=g.units.find(u=>u.type==="arty");a.acted=false;a.moved=false;
        const tank=g.units.find(u=>u.type==="tank"&&u.owner===0&&u!==a);tank.acted=true;const foe=g.units.find(u=>u.owner===1);
        return {a:a.id,tank:tank.id,foe:foe.id}}''')
    def tap(id):
        xy = pg.evaluate('''(id)=>{const B=window.battle,u=B.game.units.find(o=>o.id===id),w=B.toWorld([u.x,u.y]);B.cam.panTo(w[0]*2,w[1]*2,.01);return [w[0]*2,w[1]*2]}''', id)
        pg.wait_for_timeout(500)
        sx, sy = pg.evaluate('''([x,z])=>{const B=window.battle,T=B.THREE,v=new T.Vector3(x,0.5,z).project(B.cam.cam);return [(v.x+1)/2*innerWidth,(1-v.y)/2*innerHeight]}''', xy)
        pg.mouse.click(sx, sy); pg.wait_for_timeout(400)
    def fills(): return pg.evaluate('window.battle.world.hlCount("tileFill")')
    def btn(k): return pg.evaluate('''(k)=>{const e=document.querySelector("#dBtns [data-k="+k+"]");const r=e.getBoundingClientRect();return {vis:!e.hidden&&!document.getElementById("dBtns").hidden&&r.width>0,x:r.x+r.width/2,y:r.y+r.height/2}}''', k)
    def hold(k):
        q = btn(k); assert q['vis'], ('键应该可见', k, q); pg.mouse.move(q['x'], q['y']); pg.mouse.down(); pg.wait_for_timeout(300); n = fills(); return n
    def release(): pg.mouse.up(); pg.wait_for_timeout(300)
    # 1) 自己的自行火炮
    tap(setup['a']); st = pg.evaluate('window.battle.state()'); assert st['sel'] == setup['a'], st
    blue = fills(); assert blue > 3, blue
    assert not btn('move')['vis'] and btn('atk')['vis'], ('选中的单位只给攻击范围键', btn('move'), btn('atk'))
    exp = pg.evaluate('''(id)=>{const g=window.battle.game,u=g.units.find(o=>o.id===id);let n=0;for(let dy=-3;dy<=3;dy++)for(let dx=-3;dx<=3;dx++){const d=Math.abs(dx)+Math.abs(dy);if(d<2||d>3)continue;if(g.terrain[u.y+dy]&&g.terrain[u.y+dy][u.x+dx]!==undefined)n++}return n}''', setup['a'])
    n = hold('atk'); assert n == exp, ('攻击范围格数 = 射程环', n, exp)
    release(); assert fills() == blue, ('松手后蓝格回来', fills(), blue)
    # 2) 已行动的己方坦克
    pg.mouse.click(2, 2); pg.wait_for_timeout(200)
    tap(setup['tank']); assert pg.evaluate('window.battle.state()')['sel'] is None
    assert btn('move')['vis'] and not btn('atk')['vis'], ('坦克只有移动范围键', btn('move'), btn('atk'))
    assert fills() == 0; n = hold('move'); assert n > 3, n
    release(); assert fills() == 0, fills()
    # 3) 敌方单位
    pg.mouse.click(2, 2); pg.wait_for_timeout(200)
    tap(setup['foe']); assert btn('move')['vis'], btn('move')
    n = hold('move'); assert n > 0, n
    release(); assert fills() == 0, fills()
    assert not errs, errs
    print('PASS smoke-preview', {'blue': blue, 'ring': exp})
    b.close()
