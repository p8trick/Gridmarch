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
    # ② 武器是持续状态（1.83）：持枪开火 → 打完仍持枪瞄准 → 稍息仍持枪（步兵的 idle_stand*）→ 开始移动才换回火箭筒 → 之后稍息是火箭筒
    ST = "par=o=>o.parent&&o.parent.name,st=()=>({w:a.weapon,la:par(a._launchers[0]),ri:par(a._rifles[0]),aim:a.anim.names.aim,clip:a.anim.cur._clip.name,lp:a._launchers[0].position.toArray().map(v=>+v.toFixed(3))})"
    sw = pg.evaluate('''()=>{const u=%s,a=u.actors[0],%s;const r={};
        a.setMode('aim');a.shoot(1,0,{rifle:true});r.mid=st();r.mid.bp=a._launchers[0].parent.position.toArray().map(v=>+v.toFixed(3));r.mid.pos=a._launchers[0].position.toArray().map(v=>+v.toFixed(3));r.fire=a.anim.names.fire;
        for(let i=0;i<300&&a._fire;i++)a.update(.02);r.afterFire=st();
        a.setMode('idle');r.idleStart=st();a.stepStrap(.06);r.idleMid=st();a.stepStrap(.2);r.idle=st();   // 战斗 → 稍息：0.12 秒平滑过渡，不跳
        a.setMode('walk');r.walk=st();
        a.setMode('idle');r.idle2=st();return r}''' % (FIND_AT, ST))
    print(sw)
    m = sw['mid']
    assert m['w'] == 'rifle' and m['ri'] == 'WeaponSocket_R' and m['la'] == 'WeaponSocket_Back' and m['aim'] == 'idle_aim' and sw['fire'] == 'fire_stand', ('换枪站姿', m)
    assert m['bp'] == [0.208, -0.296, -0.089], ('WeaponSocket_Back 必须保持出厂位置（不能被置零，否则筒会穿过身体）', m)
    assert m['pos'] == [-0.005, -0.11, -0.027], ('战斗组（idle_aim / fire_stand）火箭筒背带位置 v2.1', m)
    for k, clip in (('afterFire', ('idle_aim',)), ('idle', ('idle_stand', 'idle_stand_alt'))):
        x = sw[k]; assert x['w'] == 'rifle' and x['ri'] == 'WeaponSocket_R' and x['la'] == 'WeaponSocket_Back' and x['clip'] in clip, (k, '开火 / 回稍息后应仍持枪', x)
    xs = [sw['idleStart']['lp'][0], sw['idleMid']['lp'][0], sw['idle']['lp'][0]]
    assert xs[0] < xs[1] < xs[2], ('稍息 ↔ 战斗换挂靠要平滑过渡（x 逐步变化）', xs)
    assert sw['idle']['lp'] == [0.054, -0.037, -0.027], ('稍息组（idle_stand*）火箭筒背带位置 v2.1', sw['idle'])
    assert sw['afterFire']['lp'] == [-0.005, -0.11, -0.027], ('开火后瞄准仍是战斗组', sw['afterFire'])
    x = sw['walk']; assert x['w'] == 'launcher' and x['la'] == 'WeaponSocket_R' and x['ri'] == 'WeaponSocket_Back' and x['clip'] == 'at_walk', ('开始移动应换回火箭筒', x)
    x = sw['idle2']; assert x['w'] == 'launcher' and x['clip'].startswith('at_idle'), ('移动后稍息应是火箭筒', x)
    # ②b 世界层接口：setWeapon（读档 / 同步）、setThreat 带武器（面向步兵 = 步枪、面向车辆 = 火箭筒）、阵亡一律火箭筒
    it = pg.evaluate('''()=>{const W=window.battle.world,u=%s,a=u.actors[0],%s,r={};
        W.setWeapon(u.spec.id,'rifle');r.set=st();
        W.setThreat(u.spec.id,window.battle.toWorld([4,4]),'launcher');r.threatL=st();
        W.setThreat(u.spec.id,window.battle.toWorld([4,4]),'rifle');r.threatR=st();
        W.setThreat(u.spec.id,null);r.relax=st();
        const u2=W.units.filter(o=>o.actors&&o.spec.type==='at'&&o.actors[0].glb)[1],b=u2.actors[0];   // 阵亡用第二个反坦克兵（第一个后面还要放火箭）
        b.setMode('aim');b.shoot(2,0,{rifle:true});for(let i=0;i<3;i++)b.update(.02);b.die(0,'normal');r.dead={w:b.weapon,la:par(b._launchers[0]),clip:b.anim.cur._clip.name};return r}''' % (FIND_AT, ST))
    print(it)
    assert it['set']['w'] == 'rifle' and it['set']['clip'] in ('idle_stand', 'idle_stand_alt'), ('读档 / 同步设成持枪稍息', it['set'])
    assert it['threatL']['w'] == 'launcher' and it['threatL']['clip'] == 'at_aim_stand', it['threatL']
    assert it['threatR']['w'] == 'rifle' and it['threatR']['clip'] == 'idle_aim', it['threatR']
    assert it['relax']['w'] == 'rifle' and it['relax']['clip'] in ('idle_stand', 'idle_stand_alt'), ('警戒解除（目标歼灭 / 离开）回稍息，武器保持', it['relax'])
    assert it['dead']['w'] == 'launcher' and it['dead']['la'] == 'WeaponSocket_R' and it['dead']['clip'].startswith('at_death'), it['dead']
    # ②c 战场逻辑（main.js）：邻格是步兵 / 反坦克兵 → 警戒瞄准持枪；邻格是车辆（有弹）→ 火箭筒；弹尽打车辆 → 步枪；两个都邻 → 跟着「面向的那个」走
    lg = pg.evaluate('''async()=>{const B=window.battle,g=B.game,W=B.world,D=await import('/src/rules/data.js');
        const at=g.units.find(o=>o.owner===0&&o.type==='mech'),act=W.unitById(at.id);
        const free=(x,y)=>{const t=g.terrain[y]&&g.terrain[y][x];return t&&D.TERRAINS[t].cost.foot!=null&&!g.units.some(o=>o.x===x&&o.y===y)};
        const put=(u,x,y)=>{u.x=x;u.y=y;W.placeAt(W.unitById(u.id),B.toWorld([x,y]))};
        const foes=g.units.filter(o=>o.owner===1),inf=foes.find(o=>o.type==='inf'),tank=foes.find(o=>o.type==='tank'),far=[[1,1],[1,3],[3,1],[3,3],[5,5],[7,7]];
        // 先把所有红军挪远，再按需要摆到 at 旁边
        let k=0;for(const f of foes){while(k<far.length*3){const x=2+(k%9)*2,y=2+((k/9|0)%9)*2;k++;if(free(x,y)&&Math.abs(x-at.x)+Math.abs(y-at.y)>3){put(f,x,y);break}}}
        const nb=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>[at.x+dx,at.y+dy]).filter(([x,y])=>free(x,y));
        const res={nb:nb.length};if(nb.length<2)return res;
        const rd=()=>({wpn:at.wpn||'launcher',actor:act.actors[0].weapon,clip:act.actors[0].anim.cur._clip.name});
        put(inf,...nb[0]);B.alerts.delete(at.id);B.engage(at);res.vsInf=rd();
        put(inf,at.x+99>0?far[0][0]:0,far[0][1]);put(tank,...nb[0]);B.alerts.delete(at.id);B.engage(at);res.vsTank=rd();
        at.ammo=0;B.engage(at);res.vsTankEmpty=rd();at.ammo=3;
        put(inf,...nb[1]);put(tank,...nb[0]);B.alerts.delete(at.id);B.engage(at);res.both=rd();res.bothTarget=B.alerts.get(at.id);res.tankCell=[tank.x,tank.y];
        return res}''')
    print(lg)
    if lg.get('nb', 0) >= 2:
        assert lg['vsInf']['wpn'] == 'rifle' and lg['vsInf']['actor'] == 'rifle' and lg['vsInf']['clip'] == 'idle_aim', ('面向步兵应持枪瞄准', lg)
        assert lg['vsTank']['wpn'] == 'launcher' and lg['vsTank']['actor'] == 'launcher' and lg['vsTank']['clip'] == 'at_aim_stand', ('面向车辆（有弹）应持火箭筒瞄准', lg)
        assert lg['vsTankEmpty']['wpn'] == 'rifle' and lg['vsTankEmpty']['actor'] == 'rifle', ('弹尽面对车辆应持枪', lg)
        faced_tank = lg['bothTarget'] == lg['tankCell']   # 步兵 + 坦克都在邻格：威胁最大的（坦克）优先 → 火箭筒
        assert (lg['both']['wpn'] == 'launcher') == faced_tank and lg['both']['wpn'] == lg['both']['actor'], ('两个都邻：武器跟着面向的目标走', lg)
    # ②d 真实攻击流程（doAttack）：反坦克兵打步兵 → 用步枪并保持；再打车辆 → 火箭筒并保持（弹药 −1）；然后开始移动 → 火箭筒
    at2 = pg.evaluate('''async()=>{const B=window.battle,g=B.game,W=B.world,D=await import('/src/rules/data.js');
        const at=g.units.find(o=>o.owner===0&&o.type==='mech'),act=W.unitById(at.id),foes=g.units.filter(o=>o.owner===1),inf=foes.find(o=>o.type==='inf'),tank=foes.find(o=>o.type==='tank');
        const free=(x,y)=>{const t=g.terrain[y]&&g.terrain[y][x];return t&&D.TERRAINS[t].cost.foot!=null&&!g.units.some(o=>o.x===x&&o.y===y)};
        const put=(u,x,y)=>{u.x=x;u.y=y;W.placeAt(W.unitById(u.id),B.toWorld([x,y]))};
        let k=0;for(const f of foes){while(k<400){const x=2+(k%9)*2,y=2+((k/9|0)%9)*2;k++;if(free(x,y)&&Math.abs(x-at.x)+Math.abs(y-at.y)>3){put(f,x,y);break}}}   // 先把红军都挪远
        const nb=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>[at.x+dx,at.y+dy]).filter(([x,y])=>free(x,y));
        const wait=async()=>{const t0=performance.now();while((W.busy&&W.busy())&&performance.now()-t0<25000)await new Promise(r=>setTimeout(r,100));await new Promise(r=>setTimeout(r,300))};
        const rd=()=>({wpn:at.wpn||'launcher',actor:act.actors[0].weapon,clip:act.actors[0].anim.cur._clip.name,ammo:at.ammo});
        put(inf,...nb[0]);inf.hp=100;B.alerts.delete(at.id);B.testAttack(at.id,inf.id);await wait();const vsInf=rd();
        at.acted=false;at.moved=false;put(inf,1,1);put(tank,...nb[1]);tank.hp=100;B.alerts.delete(at.id);B.testAttack(at.id,tank.id);await wait();const vsTank=rd();
        return {vsInf,vsTank}}''')
    print(at2)
    assert at2['vsInf']['wpn'] == 'rifle' and at2['vsInf']['actor'] == 'rifle' and at2['vsInf']['clip'] in ('idle_aim', 'idle_stand', 'idle_stand_alt'), ('打步兵后应持枪保持', at2)
    assert at2['vsTank']['wpn'] == 'launcher' and at2['vsTank']['actor'] == 'launcher' and at2['vsTank']['ammo'] == 2, ('打车辆后应持火箭筒（弹药 3→2）', at2)
    # ②e 持枪状态下原地点一下（弹出攻击 / 待命菜单）不能换回火箭筒；真的走到别的格才换回（1.85 修）
    ip = pg.evaluate('''async()=>{const B=window.battle,g=B.game,W=B.world,at=g.units.find(o=>o.owner===0&&o.type==='mech'),act=W.unitById(at.id),a=act.actors[0];
        const free=(x,y)=>{const tt=g.terrain[y]&&g.terrain[y][x];return tt&&g.units.every(o=>!(o.x===x&&o.y===y))&&tt!=='sea'&&tt!=='deepsea'};
        const foe=g.units.find(o=>o.owner===1&&o.type==='inf'),nb=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>[at.x+dx,at.y+dy]).find(([x,y])=>free(x,y));
        const put=(u,x,y)=>{u.x=x;u.y=y;W.placeAt(W.unitById(u.id),B.toWorld([x,y]))};
        let k=0;for(const f of g.units.filter(o=>o.owner===1&&o!==foe)){while(k<400){const x=2+(k%9)*2,y=2+((k/9|0)%9)*2;k++;if(free(x,y)&&Math.abs(x-at.x)+Math.abs(y-at.y)>3){put(f,x,y);break}}}   // 先把其他红军挪远，免得面向的不是这个步兵
        const nb2=[[1,0],[-1,0],[0,1],[0,-1]].map(([dx,dy])=>[at.x+dx,at.y+dy]).find(([x,y])=>free(x,y));put(foe,...nb2);
        at.acted=false;at.moved=false;B.alerts.delete(at.id);B.engage(at);   // 邻格有步兵：进入持枪瞄准（idle_aim）
        const rd=()=>({wpn:at.wpn||'launcher',actor:a.weapon,clip:a.anim.cur._clip.name});const r={before:rd()};
        B.pickUnit(at);B.startMove(at.x,at.y);await new Promise(x=>setTimeout(x,600));r.inPlace=rd();r.inPlace.alert=B.alerts.has(at.id);
        delete at.wpn;at.acted=false;at.moved=false;B.alerts.delete(at.id);W.setThreat(at.id,null);W.setWeapon(at.id,'launcher');return r}   // 复原，别影响后面直接调 playAttack 的火箭测试''')
    print(ip)
    assert ip['before']['wpn'] == 'rifle' and ip['before']['actor'] == 'rifle' and ip['before']['clip'] == 'idle_aim', ('前置：邻格有步兵时应持枪瞄准', ip)
    assert ip['inPlace'] == {**ip['before'], 'alert': True}, ('原地点一下不改变任何姿势 / 警戒 / 武器（1.86）', ip)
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
