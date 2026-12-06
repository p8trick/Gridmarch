# 车辆远景阴影替身冒烟（1.42 起）：远视距时车辆真模型不投影、由方盒替身代投；近处原样；中途新放的车也按当前档；阴影那遍大幅变轻
from playwright.sync_api import sync_playwright
import json
SP = '''(n)=>{const B=window.battle,w=B.world,g=B.game,cam=B.cam.cam,T=B.THREE,v=new T.Vector3(),cand=[];
 for(let y=0;y<g.terrain.length;y++)for(let x=0;x<g.terrain[y].length;x++){if(g.terrain[y][x]!=='plain')continue;const c=B.toWorld([x,y]);v.set(c[0],0,c[1]).project(cam);if(Math.abs(v.x)<.9&&Math.abs(v.y)<.85)cand.push({x,y,d:Math.hypot(v.x,v.y)})}
 cand.sort((a,b)=>a.d-b.d);const M=[{k:'tank',type:'light'},{k:'tank',type:'apc'},{k:'art'},{k:'tank',type:'medium'}];let id=9300+(window.__sp||0);window.__sp=(window.__sp||0)+n;
 for(let i=0;i<n;i++){const c=cand[i+(window.__off||0)];w.addUnit({...M[i%4],id:id++,team:i%2?'red':'blue',c:B.toWorld([c.x,c.y]),face:0,name:'v'+i})}window.__off=(window.__off||0)+n;return n}'''
MEASURE = '''()=>{const B=window.battle,r=B.renderer,sm=r.shadowMap,sc=B.world.scene,cm=B.cam.cam,ar=r.info.autoReset,au=sm.autoUpdate;r.info.autoReset=false;sm.autoUpdate=false;
 sm.needsUpdate=false;r.info.reset();r.render(sc,cm);const m=r.info.render.triangles,mc=r.info.render.calls;sm.needsUpdate=true;r.info.reset();r.render(sc,cm);const t=r.info.render.triangles,tc=r.info.render.calls;r.info.autoReset=ar;sm.autoUpdate=au;return {main:m,shadow:t-m,shadowCalls:tc-mc}}'''
FLAGS = '''()=>{let proxies=0,vis=0,castMeshes=0;const w=window.battle.world;w.scene.traverse(o=>{if(o.name==='veh_shadow_proxy'){proxies++;if(o.visible)vis++;let u=o.parent;u.traverse(m=>{if(m.isMesh&&m!==o&&m.castShadow)castMeshes++})}});return {proxies,vis,castMeshes,vlod:w.vehicleLod(),ulod:w.unitLod()}}'''
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=1&idle=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1000)
    ev = lambda js, a=None: pg.evaluate(js, a)
    r = {}
    r['near_flags_empty'] = ev(FLAGS)                                   # 开局没有车辆：没有替身
    ev(SP, 8); pg.wait_for_timeout(800); r['near'] = ev(FLAGS); r['near_m'] = ev(MEASURE)   # 近处（7 格）：替身藏着、真模型投影
    pg.mouse.move(437, 200); pg.mouse.wheel(0, 1500); pg.wait_for_timeout(1500)
    r['far'] = ev(FLAGS); r['far_m'] = ev(MEASURE)                       # 远处：替身显示、真模型不投影
    ev(SP, 4); pg.wait_for_timeout(800); r['far_new'] = ev(FLAGS)         # 远处新放的 4 辆：直接按远档建好
    ev('()=>{window.battle.world.setVehicleLod(0);window.battle.mark()}'); pg.wait_for_timeout(500); r['back0'] = ev(FLAGS); r['back0_m'] = ev(MEASURE)
    ev('()=>{window.battle.world.setVehicleLod(1);window.battle.mark()}'); pg.wait_for_timeout(500); r['again1_m'] = ev(MEASURE)
    print(json.dumps(r, ensure_ascii=False))
    assert r['near_flags_empty']['proxies'] == 0
    assert r['near']['proxies'] == 8 and r['near']['vis'] == 0 and r['near']['castMeshes'] > 100 and r['near']['vlod'] == 0, ('近处', r['near'])
    assert r['far']['vis'] == 8 and r['far']['castMeshes'] == 0 and r['far']['vlod'] >= 1, ('远处', r['far'])
    assert r['far_new']['proxies'] == 12 and r['far_new']['vis'] == 12 and r['far_new']['castMeshes'] == 0, ('远处新放', r['far_new'])
    assert r['back0']['vis'] == 0 and r['back0']['castMeshes'] > 200, ('切回 0 档', r['back0'])
    assert r['again1_m']['shadow'] < r['back0_m']['shadow'] * .4 and r['again1_m']['shadowCalls'] < r['back0_m']['shadowCalls'] * .5, ('阴影降幅', r['again1_m'], r['back0_m'])
    assert r['again1_m']['main'] <= r['back0_m']['main'] + 12 * 12 + 50, ('画面那遍只该多替身的 12 面 / 辆', r['again1_m'], r['back0_m'])
    assert not errs, errs
    print('车辆阴影替身冒烟测试通过 errors:', errs); b.close()
