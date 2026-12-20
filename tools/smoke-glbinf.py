# 新步兵模型（Blender 蒙皮，1.72）冒烟测试（需要 Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台）：
# 1) 默认：普通步兵用新模型（actor.glb），反坦克兵仍是旧实例批；&glb=0 时全是旧模型。
# 1b) 细节档：游戏的 0..3 档映射到新步兵 3 档（2、3 档都是 LOD2）；兵工厂 / 详细面板的步兵特写用新模型。
# 2) 蓝步兵打死红步兵：声音顺序 mg → hitl → poof；被打的单位走新阵亡动画后消失（单位列表里没了、actor 回了空闲池）；攻击者行动后变灰；全程无报错。
from playwright.sync_api import sync_playwright
URL = 'http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0'
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--autoplay-policy=no-user-gesture-required'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    ready = lambda: pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000)
    kinds = lambda: pg.evaluate('()=>window.battle.world.units.filter(u=>u.actors).map(u=>u.spec.type+":"+(u.actors[0].glb?"glb":"old"))')
    pg.goto(URL + '&glb=0'); ready(); k0 = kinds(); assert k0 and all(x.endswith(':old') for x in k0), ('glb=0 应全是旧模型', k0)
    pg.goto(URL); ready(); pg.wait_for_timeout(800); k1 = kinds()
    assert any(x.endswith(':glb') for x in k1), ('默认应有新模型步兵', k1)
    assert all(x.endswith(':glb') for x in k1 if x.startswith('at:')), ('1.81 起反坦克兵也是新模型', k1)
    lv = pg.evaluate('''()=>{const w=window.battle.world,a=w.units.find(u=>u.actors&&u.actors[0].glb).actors[0],r={};for(const L of [0,1,2,3]){w.setUnitLod(L);r[L]=a._meshes.map(m=>m.visible?1:0).join('')+'/'+a._rifles.map(m=>m.visible?1:0).join('')}w.setUnitLod(0);return r}''')
    assert lv == {'0': '100/100', '1': '010/010', '2': '001/001', '3': '001/001'}, ('新步兵只分 3 档：第 2、3 档（视距 >8 格）都用 LOD2', lv)
    sk = pg.evaluate('''()=>import('/src/battle/unit-models.js').then(m=>{let n=0;m.getUnitModel(window.battle.THREE,'inf','blue').holder.traverse(o=>{if(o.isSkinnedMesh)n++});return n})''')
    assert sk == 1, ('兵工厂 / 详细面板里的步兵应是新模型（带蒙皮）', sk)
    # 1.74：稍息——素材里有 idle_stand_alt；战场步兵待机时变体 / 相位 / 速度不全相同；特写（兵工厂 / 详细面板）播的是稍息而不是瞄准
    st = pg.evaluate('''()=>{const A=window.battle.world.units.filter(u=>u.actors&&u.actors[0].glb).flatMap(u=>u.actors).filter(a=>a.mode==='idle');
        return A.map(a=>[a.anim.cur._clip.name,+a.anim.cur.time.toFixed(2),+a.anim.cur.timeScale.toFixed(3)])}''')
    assert len(st) >= 3, ('待机中的新步兵太少，没法验同步', st)
    assert all(x[0] in ('idle_stand', 'idle_stand_alt', 'at_idle', 'at_idle_alt') for x in st), ('待机应播稍息片段（1.81 起反坦克兵是 at_idle*）', st)
    assert len({x[1] for x in st}) >= max(2, len(st) // 2) and len({x[2] for x in st}) >= 2, ('同屏步兵的稍息相位 / 速度不该一样', st)
    pv = pg.evaluate('''()=>import('/src/battle/unit-models.js').then(m=>{const h=m.getUnitModel(window.battle.THREE,'inf','blue').holder;let sm=null;h.traverse(o=>{if(o.isSkinnedMesh)sm=o});return !!sm})''')
    assert pv, '特写应是蒙皮步兵'
    # 1.75：单位走到 / 离开山格，驻扎顶面立刻同步（不必转镜头）；沼泽对步兵加深；特写是静态姿势
    mt = pg.evaluate('''()=>{const W=window.battle.world,T=window.battle.THREE;const u=W.units.find(u=>u.actors&&u.actors[0]&&u.actors[0].glb);const h=W.mountain.children[0];const cell=[Math.round(h.position.x/2),Math.round(h.position.z/2)];
        const home=[...u.cell];W.placeAt(u,cell);const on=h.userData.occupied;W.placeAt(u,home);const off=h.userData.occupied;
        const di=W.mireDepth(0,0,{spec:{k:'inf'}}),dt=W.mireDepth(0,0,{spec:{k:'tank'}});return {on,off,ratio:di/dt}}''')
    assert mt['on'] is True and mt['off'] is False, ('山格驻扎应随单位进出立刻切换', mt)
    assert mt['ratio'] > 2, ('步兵在沼泽里要比战车沉得更明显', mt)
    di = pg.evaluate("()=>window.battle.world.mireDepth(3,4,{spec:{k:'inf'}})")
    assert .6 < di < 1.05, ('步兵沼泽下陷应约到胯部（0.7–0.95）', di)
    st = pg.evaluate('''()=>import('/src/game/units/infantry-glb-actors.js').then(m=>m.createGlbInfantryPreview('blue').userData.staticPose===true)''')
    assert st, '特写应是静态稍息姿势'
    scr = lambda ex, ey: pg.evaluate('''([ex,ey])=>{const B=window.battle,[cx,cz]=B.toWorld([ex,ey]),v=new B.THREE.Vector3(cx*2,B.world.surfaceY(cx,cz),cz*2).project(B.cam.cam);
        const cv=document.querySelector("#battle canvas").getBoundingClientRect();return [cv.left+(v.x+1)/2*cv.width, cv.top+(1-v.y)/2*cv.height]}''', [ex, ey])
    def center(ex, ey):
        pg.evaluate("([ex,ey])=>{const B=window.battle,[cx,cz]=B.toWorld([ex,ey]);B.cam.target.x=cx*2;B.cam.target.z=cz*2;B.mark()}", [ex, ey]); pg.wait_for_timeout(900)
    def tap(ex, ey): center(ex, ey); xy = scr(ex, ey); pg.mouse.click(xy[0], xy[1]); pg.wait_for_timeout(300)
    sc = pg.evaluate('''async()=>{const B=window.battle,g=B.game,D=await import('/src/rules/data.js');
        const a=g.units.find(o=>o.owner===0&&o.type==='inf'&&!o.moved&&!o.acted), d=g.units.find(o=>o.owner===1&&o.type==='inf'); if(!a||!d)return null; d.hp=5;
        for(const [dx,dy] of [[-1,0],[1,0],[0,-1],[0,1]]){const x=d.x+dx,y=d.y+dy,t=g.terrain[y]&&g.terrain[y][x];
          if(!t||D.TERRAINS[t].cost.foot==null||g.units.some(o=>o.x===x&&o.y===y))continue;
          a.x=x;a.y=y;B.world.placeAt(B.world.unitById(a.id),B.toWorld([x,y]));return {a:a.id,d:d.id,ax:x,ay:y,dx:d.x,dy:d.y}}return null}''')
    assert sc, '找不到能摆放的邻格'
    assert pg.evaluate('(id)=>!!window.battle.world.unitById(id).actors[0].glb', sc['d']), '被打的应是新模型步兵'
    tap(sc['ax'], sc['ay']); tap(sc['ax'], sc['ay']); pg.click('#abar [data-act=attack]'); pg.wait_for_timeout(300)
    pg.evaluate("()=>import('/src/battle/sfx.js').then(m=>{m.sfx.log.length=0})")
    tap(sc['dx'], sc['dy'])
    pg.wait_for_function('()=>window.battle.game.units.every(u=>u.hp>0)&&!window.battle.world.busy()', timeout=120000, polling=200); pg.wait_for_timeout(1200)
    seq = [x for x in pg.evaluate("()=>import('/src/battle/sfx.js').then(m=>m.sfx.log.slice())") if x in ('mg', 'hitl', 'poof')]
    assert seq[:3] == ['mg', 'hitl', 'poof'], seq
    assert not pg.evaluate('(id)=>!!window.battle.world.unitById(id)', sc['d']), '阵亡动画放完后单位应已移除'
    pool = pg.evaluate("()=>import('/src/game/units/infantry-glb-actors.js').then(m=>m.glbPoolSizes())"); assert sum(pool.values()) >= 1, ('阵亡的新步兵应回到空闲池', pool)
    assert pg.evaluate('(id)=>window.battle.world.unitById(id).actors[0].unit.userData.gray>0', sc['a']), '攻击者行动后应变灰'
    errs = [e for e in errs if 'toNonIndexed' not in e]; assert not errs, errs
    print('新步兵冒烟通过', k1, seq, pool); b.close()
