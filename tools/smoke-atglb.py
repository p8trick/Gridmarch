# 1.81 新反坦克兵（Blender 蒙皮 glb）冒烟：需要 Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台。
# ① 默认反坦克兵走新模型（kind=at），&glb=0 退回旧实例批；火箭筒在 WeaponSocket_R、步枪在 WeaponSocket_Back；3 档 LOD 同时切火箭筒 / 步枪。
# ② 弹尽 / 打步兵换枪：shoot({rifle:true}) → 枪到右手、筒竖着背到背包、动画换成步兵的 idle_aim / fire_stand；开火结束自动换回。
# ③ 火箭筒开火（world.playAttack 'rocket'）：第 3 帧放出火箭弹（shellFx launched+1），落地爆炸（landed+1），攻击回调触发；被打死用 at_death_* 阵亡片段。
# ④ 兵工厂 / 详细面板的特写是带蒙皮的新反坦克兵。
from playwright.sync_api import sync_playwright
URL = 'http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0&weather=off&wx=clear'
FIND_AT = 'window.battle.world.units.find(u=>u.actors&&u.spec.type==="at"&&u.actors[0].glb)'
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    ready = lambda: pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000)
    kinds = lambda: pg.evaluate('()=>window.battle.world.units.filter(u=>u.actors&&u.spec.type==="at").map(u=>u.actors[0].glb?"glb:"+u.actors[0].kind:"old")')
    pg.goto(URL + '&glb=0'); ready(); k0 = kinds(); assert k0 and all(x == 'old' for x in k0), ('glb=0 应是旧模型', k0)
    pg.goto(URL); ready(); pg.wait_for_timeout(800); k1 = kinds()
    assert k1 and all(x == 'glb:at' for x in k1), ('默认反坦克兵应是新模型', k1)
    # ① 武器挂点 + LOD
    w = pg.evaluate('''()=>{const u=%s,a=u.actors[0];
        const par=o=>o.parent&&o.parent.name;const r={la:a._launchers.map(par),ri:a._rifles.map(par),n:[a._launchers.length,a._rifles.length,a._meshes.length]};
        const lv={};for(const L of [0,1,2,3]){window.battle.world.setUnitLod(L);lv[L]=a._meshes.map(m=>m.visible?1:0).join('')+"/"+a._launchers.map(m=>m.visible?1:0).join('')+"/"+a._rifles.map(m=>m.visible?1:0).join('')}
        window.battle.world.setUnitLod(0);r.lv=lv;r.clip=a.anim.cur._clip.name;return r}''' % FIND_AT)
    print(w)
    assert w['n'] == [3, 3, 3], w
    assert all(x == 'WeaponSocket_R' for x in w['la']) and all(x == 'WeaponSocket_Back' for x in w['ri']), ('火箭筒在右手、步枪在背后', w)
    assert w['lv'] == {'0': '100/100/100', '1': '010/010/010', '2': '001/001/001', '3': '001/001/001'}, w['lv']
    assert w['clip'] in ('at_idle', 'at_idle_alt'), ('待机应播 at_idle', w['clip'])
    # ② 换枪
    sw = pg.evaluate('''()=>{const u=%s,a=u.actors[0],par=o=>o.parent&&o.parent.name;
        a.setMode('aim');a.shoot(1,0,{rifle:true});
        const mid={w:a.weapon,la:par(a._launchers[0]),ri:par(a._rifles[0]),aim:a.anim.names.aim,fire:a.anim.names.fire,pos:a._launchers[0].position.toArray().map(v=>+v.toFixed(3)),clip:a.anim.cur._clip.name};
        for(let i=0;i<300&&a._fire;i++){a.update(.02)}
        const end={w:a.weapon,la:par(a._launchers[0]),ri:par(a._rifles[0]),aim:a.anim.names.aim,clip:a.anim.cur._clip.name};return {mid,end}}''' % FIND_AT)
    print(sw)
    m, e = sw['mid'], sw['end']
    assert m['w'] == 'rifle' and m['ri'] == 'WeaponSocket_R' and m['la'] == 'WeaponSocket_Back' and m['aim'] == 'idle_aim' and m['fire'] == 'fire_stand', ('换枪站姿', m)
    assert m['pos'] == [-0.011, -0.088, 0.188], ('火箭筒背带位置', m)
    assert e['w'] == 'launcher' and e['la'] == 'WeaponSocket_R' and e['ri'] == 'WeaponSocket_Back' and e['aim'] == 'at_aim_stand', ('开火结束应换回火箭筒', e)
    # ②b 步枪站姿被中途打断（战场同步警戒 setThreat / 换姿势 / 阵亡）：一定换回火箭筒，不能卡在步枪姿态（1.82 修）
    it = pg.evaluate('''()=>{const W=window.battle.world,u=%s,a=u.actors[0],par=o=>o.parent&&o.parent.name,st=()=>({w:a.weapon,la:par(a._launchers[0]),ri:par(a._rifles[0]),aim:a.anim.names.aim,clip:a.anim.cur._clip.name});const r={};
        a.setMode('aim');a.shoot(2,0,{rifle:true});for(let i=0;i<3;i++)a.update(.02);r.mid=st();
        W.setThreat(u.spec.id,window.battle.toWorld([4,4]));r.duringThreat=st();for(let i=0;i<300&&a._fire;i++)a.update(.02);r.afterThreat=st();   // 战场每次操作后 syncThreats 会走这里：开火不被打断，正常打完再换回
        a.setMode('aim');a.shoot(2,0,{rifle:true});for(let i=0;i<3;i++)a.update(.02);a.setMode('idle');r.afterIdle=st();
        a.setMode('aim');a.shoot(2,0,{rifle:true});a._fire=null;a.update(.02);r.watchdog=st();   // 开火状态被别处清掉：保险在下一帧换回
        const u2=W.units.filter(o=>o.actors&&o.spec.type==='at'&&o.actors[0].glb)[1],b=u2.actors[0];   // 阵亡用第二个反坦克兵（第一个后面还要放火箭）
        b.setMode('aim');b.shoot(2,0,{rifle:true});for(let i=0;i<3;i++)b.update(.02);b.die(0,'normal');r.dead={w:b.weapon,la:par(b._launchers[0]),ri:par(b._rifles[0]),aim:b.anim.names.aim,clip:b.anim.cur._clip.name};return r}''' % FIND_AT)
    print(it)
    assert it['mid']['w'] == 'rifle', it['mid']
    for k in ('afterThreat', 'afterIdle', 'watchdog', 'dead'):
        x = it[k]; assert x['w'] == 'launcher' and x['la'] == 'WeaponSocket_R' and x['ri'] == 'WeaponSocket_Back', (k, '应换回火箭筒', x)
    assert it['afterThreat']['clip'] == 'at_aim_stand' and it['watchdog']['clip'] == 'at_aim_stand' and it['afterIdle']['clip'].startswith('at_idle'), it
    assert it['dead']['clip'].startswith('at_death'), it['dead']
    # ③ 火箭筒开火 + 阵亡
    rk = pg.evaluate('''async()=>{const W=window.battle.world,at=%s;
        const alive=u=>!(u.actors&&u.actors[0].dead),foe=W.units.find(u=>u.spec.team!==at.spec.team&&!u.actors)||W.units.find(u=>u.spec.team!==at.spec.team&&alive(u));   // 别选已被前面测试弄死的那个
        const s0={...W.fxStats()};let done=false;W.playAttack(at.spec.id,foe.spec.id,()=>{done=true},'rocket');
        const t0=performance.now();while(!done&&performance.now()-t0<25000)await new Promise(r=>setTimeout(r,100));
        return {done,s0,s1:{...W.fxStats()},weapon:at.actors[0].weapon,kind:foe.hitFrom&&foe.hitFrom.kind}}''' % FIND_AT)
    print(rk)
    assert rk['done'], '火箭弹攻击回调应触发'
    assert rk['s1']['launched'] == rk['s0']['launched'] + 1 and rk['s1']['landed'] == rk['s0']['landed'] + 1, ('放出 1 发火箭弹并落地爆炸', rk)
    assert rk['weapon'] == 'launcher' and rk['kind'] == 'blast', rk
    dc = pg.evaluate('''()=>{const a=%s.actors[0];a.die(0,'blast');return a.anim.cur._clip.name}''' % FIND_AT)
    assert dc.startswith('at_death'), ('阵亡应播 at_death_*', dc)
    # ④ 特写
    pv = pg.evaluate('''()=>import('/src/battle/unit-models.js').then(m=>{let n=0;m.getUnitModel(window.battle.THREE,'mech','blue').holder.traverse(o=>{if(o.isSkinnedMesh)n++});return n})''')
    assert pv == 1, ('兵工厂 / 详细面板的反坦克兵应是新模型', pv)
    assert not errs, errs
    b.close()
print('新反坦克兵冒烟通过')
