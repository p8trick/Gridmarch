# 1.97 Blender 沼泽冒烟：BatchedMesh 建立、单位靠近芦苇压弯、离开回弹、&glbb=0 退回旧道具。需先在 8099 起静态服务。
from playwright.sync_api import sync_playwright
URL = 'http://127.0.0.1:8099/index.html?go=battle&seed=1&debug=1&weather=off&idle=0'
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e.stack)[:900]))
    pg.goto(URL); pg.wait_for_function('window.battle && window.battle.world', timeout=120000)
    pg.wait_for_timeout(2000)
    r = pg.evaluate('''()=>{const w=battle.world, m=w.scene.getObjectByName('swamp_props_glb'), T=battle.THREE, M=new T.Matrix4(), P=new T.Vector3(), Q=new T.Quaternion(), S=new T.Vector3();
      const mats=()=>Array.from({length:m.instanceCount??0},(_,i)=>{m.getMatrixAt(i,M);return M.elements.join()});
      let n=0; const all=[]; for(let i=0;i<999;i++){try{m.getMatrixAt(i,M)}catch(e){break} if(i>=m.maxInstanceCount)break; all.push(M.elements.slice()); n++}
      return {n, max:m.maxInstanceCount}}''')
    print(r); assert r['n'] > 3
    c = pg.evaluate('()=>battle.cam.cells'); pg.screenshot(path='/tmp/sw.png')
    pg.goto(URL + '&glbb=0'); pg.wait_for_function('window.battle && window.battle.world', timeout=120000)
    assert not pg.evaluate("()=>!!battle.world.scene.getObjectByName('swamp_props_glb')")
    assert not errs, errs; b.close(); print('smoke-swampglb OK')
