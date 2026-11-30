# 点击判定冒烟（1.11）：点在哪个格子的地面范围内就算哪一格（山峰在画面上凸进邻格不影响判定）。
# 对每座山：它北 / 南 / 东 / 西四个邻格（不是山的）各取格内多个地面点（含最靠近山的那一侧），投影到屏幕再用 cellFromRay 反求，必须回到原格；山格自己的中心附近也必须回到山格。
# 需要 Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0')
    pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=90000); pg.wait_for_timeout(800)
    r = pg.evaluate('''()=>{const B=window.battle,W=B.world,T=B.THREE,cam=B.cam.cam,rc=new T.Raycaster();cam.updateMatrixWorld();
        const mt=new Set();W.mountain.children.forEach(h=>mt.add(Math.round(h.position.x/2)+","+Math.round(h.position.z/2)));
        let tot=0,bad=0;const sample=[];
        const test=(cx,cz,ox,oz)=>{const v=new T.Vector3(cx*2+ox,0,cz*2+oz).project(cam);if(Math.abs(v.x)>1||Math.abs(v.y)>1)return;
          rc.setFromCamera(new T.Vector2(v.x,v.y),cam);const c=W.cellFromRay(rc.ray);tot++;if(c[0]!==cx||c[1]!==cz){bad++;if(sample.length<6)sample.push([cx,cz,ox,oz,c])}};
        for(const k of mt){const [mx,mz]=k.split(",").map(Number);
          for(const [dx,dz] of [[0,-1],[0,1],[1,0],[-1,0]]){const cx=mx+dx,cz=mz+dz;if(mt.has(cx+","+cz))continue;
            for(const ox of [-.8,0,.8])for(const oz of [-.8,-.4,0,.4,.8])test(cx,cz,ox,oz)}
          for(const ox of [-.5,0,.5])for(const oz of [-.5,0,.5])test(mx,mz,ox,oz)}
        return {tot,bad,sample}}''')
    assert r['tot'] > 100 and r['bad'] == 0, ('点击判定不按格子地面范围', r)
    assert not errs, errs
    print('PASS smoke-pick', r)
    b.close()
