# 1.96 Blender 山脉冒烟：实例批建立、步兵进出山格切换驻扎形态、站位高 0.6、&glbb=0 退回旧山。需先在 8099 起静态服务。
from playwright.sync_api import sync_playwright
URL = 'http://127.0.0.1:8099/index.html?go=battle&seed=1&debug=1&weather=off&idle=0'
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e.stack)[:900]))
    pg.goto(URL); pg.wait_for_function('window.battle && window.battle.world', timeout=120000)
    r = pg.evaluate('''()=>{const w=battle.world, g=w.mountain.getObjectByName('mountains_glb');
      const n=s=>g.children.filter(m=>m.name.endsWith(s)).reduce((a,m)=>a+m.count,0);
      const nat=g.children.find(m=>m.name.endsWith('_Natural')&&m.count), e=nat.instanceMatrix.array, c=[Math.round(e[12]/2),Math.round(e[14]/2)];
      const before=[n('_Natural'),n('_Occupied')]; w.addUnit({k:'inf',type:'inf',team:'red',c,face:0,id:'m1',name:'m1'});
      const on=[n('_Natural'),n('_Occupied')], y=w.groundY(c[0],c[1]); w.removeUnit('m1',false);
      return {batches:g.children.length, before, on, after:[n('_Natural'),n('_Occupied')], y}}''')
    print(r)
    assert r['on'] == [r['before'][0] - 1, r['before'][1] + 1] and r['after'] == r['before'] and abs(r['y'] - .6) < .001
    pg.evaluate('()=>{battle.cam.cells=11; battle.cam.cellsGoal=11}'); pg.wait_for_timeout(5000); pg.screenshot(path='/tmp/mtn.png')
    pg.goto(URL + '&glbb=0'); pg.wait_for_function('window.battle && window.battle.world', timeout=120000)
    assert not pg.evaluate("()=>!!battle.world.mountain.getObjectByName('mountains_glb')")
    assert not errs, errs; b.close(); print('smoke-mtnglb OK')
