# 姿态冒烟测试（1.21 / 1.22）：① 火箭车射程环里有敌人 → 自动架起炮箱并转向敌人；敌人跑了不自动收；② 坦克炮塔偏了之后会缓缓回正；③ 步兵警戒（待命 / 结束回合没下命令才瞄准，敌人没了再待命恢复）。
# 同 smoke-join.py：Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(800)
    info = pg.evaluate('''()=>{const B=window.battle,g=B.game;
      let fx=null;for(const k in g.owners){const [x,y]=k.split(',').map(Number);if(g.owners[k]===0&&g.terrain[y][x]==='factory'&&!g.units.some(u=>u.x===x&&u.y===y)&&!fx)fx=[x,y]}
      g.funds[0]=99999; const r=B.produce('rocket',fx[0],fx[1]); if(!r.ok) return {err:r.err};
      const free=(x,y)=>['plain','road'].includes(g.terrain[y]?.[x])&&!g.units.some(u=>u.x===x&&u.y===y);
      const rk=r.unit; let cell=null,foe=null;
      for(let dy=-3;dy<=3&&!cell;dy++)for(let dx=-3;dx<=3&&!cell;dx++){const x=fx[0]+dx,y=fx[1]+dy; if(free(x,y)&&free(x+3,y+1)&&Math.abs(dx)+Math.abs(dy)>=1){cell=[x,y];foe=[x+3,y+1]}}
      rk.x=cell[0];rk.y=cell[1];B.world.placeAt(B.world.unitById(rk.id),B.toWorld(cell));
      const red=g.units.find(u=>u.owner===1&&u.type==='inf'); red.x=foe[0];red.y=foe[1];B.world.placeAt(B.world.unitById(red.id),B.toWorld(foe));
      const tank=g.units.find(u=>u.owner===0&&u.type==='tank'); 
      return {rk:rk.id,cell,red:red.id,foe,tank:tank&&tank.id,inf:g.units.find(u=>u.owner===0&&u.type==='inf').id}}''')
    assert 'err' not in info, info
    pg.evaluate('()=>{window.battle.syncActed(); window.battle.mark()}')
    st = lambda: pg.evaluate('([id])=>{const u=window.battle.world.unitById(id);const a=u.model.getAim();return {el:a.elevation,yaw:a.yaw,uyaw:u.yaw}}', [info['rk']])
    pg.wait_for_function('([id])=>{const u=window.battle.world.unitById(id);return u.model.getAim().elevation>20 && !u.model.fireState().active}', arg=[info['rk']], timeout=90000, polling=200)
    s1 = st(); print('架起后', s1)
    assert s1['el'] > 20, ('射程内有敌人应自动架起炮箱', s1)
    import math
    dx = info['foe'][0]-info['cell'][0]; dy = info['foe'][1]-info['cell'][1]
    want = math.degrees(math.atan2(dx*2, dy*2) - s1['uyaw']); want = (want+180)%360-180
    print('期望朝向', round(want,1), '实际', round(s1['yaw'],1))
    assert abs(abs(s1['yaw']) - abs(want)) < 6, ('炮箱应转向目标方位', s1, want)
    # 敌人跑了：不自动收
    pg.evaluate('([r,f])=>{const B=window.battle,g=B.game,red=g.units.find(u=>u.id===r);red.x=g.w-1;red.y=g.h-1;B.world.placeAt(B.world.unitById(r),B.toWorld([g.w-1,g.h-1]));B.syncActed();B.mark()}', [info['red'], info['foe']]); pg.wait_for_timeout(1500)
    assert st()['el'] > 20, '敌人跑了也不自动收'
    # 步兵警戒（1.22）：邻格有敌人不会自动瞄准；自己待命 / 占领 / 结束回合没下命令才进入警戒；敌人没了再待命就放松
    far = "g.w-1,g.h-1"
    mv = lambda who, cell: pg.evaluate('([i,c])=>{const B=window.battle,g=B.game,u=g.units.find(q=>q.id===i);u.x=c[0];u.y=c[1];B.world.placeAt(B.world.unitById(i),B.toWorld(c));B.syncActed()}', [who, cell])
    mode = lambda who: pg.evaluate('([i])=>window.battle.world.unitById(i).actors[0].mode', [who])
    ipos = pg.evaluate('([i])=>{const u=window.battle.game.units.find(q=>q.id===i);return [u.x,u.y]}', [info['inf']])
    mv(info['red'], [ipos[0]+1, ipos[1]]); pg.wait_for_timeout(300)
    assert mode(info['inf']) != 'aim' and mode(info['red']) != 'aim', ('邻格有敌人不应自动瞄准', mode(info['inf']), mode(info['red']))
    pg.evaluate('([i])=>{const B=window.battle;B.engage(B.game.units.find(q=>q.id===i))}', [info['inf']]); pg.wait_for_timeout(200)
    assert mode(info['inf']) == 'aim' and mode(info['red']) != 'aim', '靠近方待命 → 瞄准，被靠近方保持放松'
    mv(info['red'], pg.evaluate('()=>[window.battle.game.w-1,window.battle.game.h-1]'))
    assert mode(info['inf']) == 'aim', '敌人走了也保持瞄准（直到自己下次行动）'
    pg.evaluate('([i])=>{const B=window.battle;B.engage(B.game.units.find(q=>q.id===i))}', [info['inf']]); pg.wait_for_timeout(200)
    assert mode(info['inf']) != 'aim', '待命时邻格没敌人 → 放松'
    # 没下命令就结束回合 → 自动瞄准（敌人再回到邻格后点结束回合）
    mv(info['red'], [ipos[0]+1, ipos[1]]); pg.evaluate('()=>{const B=window.battle;for(const u of B.game.units)if(u.owner===0)u.acted=false}')
    pg.click('#hudL'); pg.wait_for_timeout(250); pg.click('.endp .sbtn.gold'); pg.wait_for_timeout(1500)
    assert pg.evaluate('([i])=>window.battle.alerts.has(i)', [info['inf']]), '结束回合没下命令 → 邻格有敌人的步兵自动警戒'
    # 坦克炮塔回正
    t = pg.evaluate('([id])=>{const B=window.battle,w=B.world.unitById(id);w.model.setAim(70,0);w.aimLock=false;B.mark();return w.model._aim.yaw}', [info['tank']]); assert abs(t-70) < 1
    pg.wait_for_function('([id])=>Math.abs(window.battle.world.unitById(id).model._aim.yaw)<1', arg=[info['tank']], timeout=60000, polling=200)
    y = pg.evaluate('([id])=>window.battle.world.unitById(id).model._aim.yaw', [info['tank']]); print('炮塔', t, '→', y); assert abs(y) < 1, ('炮塔应回正', y)
    pg.screenshot(path='/tmp/stance.png')
    # 火箭车行驶时收起
    pg.evaluate('([id])=>{const B=window.battle,w=B.world.unitById(id);w.model.advanceMotion(.5,.5);w.fireBusy=true;B.mark()}', [info['rk']])
    for _ in range(40):
        pg.evaluate('([id])=>{const w=window.battle.world.unitById(id);w.model.advanceMotion(.02,.02);w.model.updateFire(.05)}', [info['rk']]); pg.wait_for_timeout(250)
        if st()['el'] < 1: break
    print('行驶后', st()); assert st()['el'] < 1, '行驶时应收起炮箱'
    assert not errs, errs
    print('姿态冒烟测试通过', 'errors:', errs); b.close()
