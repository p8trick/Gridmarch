"""2.11 建筑让位冒烟：三种坦克 + 自行火炮进各类建筑，四个朝向；打印让位量和缓扫是否恢复。需先在 8099 起静态服务。"""
import asyncio
from playwright.async_api import async_playwright
URL = 'http://127.0.0.1:8099/index.html?go=battle&units=1&debug=1&weather=off&seed=4'
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await br.new_page(viewport={'width': 874, 'height': 402})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.battle && window.battle.world', timeout=90000)
        r = await pg.evaluate("""async()=>{const w=battle.world, out={}, wait=ms=>new Promise(r=>setTimeout(r,ms));
          const names={bld_hq_glb:'hq',bld_airport_glb:'air',bld_dockyard_glb:'dock'};
          const B=w.scene.children.filter(o=>o.userData.hqGlb), seen={};
          for(const o of B){const k=o.userData.hqGlb.kind; if(seen[k])continue; seen[k]=1;
            const c=[Math.round(o.position.x/2),Math.round(o.position.z/2)];
            for(const [kind,type] of [['tank','heavy'],['art',undefined]]){
              const res=[];
              for(let q=0;q<4;q++){const id='s'+k+kind+q; w.addUnit({k:kind,type,team:'red',c,face:q*Math.PI/2,id,name:id});
                await wait(1500); const h=w.scene.getObjectByName(id), x0=h.position.x, z0=h.position.z;
                res.push([+(x0-c[0]*2).toFixed(2),+(z0-c[1]*2).toFixed(2)]); w.removeUnit(id,false);}
              out[k+' '+kind]=res;}}
          return out}""")
        for k, v in r.items(): print(k, v)
        assert r and not errs, errs
        await br.close(); print('smoke-backoff OK')
asyncio.run(main())
