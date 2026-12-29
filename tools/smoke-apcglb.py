"""2.14 Blender 运输车冒烟：世界长 1.75、尾门开合、三档 LOD、阵营贴图、兵工厂特写。需先在 8099 起静态服务。"""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader']); pg = b.new_page(viewport={'width': 874, 'height': 402}, device_scale_factor=3); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto('http://127.0.0.1:8099/index.html?go=battle&seed=7&units=1&idle=0&weather=off', timeout=60000)
    pg.wait_for_function('window.battle && window.battle.world', timeout=90000); pg.wait_for_timeout(2000)
    r = pg.evaluate("""async()=>{const w=battle.world;const out=[];
      ['blue','red','green','yellow'].forEach((team,i)=>w.addUnit({k:'tank',type:'apc',team,c:[-2+i,0],face:i*Math.PI/2,id:'zz'+i,name:'zz'+i}));
      const us=w.units.filter(u=>/^zz/.test(u.spec.id));
      for(const u of us) out.push([u.spec.team,+(u.msz.z*u.baseScale).toFixed(3),u.model.children.length,new Set(us.map(o=>o.model.children[0].material.map.uuid)).size]);
      const m=us[0].model, tri=()=>m.children[0].geometry.index.count/3, l=[]; for(const L of [0,1,2]){m.setLod(L);l.push(tri())} m.setLod(0);
      w.openDoors('zz0',{hold:'manual'}); await new Promise(r=>setTimeout(r,7000)); const open=[m.children[1].rotation.y,m.children[2].rotation.y].map(v=>+v.toFixed(2)); 
      battle.cam.panTo(0,0,.1); return {out,l,open}}""")
    print(r); pg.wait_for_timeout(3000); pg.screenshot(path='/tmp/apc.png', clip={'x': 237, 'y': 101, 'width': 400, 'height': 200})
    assert all(abs(o[1] - 1.75) < .01 and o[3] == 4 for o in r['out']), r
    assert r['l'] == [8092, 4802, 3332] and r['open'] == [-1.88, 1.88] and not errs, (r, errs)
    b.close(); print('smoke-apcglb OK')
