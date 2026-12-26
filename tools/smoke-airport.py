"""2.05 机场冒烟：每张图两座 Blender 机场、换阵营贴图、陆军能进驻。需先在 8099 起静态服务。"""
import asyncio
from playwright.async_api import async_playwright
URL = 'http://127.0.0.1:8099/index.html?go=battle&units=1&debug=1&weather=off&seed='
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await br.new_page(viewport={'width': 874, 'height': 402})
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        for seed in range(1, 5):
            await pg.goto(URL + str(seed)); await pg.wait_for_function('window.battle && window.battle.world', timeout=90000)
            s = await pg.evaluate("""()=>{const w=battle.world, l=w.scene.children.filter(o=>o.name==='bld_airport_glb'); if(l.length!==2) return l.length;
              const o=l[0], g=o.userData.hqGlb, c=[Math.round(o.position.x/2),Math.round(o.position.z/2)], m=g.mat.map.uuid;
              w.addUnit({k:'inf',type:'inf',team:'red',c,face:0,id:'d1',name:'d1'}); w.removeUnit('d1',false); w.setBuildingOwner(c,'blue'); return m!==g.mat.map.uuid}""")
            assert s is True, (seed, s)
        assert not errs, errs
        await br.close(); print('smoke-airport OK')
asyncio.run(main())
