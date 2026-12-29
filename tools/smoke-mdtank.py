"""2.19 Blender 中坦冒烟：世界长 1.85、四阵营贴图、三档 LOD、炮塔 / 后坐 / 开火。需先在 8099 起静态服务。"""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader']); pg = b.new_page(viewport={'width': 760, 'height': 380}, device_scale_factor=2); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto('http://127.0.0.1:8099/index.html?go=battle&seed=7&units=1&idle=0&weather=off', timeout=60000)
    pg.wait_for_function('window.battle && window.battle.world', timeout=90000); pg.wait_for_timeout(2000)
    r = pg.evaluate("""()=>{const w=battle.world;
      ['blue','red','green','yellow'].forEach((team,i)=>w.addUnit({k:'tank',type:'medium',team,c:[-2+i,0],face:.7,id:'zz'+i,name:'zz'+i}));
      const us=w.units.filter(u=>/^zz/.test(u.spec.id)), m=us[0].model, hull=m.getObjectByName('tank_hull'), bar=m.getObjectByName('tank_barrel');
      const len=us.map(u=>+(u.msz.z*u.baseScale).toFixed(3)), maps=new Set(us.map(u=>u.model.getObjectByName('tank_hull').material.map.uuid)).size;
      const l=[0,1,2].map(L=>{m.setLod(L);let n=0;['tank_hull','tank_turret','tank_barrel','tank_mg'].forEach(k=>{const g=m.getObjectByName(k).geometry;n+=(g.index?g.index.count:g.attributes.position.count)/3});return n});m.setLod(0);
      const z0=bar.position.z, ok=m.fire(); m.updateFire(.07); const back=z0-bar.position.z; m.updateFire(2); const rest=bar.position.z-z0;
      us[1].model.setAim(55); us[2].model.fire(); us[2].model.updateFire(.06);
      battle.cam.panTo(0,0,.1); return {len,maps,l,ok,back:+back.toFixed(3),rest:+rest.toFixed(3)}}""")
    print(r); pg.wait_for_timeout(2500); pg.screenshot(path='/tmp/mdtank.png', clip={'x': 180, 'y': 90, 'width': 400, 'height': 200})
    assert all(abs(x - 1.85) < .02 for x in r['len']) and r['maps'] == 4 and r['l'] == [10452, 7396, 5100] and r['ok'] and r['back'] > .07 and r['rest'] == 0 and not errs, (r, errs)
    b.close(); print('smoke-mdtank OK')
