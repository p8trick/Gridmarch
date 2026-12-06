# 压力测量（1.41 后加）：在相机范围内放 N 个同类型单位（直接 world.addUnit，不经过规则引擎），读性能仪表盘同款的三角形 / 绘制调用（画面 + 阴影）
# 用法：python3 tools/stress-units.py [数量=40] [类型,类型,...|mixed] ；结果每行一个 JSON 打到标准输出
import sys, json
from playwright.sync_api import sync_playwright
N = int(sys.argv[1]) if len(sys.argv) > 1 else 40
KINDS = (sys.argv[2] if len(sys.argv) > 2 else 'none,inf,mech,tank,mdtank,neotank,recon,apc,arty,rocket,mixed').split(',')
MIX = ['inf'] * 14 + ['mech'] * 6 + ['tank'] * 5 + ['mdtank'] * 5 + ['neotank'] * 3 + ['recon'] * 2 + ['apc'] * 2 + ['arty'] * 2 + ['rocket'] * 1
SPAWN = '''([types])=>{const B=window.battle,w=B.world,g=B.game,cam=B.cam.cam,T=B.THREE,v=new T.Vector3();
 const cand=[];for(let y=0;y<g.terrain.length;y++)for(let x=0;x<g.terrain[y].length;x++){const t=g.terrain[y][x];if(t!=='plain'&&t!=='road')continue;if(g.units.some(u=>u.x===x&&u.y===y))continue;
  const c=B.toWorld([x,y]);v.set(c[0],0,c[1]).project(cam);if(Math.abs(v.x)<.92&&Math.abs(v.y)<.9)cand.push({x,y,d:Math.hypot(v.x,v.y)})}
 cand.sort((a,b)=>a.d-b.d);const specs=[];let id=9000;
 for(let i=0;i<types.length&&i<cand.length;i++){const type=types[i],{x,y}=cand[i];const M={inf:{k:'inf'},mech:{k:'inf',type:'at'},tank:{k:'tank',type:'light'},mdtank:{k:'tank',type:'medium'},neotank:{k:'tank',type:'heavy'},arty:{k:'art'},recon:{k:'tank',type:'scout'},apc:{k:'tank',type:'apc'},rocket:{k:'art',type:'mlrs'}}[type];
  const team=i%2?'red':'blue';w.addUnit({...M,id:id++,team,c:B.toWorld([x,y]),face:team==='blue'?Math.PI/2:-Math.PI/2,name:type});specs.push(type)}
 return {placed:specs.length,cand:cand.length}}'''
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    for kind in KINDS:
        pg = b.new_page(viewport={'width':874,'height':402}); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto('http://localhost:8099/index.html?go=battle&seed=1&idle=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(800)
        pg.mouse.move(437, 200); pg.mouse.wheel(0, 1500); pg.wait_for_timeout(1500)
        cells = pg.evaluate('()=>+window.battle.cam.cells.toFixed(1)')
        types = [] if kind == 'none' else (MIX[:N] if kind == 'mixed' else [kind] * N)
        r = pg.evaluate(SPAWN, [types]); pg.wait_for_timeout(1500)
        MEASURE = '''()=>{const B=window.battle,r=B.renderer,sm=r.shadowMap,sc=B.world.scene,cm=B.cam.cam,ar=r.info.autoReset,au=sm.autoUpdate;r.info.autoReset=false;sm.autoUpdate=false;
          sm.needsUpdate=false;r.info.reset();r.render(sc,cm);const m={tri:r.info.render.triangles,calls:r.info.render.calls};
          sm.needsUpdate=true;r.info.reset();r.render(sc,cm);const t={tri:r.info.render.triangles,calls:r.info.render.calls};
          r.info.autoReset=ar;sm.autoUpdate=au;return {main:m.tri,mainCalls:m.calls,shadow:t.tri-m.tri,shadowCalls:t.calls-m.calls,ulod:B.world.unitLod()}}'''
        pg.evaluate('()=>window.battle.mark()'); pg.wait_for_timeout(800)
        best = pg.evaluate(MEASURE)
        # 再强制把单位细节档重新应用一遍（0 → 当前档），看新放的单位是不是一开始就在当前档上
        pg.evaluate('()=>{const w=window.battle.world,L=w.unitLod();w.setUnitLod(0);w.setUnitLod(L)}'); pg.wait_for_timeout(800)
        after = pg.evaluate(MEASURE); best['after_reapply_main'] = after['main']; best['after_reapply_shadow'] = after['shadow']
        print(json.dumps({'kind': kind, 'n': r['placed'], 'cells': cells, **best, 'errs': errs[:2]}, ensure_ascii=False), flush=True)
        pg.close()
    b.close()
