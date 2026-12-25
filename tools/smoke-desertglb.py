# 1.98 Blender 沙漠冒烟：单批建立、沙丘高度、单位挤开点缀并归位、&glbb=0 退回旧沙漠。需先在 8099 起静态服务。
from playwright.sync_api import sync_playwright
import base64
URL = 'http://127.0.0.1:8099/index.html?go=battle&seed=1&debug=1&weather=off&idle=0'
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e.stack)[:900]))
    pg.goto(URL); pg.wait_for_function('window.battle && window.battle.world', timeout=120000); pg.wait_for_timeout(2000)
    r = pg.evaluate('''()=>{const b=battle,w=b.world,T=b.THREE,m=w.scene.getObjectByName('desert_glb'),{dunes,props}=m.userData;
      const t=props[0], c=[t.cx,t.cz]; w.addUnit({k:'tank',type:'heavy',team:'red',c,face:0,id:'h',name:'h'});
      const moved=Math.hypot(t.x-t.bx,t.z-t.bz), y=w.groundY(c[0],c[1]); w.removeUnit('h',false); const back=Math.hypot(t.x-t.bx,t.z-t.bz);
      const cam=new T.PerspectiveCamera(32,1.6,.1,500);cam.position.set(t.x+1,7,t.z+7);cam.lookAt(t.x,0,t.z);const rd=b.renderer,old=rd.getSize(new T.Vector2()),pr=rd.getPixelRatio();rd.setPixelRatio(1);rd.setSize(640,400,false);cam.updateMatrixWorld();rd.render(w.scene,cam);const img=rd.domElement.toDataURL();rd.setPixelRatio(pr);rd.setSize(old.x,old.y,false);
      return {dunes:dunes.length,props:props.length,moved,back,y,img}}''')
    open('/tmp/ds_s.png', 'wb').write(base64.b64decode(r.pop('img').split(',')[1])); print(r)
    assert r['dunes'] > 0 and r['moved'] > .05 and r['back'] < .01
    pg.goto(URL + '&glbb=0'); pg.wait_for_function('window.battle && window.battle.world', timeout=120000)
    assert not pg.evaluate("()=>!!battle.world.scene.getObjectByName('desert_glb')")
    assert not errs, errs; b.close(); print('smoke-desertglb OK')
