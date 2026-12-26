"""2.04 船坞冒烟：有海的种子放两座 Blender 船坞、泊位在水上、驻军挂浮台、换阵营贴图、点击弹「即将开放」。需先在 8099 起静态服务。"""
import asyncio
from playwright.async_api import async_playwright
URL = 'http://127.0.0.1:8099/index.html?go=battle&units=1&debug=1&weather=off&seed='
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await br.new_page(viewport={'width': 874, 'height': 402}, device_scale_factor=2)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        total = 0
        for seed in range(1, 7):
            await pg.goto(URL + str(seed)); await pg.wait_for_function('window.battle && window.battle.world', timeout=90000)
            r = await pg.evaluate("""()=>battle.world.scene.children.filter(o=>o.name==='bld_dockyard_glb').map(o=>({cell:[Math.round(o.position.x/2),Math.round(o.position.z/2)],m:o.userData.dockMount}))""")
            print(seed, r); total += len(r)
            assert len(r) in (0, 2) and all(d['m']['bad'] == 0 for d in r), r
            if r:
                c = r[0]['cell']
                s = await pg.evaluate("""c=>{const w=battle.world, o=w.scene.children.find(o=>o.name==='bld_dockyard_glb'&&Math.round(o.position.x/2)===c[0]&&Math.round(o.position.z/2)===c[1]), g=o.userData.hqGlb;
                  const a=g.pontoon.visible; w.addUnit({k:'inf',type:'inf',team:'red',c,face:0,id:'d1',name:'d1'}); const b=g.pontoon.visible; w.removeUnit('d1',false);
                  const m=g.mat.map.uuid; w.setBuildingOwner(c,'blue'); return [a,b,g.pontoon.visible,m!==g.mat.map.uuid]}""", c)
                assert s == [False, True, False, True], s
        assert total, '六个种子都没放出船坞'
        assert not errs, errs
        await br.close(); print('smoke-dock OK')
asyncio.run(main())
