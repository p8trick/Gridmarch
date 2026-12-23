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
          let u=w.addUnit({k:'inf',type:'inf',team:'red',c,face:0,id:'t1',name:'t1'}); out.inf=xs(); w.removeUnit(u.spec.id,false);
          const m0=h.userData.hqGlb.mat.map.uuid; w.setBuildingOwner(c,'blue'); out.swap=m0!==h.userData.hqGlb.mat.map.uuid; w.setBuildingOwner(c,'red');
          w.playCapture(c,{team:'blue',from:'red',f0:0,f1:.5,need:20,done:false}); return out}""")
        print(st)
        assert st['swap'] and st['inf'][0][1] < st['empty'][0][1] and st['inf'][1][1] > st['empty'][1][1]
        await pg.reload(); await pg.wait_for_function('window.battle && window.battle.world', timeout=60000)
        hid = await pg.evaluate("""()=>{const w=battle.world; w.addUnit({k:'tank',type:'medium',team:'red',c:[8,-2],face:0,name:'t2'});let r;w.scene.traverse(o=>{if(o.name==='bld_hq_glb'&&o.position.x>0)r=o});return r.userData.hqGlb.props.every(p=>!p.visible)}""")
        assert hid
        fac = await pg.evaluate("""()=>{const w=battle.world, L=[]; w.scene.children.forEach(o=>{if(o.name==='bld_factory_glb')L.push(o)});
          const f=L[0], c=[Math.floor(f.position.x/2), Math.floor(f.position.z/2)], g=f.userData.hqGlb, st=()=>({sz:g.body.scale.z, vis:g.props.map(p=>p.visible)}), out={n:L.length, chim:!!f.getObjectByName('chimney_top'), empty:st()};
          let u=w.addUnit({k:'inf',type:'inf',team:'red',c,face:0,id:'f1',name:'f1'}); out.inf=st(); w.removeUnit(u.spec.id,false);
          u=w.addUnit({k:'tank',type:'heavy',team:'red',c,face:0,id:'f2',name:'f2'}); out.tank=st(); w.removeUnit(u.spec.id,false); out.after=st(); return out}""")
        print(fac)
        assert fac['n'] > 0 and fac['chim'] and fac['inf'] == {'sz': 1, 'vis': [True, True]} and fac['tank'] == {'sz': .8, 'vis': [False, False]} and fac['after'] == fac['empty']
        await pg.wait_for_timeout(3000)
        city = await pg.evaluate("""()=>{const w=battle.world, L=w.scene.children.filter(o=>o.name==='bld_city_large_glb'), o=L[0], c=[Math.floor(o.position.x/2),Math.floor(o.position.z/2)], g=o.userData.hqGlb;
          const st=()=>({sz:g.body.scale.z, vis:g.props.map(p=>p.visible)}), out={n:L.length, empty:st()};
          w.addUnit({k:'inf',type:'inf',team:'red',c,face:0,id:'c1',name:'c1'}); out.inf=st(); w.removeUnit('c1',false);
          w.addUnit({k:'tank',type:'heavy',team:'red',c,face:0,id:'c2',name:'c2'}); out.tank=st(); w.removeUnit('c2',false); return out}""")
        print(city)
        small = await pg.evaluate("""()=>{const w=battle.world, L=w.scene.children.filter(o=>o.name==='bld_city_small_glb'), o=L[0], c=[Math.floor(o.position.x/2),Math.floor(o.position.z/2)], g=o.userData.hqGlb;
          w.addUnit({k:'tank',type:'heavy',team:'red',c,face:0,id:'s1',name:'s1'}); const out={n:L.length, sz:g.body.scale.z}; w.removeUnit('s1',false); out.after=g.body.scale.z; return out}""")
        print(small)
        assert small['n'] > 0 and small['sz'] == .8 and small['after'] == 1
        assert city['n'] > 0 and city['inf'] == {'sz': 1, 'vis': [False, False]} and city['tank'] == {'sz': .75, 'vis': [False, False]}
        assert not errs, errs
        await pg.goto(URL + '&glbb=0'); await pg.wait_for_function('window.battle && window.battle.world', timeout=60000)
        assert await pg.evaluate("()=>{let n=0;battle.world.scene.traverse(o=>{if(o.name==='bld_hq_glb')n++});return n}") == 0
        assert not errs, errs
        await br.close(); print('smoke-hqglb OK')
asyncio.run(main())
