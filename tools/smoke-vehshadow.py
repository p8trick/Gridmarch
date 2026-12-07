# 车辆远景阴影冒烟（1.42 起，1.44 改）：远视距时车辆行走部分（车轮 / 履带）不投影、车身炮塔照常；近处原样；中途新放的车也按当前档；阴影那遍明显变轻
from playwright.sync_api import sync_playwright
import json
SP = '''(n)=>{const B=window.battle,w=B.world,g=B.game,cam=B.cam.cam,T=B.THREE,v=new T.Vector3(),cand=[];
 for(let y=0;y<g.terrain.length;y++)for(let x=0;x<g.terrain[y].length;x++){if(g.terrain[y][x]!=='plain')continue;const c=B.toWorld([x,y]);v.set(c[0],0,c[1]).project(cam);if(Math.abs(v.x)<.9&&Math.abs(v.y)<.85)cand.push({x,y,d:Math.hypot(v.x,v.y)})}
 cand.sort((a,b)=>a.d-b.d);const M=[{k:'tank',type:'light'},{k:'tank',type:'apc'},{k:'art'},{k:'tank',type:'medium'}];let id=9300+(window.__sp||0);window.__sp=(window.__sp||0)+n;
 for(let i=0;i<n;i++){const c=cand[i+(window.__off||0)];w.addUnit({...M[i%4],id:id++,team:i%2?'red':'blue',c:B.toWorld([c.x,c.y]),face:0,name:'v'+i})}window.__off=(window.__off||0)+n;return n}'''
MEASURE = '''()=>{const B=window.battle,r=B.renderer,sm=r.shadowMap,sc=B.world.scene,cm=B.cam.cam,ar=r.info.autoReset,au=sm.autoUpdate;r.info.autoReset=false;sm.autoUpdate=false;
 sm.needsUpdate=false;r.info.reset();r.render(sc,cm);const m=r.info.render.triangles,mc=r.info.render.calls;sm.needsUpdate=true;r.info.reset();r.render(sc,cm);const t=r.info.render.triangles,tc=r.info.render.calls;r.info.autoReset=ar;sm.autoUpdate=au;return {main:m,shadow:t-m,shadowCalls:tc-mc}}'''
FLAGS = '''()=>{let gearOn=0,gearOff=0,bodyOn=0,bodyOff=0,proxies=0;const w=window.battle.world,G=/wheel|roll|track|pads|links|tire|tyre|road/i;w.scene.traverse(o=>{if(o.name==='veh_shadow_proxy')proxies++;
 if(o.isMesh&&o.parent){let u=o,isV=false;for(let a=o;a;a=a.parent){if(/^v\d+$|^PROBE|^u\d/.test(a.name)){isV=true;break}}if(!isV)return;if(G.test(o.name)){o.castShadow?gearOn++:gearOff++}else{o.castShadow?bodyOn++:bodyOff++}}});return {gearOn,gearOff,bodyOn,bodyOff,proxies,vlod:w.vehicleLod(),ulod:w.unitLod()}}'''
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=1&idle=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1000)
    ev = lambda js, a=None: pg.evaluate(js, a)
    r = {}
    ev(SP, 8); pg.wait_for_timeout(800); r['near'] = ev(FLAGS); r['near_m'] = ev(MEASURE)   # 近处（7 格）：全部投影
    pg.mouse.move(437, 200); pg.mouse.wheel(0, 1500); pg.wait_for_timeout(1500)
    r['far'] = ev(FLAGS); r['far_m'] = ev(MEASURE)                       # 远处：行走部分不投影，车身 / 炮塔 / 炮管照常
    ev(SP, 4); pg.wait_for_timeout(800); r['far_new'] = ev(FLAGS)         # 远处新放的 4 辆：直接按远档建好
    ev('()=>{window.battle.world.setVehicleLod(0);window.battle.mark()}'); pg.wait_for_timeout(500); r['back0'] = ev(FLAGS); r['back0_m'] = ev(MEASURE)
    ev('()=>{window.battle.world.setVehicleLod(1);window.battle.mark()}'); pg.wait_for_timeout(500); r['again1_m'] = ev(MEASURE)
    print(json.dumps(r, ensure_ascii=False))
    n, f, nw, b0 = r['near'], r['far'], r['far_new'], r['back0']
    assert n['gearOff'] == 0 and n['bodyOff'] == 0 and n['gearOn'] > 50 and n['vlod'] == 0 and n['proxies'] == 0, ('近处应全部投影', n)
    assert f['gearOn'] == 0 and f['gearOff'] == n['gearOn'] and f['bodyOff'] == 0 and f['bodyOn'] == n['bodyOn'] and f['vlod'] >= 1, ('远处：行走部分不投影、车身照常', n, f)
    assert nw['gearOn'] == 0 and nw['bodyOff'] == 0 and nw['gearOff'] > f['gearOff'], ('远处新放的车直接按远档建好', f, nw)
    assert b0['gearOff'] == 0 and b0['bodyOff'] == 0, ('切回 0 档恢复', b0)
    assert r['again1_m']['shadow'] < r['back0_m']['shadow'] * .75 and r['again1_m']['shadowCalls'] < r['back0_m']['shadowCalls'] * .75, ('阴影降幅', r['again1_m'], r['back0_m'])
    assert r['again1_m']['main'] <= r['back0_m']['main'], ('画面那遍不应变多', r['again1_m'], r['back0_m'])
    assert not errs, errs
    print('车辆阴影替身冒烟测试通过 errors:', errs); b.close()
