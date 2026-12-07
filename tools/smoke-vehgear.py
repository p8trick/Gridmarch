# 车辆行走部分远景简化冒烟（1.43 起）：每种车 1 / 2 档比 0 档面数少、0 档逐个还原为原几何、远处新放的车直接是简化版、没有报错
from playwright.sync_api import sync_playwright
import json
JS = '''()=>{const B=window.battle,w=B.world,out={};
 const M={tank:{k:'tank',type:'light'},mdtank:{k:'tank',type:'medium'},neotank:{k:'tank',type:'heavy'},arty:{k:'art'},recon:{k:'tank',type:'scout'},apc:{k:'tank',type:'apc'},rocket:{k:'art',type:'mlrs'}};
 let id=9100,x=1;for(const t of Object.keys(M)){ w.addUnit({...M[t],id:id++,team:'blue',c:B.toWorld([x++,5]),face:0,name:'PROBE_'+t}); }
 const tri=o=>{let n=0,s=0,bad=0;o.traverse(m=>{if(m.isMesh&&m.name!=='veh_shadow_proxy'){const q=m.geometry,t=(q.index?q.index.count:q.attributes.position.count)/3*(m.isInstancedMesh?m.count:1);n+=t;if(q.userData.simplified)s++;if(!isFinite(t)||t<=0)bad++}});return [Math.round(n),s,bad]};
 const roots={};w.scene.traverse(o=>{if(o.name&&o.name.startsWith('PROBE_'))roots[o.name.slice(6)]=o});
 const gear0={};for(const [t,o] of Object.entries(roots)){gear0[t]=tri(o)}
 for(const L of [1,2,0]){ w.setVehicleLod(L); for(const [t,o] of Object.entries(roots)){ out[t]=out[t]||{}; out[t]['L'+L]=tri(o) } }
 w.setVehicleLod(1); w.addUnit({...M.apc,id:9200,team:'red',c:B.toWorld([9,6]),face:0,name:'PROBE_new'});let nw=null;w.scene.traverse(o=>{if(o.name==='PROBE_new')nw=tri(o)});
 return {out,gear0,newApc:nw,vlod:w.vehicleLod()}}'''
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs=[]
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type=='error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=1&idle=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(1000)
    r = pg.evaluate(JS); print(json.dumps(r, ensure_ascii=False))
    for t, d in r['out'].items():
        l0, l1, l2 = d['L0'][0], d['L1'][0], d['L2'][0]
        assert l0 == r['gear0'][t][0] and d['L0'][1] == 0, ('切回 0 档应与开局逐项一致、且没有简化几何', t, d, r['gear0'][t])
        assert d['L1'][1] > 0 and l1 < l0 * .65, ('1 档应明显更少', t, d)
        assert l2 <= l1 * 1.02, ('2 档不应比 1 档多', t, d)
        assert d['L1'][2] <= d['L0'][2] and d['L2'][2] <= d['L0'][2], ('简化后不应比原样多出空几何 / NaN 网格', t, d)
    assert r['newApc'][1] > 0 and r['newApc'][0] < 20000, ('远处新放的车应是简化版', r['newApc'])
    assert not errs, errs
    print('车辆行走部分简化冒烟测试通过 errors:', errs); b.close()
