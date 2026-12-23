"""1.93 新树木冒烟：实例批建立、单位进林时树被挤开 / 离开复原、&glbb=0 退回旧树。需先在 8099 起静态服务。"""
import asyncio
from playwright.async_api import async_playwright
URL = 'http://127.0.0.1:8099/index.html?go=battle&seed=1&debug=1&weather=off&idle=0'
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await br.new_page(viewport={'width': 874, 'height': 402}, device_scale_factor=2)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.battle && window.battle.world', timeout=60000)
        r = await pg.evaluate('''()=>{const w=battle.world, L=w.scene.children.filter(o=>o.name.startsWith('foliage_'));
          return {sp:L.map(o=>o.name.slice(8)), n:L.reduce((s,o)=>s+o.count,0), all:w.trees.length}}''')
        print(r); assert r['sp'] and r['n'] == r['all']
        # 找一格树最多的林地
        cell = await pg.evaluate('''()=>{const c={}; for(const t of battle.world.trees){const k=t.hcx+','+t.hcz;c[k]=(c[k]||0)+1}
          return Object.entries(c).filter(e=>e[1]>=4).map(e=>e[0].split(',').map(Number)).sort((a,b)=>Math.hypot(...a)-Math.hypot(...b))[0]}''')
        await pg.evaluate(f"()=>{{battle.cam.cells=4; battle.cam.cellsGoal=4; battle.cam.panTo({cell[0]*2},{cell[1]*2},.01)}}")
        await pg.wait_for_timeout(5000); await pg.screenshot(path='/tmp/t0.png', clip={'x': 237, 'y': 40, 'width': 400, 'height': 320})
        await pg.evaluate(f"()=>battle.world.addUnit({{k:'tank',type:'medium',team:'red',c:{cell},face:0,id:'t',name:'t'}})")
        await pg.wait_for_timeout(5000); await pg.screenshot(path='/tmp/t1.png', clip={'x': 237, 'y': 40, 'width': 400, 'height': 320})
        moved = await pg.evaluate("()=>battle.world.trees.filter(t=>Math.hypot(t.cx-t.x,t.cz-t.z)>.05).length")
        await pg.evaluate("()=>{battle.world.removeUnit('t',false); battle.world.addUnit({k:'tank',type:'light',team:'red',c:[0,0],face:0,id:'z',name:'z'})}"); await pg.wait_for_timeout(4000)
        back = await pg.evaluate("()=>battle.world.trees.filter(t=>Math.hypot(t.cx-t.x,t.cz-t.z)>.05).length")
        print('moved', moved, 'back', back); assert moved > 0 and back < moved
        await pg.set_viewport_size({'width': 874, 'height': 402})
        await pg.evaluate("()=>{battle.cam.cells=11; battle.cam.cellsGoal=11}"); await pg.wait_for_timeout(6000); await pg.screenshot(path='/tmp/far.png')
        await pg.goto(URL + '&glbb=0'); await pg.wait_for_function('window.battle && window.battle.world', timeout=60000)
        assert await pg.evaluate("()=>battle.world.scene.children.filter(o=>o.name.startsWith('foliage_')).length") == 0
        assert not errs, errs
        await br.close(); print('smoke-trees OK')
asyncio.run(main())
