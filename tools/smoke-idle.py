# 待机动画冒烟测试（1.26；同 smoke-attack.py：Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台）：
# ① 默认开：没行动的步兵在呼吸（缩放在变）；已行动（变灰）的单位静止；② 坦克炮塔缓扫起来；排气烟出现；
# ③ 炮塔需要回正（aimLock 锁住又释放）→ 缓扫暂停、回正到位、再恢复缓扫；④ 关掉开关 → 单位回到静止姿势、烟散掉、炮塔慢慢回正。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1&glb=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(800)
    info = pg.evaluate('''()=>{const B=window.battle,g=B.game,w=B.world;
      let fx=null;for(const k in g.owners){const [x,y]=k.split(',').map(Number);if(g.owners[k]===0&&g.terrain[y][x]==='factory'&&!g.units.some(u=>u.x===x&&u.y===y)&&!fx)fx=[x,y]}
      g.funds[0]=99999;g.built.clear();const r=B.produce('tank',fx[0],fx[1]);const t=r.unit;t.acted=t.moved=false;B.syncActed();
      const inf=g.units.find(u=>u.owner===0&&u.type==='inf');inf.acted=false;B.syncActed();
      B.cam.target.x=w.unitById(t.id).x;B.cam.target.z=w.unitById(t.id).z;B.mark();
      return {tank:t.id,inf:inf.id,tx:t.x,ty:t.y}}''')
    # 把镜头对着坦克，让它在屏幕里（单位在屏幕外不动）
    pg.evaluate('([id])=>{const B=window.battle,u=B.world.unitById(id);B.cam.target.x=u.x;B.cam.target.z=u.z;B.mark()}', [info['tank']])
    # 力度检查（1.26 反馈：步兵动得太少、车辆几乎看不出来）：冻结主循环，用合成时间走 20 秒，数一数小动作和幅度
    m = pg.evaluate("""([i,t])=>{const w=window.battle.world,an=w.animate;w.animate=()=>{};const I=w.unitById(i),T=w.unitById(t);let ev=0,was=false,yawMax=0,sMax=0,bMin=9,bMax=-9,pf=0,first=null;
      for(let k=0;k<300;k++){const tt=100+k*.0667;I.holder.visible=true;T.holder.visible=true;an(tt);
        if(I.ev&&!was){ev++;if(first===null)first=tt-100} was=!!I.ev; yawMax=Math.max(yawMax,Math.abs(I.holder.rotation.y-I.yaw));sMax=Math.max(sMax,Math.abs(I.holder.scale.y/I.baseScale-1));
        const by=T.holder.position.y-T.baseY;bMin=Math.min(bMin,by);bMax=Math.max(bMax,by);
        pf=Math.max(pf,w.scene.children.filter(o=>o.isMesh&&o.visible&&o.renderOrder===5).length)}
      w.animate=an;return {ev,yawMax,sMax,bob:bMax-bMin,pf,first}}""", [info['inf'], info['tank']])
    print('力度', m)
    assert m['ev'] >= 4 and m['first'] is not None and m['first'] <= 3.6, ('步兵 20 秒内至少 4 个小动作、首次最多等 3.5 秒', m)
    assert m['yawMax'] > .3 and m['sMax'] > .015 and m['bob'] > .02 and m['pf'] >= 1, ('转头 / 呼吸 / 车身起伏 / 排气烟的幅度太小', m)
    sample = lambda: pg.evaluate('([i,t])=>{const w=window.battle.world,I=w.unitById(i),T=w.unitById(t);return {iy:I.holder.scale.y/I.baseScale,ta:T.model._aim.yaw,sc:!!T.scanning,puffs:w.__puffs?w.__puffs():null,gray:I.grayT}}', [info['inf'], info['tank']])
    ys = set(); 
    for _ in range(14):
        pg.wait_for_timeout(250); ys.add(round(sample()['iy'], 4))
    assert len(ys) > 3, ('没行动的步兵应在呼吸（缩放在变）', ys)
    pg.wait_for_function('([t])=>window.battle.world.unitById(t).scanning', arg=[info['tank']], timeout=60000, polling=200)
    pg.wait_for_function('([t])=>Math.abs(window.battle.world.unitById(t).model._aim.yaw)>1', arg=[info['tank']], timeout=60000, polling=200)
    print('炮塔缓扫 OK', round(sample()['ta'], 1))
    # 排气烟
    pg.wait_for_function('()=>window.battle.world.scene.children.filter(o=>o.isMesh&&o.visible&&o.material&&o.material.transparent&&o.material.depthWrite===false&&o.renderOrder===5).length>0', timeout=60000, polling=300)
    print('排气烟 OK')
    # ③ 回正期间缓扫暂停，回正后恢复
    pg.evaluate('([t])=>{const T=window.battle.world.unitById(t);T.aimLock=true;T.scanning=false;T.model.setAim(60,0)}', [info['tank']]); pg.wait_for_timeout(800)
    assert abs(sample()['ta'] - 60) < 1 and not sample()['sc'], '锁住时炮塔保持不动'
    pg.evaluate('([t])=>{const w=window.battle.world,T=w.unitById(t);window.__tr=[];window.__iv=setInterval(()=>window.__tr.push(Math.abs(T.model._aim.yaw)),20);w.releaseAim(t)}', [info['tank']])
    pg.wait_for_function('([t])=>window.battle.world.unitById(t).scanning', arg=[info['tank']], timeout=60000, polling=200); pg.wait_for_timeout(500)
    tr = pg.evaluate('()=>{clearInterval(window.__iv);return window.__tr}'); assert min(tr) < 4 and tr[0] > 30, ('释放后应先回正到 0 附近', tr[:3], min(tr))
    print('回正后恢复缓扫 OK')
    # 已行动的步兵静止
    pg.evaluate('([i])=>{const g=window.battle.game;g.units.find(u=>u.id===i).acted=true;window.battle.syncActed()}', [info['inf']])
    pg.wait_for_function('([i])=>window.battle.world.unitById(i).grayT>0', arg=[info['inf']], timeout=30000, polling=200); pg.wait_for_timeout(1500)
    a = sample()['iy']; pg.wait_for_timeout(800); c = sample()['iy']; assert abs(a - 1) < 1e-6 and abs(c - 1) < 1e-6, ('已行动的步兵应静止', a, c)
    # ④ 关闭开关
    pg.evaluate('()=>{window.battle.world.setIdle(false)}'); pg.wait_for_timeout(300)
    pg.wait_for_function('([t])=>Math.abs(window.battle.world.unitById(t).model._aim.yaw)<1', arg=[info['tank']], timeout=60000, polling=200)
    assert pg.evaluate('()=>window.battle.world.scene.children.filter(o=>o.isMesh&&o.visible&&o.renderOrder===5).length')==0, '关掉后烟应散掉'
    assert not errs, errs
    print('待机动画冒烟测试通过', 'errors:', errs); b.close()
