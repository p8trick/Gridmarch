"""1.87 新总部冒烟：素材加载、阵营贴图、步兵挤开 / 车辆隐藏、窗灯与信号灯、关掉开关退回旧模型。需先在 8099 起静态服务。"""
import asyncio, sys
from playwright.async_api import async_playwright
URL = 'http://127.0.0.1:8099/index.html?go=battle&seed=1&units=1&debug=1&weather=off'
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await br.new_page(viewport={'width': 874, 'height': 402}, device_scale_factor=2)
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_function('window.battle && window.battle.world', timeout=60000)
        info = await pg.evaluate('''()=>{const w=battle.world; let s=w.scene; const L=[]; s.traverse(o=>{if(o.name==='bld_hq_glb')L.push(o)});
          return L.map(o=>({pos:[o.position.x,o.position.z],map:o.userData.hqGlb.mat.map.uuid,em:o.userData.hqGlb.mat.emissiveIntensity}))}''')
        print(info)
        assert len(info) == 2 and info[0]['map'] != info[1]['map']
        st = await pg.evaluate("""()=>{const w=battle.world, get=()=>{let r;w.scene.traverse(o=>{if(o.name==='bld_hq_glb'&&o.position.x>0)r=o});return r};
          const h=get(), P=h.userData.hqGlb.props, c=[8,-2], xs=()=>P.map(p=>[p.visible,+p.userData.tgt[0].toFixed(3)]), out={empty:xs()};
          let u=w.addUnit({k:'inf',type:'inf',team:'red',c,face:0,name:'t1'}); out.inf=xs(); w.removeUnit(u.spec.name,false);
          const m0=h.userData.hqGlb.mat.map.uuid; w.setBuildingOwner(c,'blue'); out.swap=m0!==h.userData.hqGlb.mat.map.uuid; w.setBuildingOwner(c,'red');
          w.playCapture(c,{team:'blue',from:'red',f0:0,f1:.5,need:20,done:false}); return out}""")
        print(st)
        assert st['swap'] and st['inf'][0][1] < st['empty'][0][1] and st['inf'][1][1] > st['empty'][1][1]
        await pg.reload(); await pg.wait_for_function('window.battle && window.battle.world', timeout=60000)
        hid = await pg.evaluate("""()=>{const w=battle.world; w.addUnit({k:'tank',type:'medium',team:'red',c:[8,-2],face:0,name:'t2'});let r;w.scene.traverse(o=>{if(o.name==='bld_hq_glb'&&o.position.x>0)r=o});return r.userData.hqGlb.props.every(p=>!p.visible)}""")
        assert hid
        await pg.wait_for_timeout(3000)
        assert not errs, errs
        await pg.goto(URL + '&glbb=0'); await pg.wait_for_function('window.battle && window.battle.world', timeout=60000)
        assert await pg.evaluate("()=>{let n=0;battle.world.scene.traverse(o=>{if(o.name==='bld_hq_glb')n++});return n}") == 0
        assert not errs, errs
        await br.close(); print('smoke-hqglb OK')
asyncio.run(main())
