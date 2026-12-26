"""2.04 船坞冒烟：有海的种子放两座 Blender 船坞、栈桥不外拉、驻军挂浮台、换阵营贴图、点击弹「即将开放」。需先在 8099 起静态服务。"""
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
            assert len(r) in (0, 2) and all(d['m']['z'] <= .12 for d in r), r
            if r:
                c = r[0]['cell']
                s = await pg.evaluate("""c=>{const w=battle.world, o=w.scene.children.find(o=>o.name==='bld_dockyard_glb'&&Math.round(o.position.x/2)===c[0]&&Math.round(o.position.z/2)===c[1]), g=o.userData.hqGlb;
                  const a=g.pontoon.visible; w.addUnit({k:'inf',type:'inf',team:'red',c,face:0,id:'d1',name:'d1'}); const b=g.pontoon.visible; w.removeUnit('d1',false);
                  const m=g.mat.map.uuid; w.setBuildingOwner(c,'blue'); return [a,b,g.pontoon.visible,m!==g.mat.map.uuid]}""", c)
                assert s == [False, True, False, True], s
        await pg.goto(URL + '4'); await pg.wait_for_function('window.battle && window.battle.world', timeout=90000)
        await pg.evaluate("""()=>{const w=battle.world;w.scene.children.filter(o=>o.name==='bld_dockyard_glb').forEach((o,i)=>w.addUnit({k:i?'tank':'inf',type:i?'heavy':'inf',team:'red',c:[Math.round((o.position.x)/2),Math.round(o.position.z/2)],face:0,id:'d'+i,name:'d'+i}))}""")
        first = None
        for a in [0, 1.57, 3.14, 4.71]:   # 转视角：驻军位置不能动，高度要在浮台上
            await pg.evaluate('a=>battle.world.apply(a)', a)
            pos = await pg.evaluate("()=>['d0','d1'].map(n=>{const h=battle.world.scene.getObjectByName(n);return [h.position.x,h.position.y,h.position.z,h.scale.x].map(v=>+v.toFixed(2))})")
            first = first or pos
            assert all(abs(p[i] - f[i]) < .02 for p, f in zip(pos, first) for i in (0, 2, 3)) and all(abs(p[1] - .09) < .06 for p in pos), (a, pos, first)
        print('驻军', first)
        assert total, '六个种子都没放出船坞'
        assert not errs, errs
        await br.close(); print('smoke-dock OK')
asyncio.run(main())
