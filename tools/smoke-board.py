"""2.15 登车 / 下车缩放与占领弹跳冒烟。需先在 8099 起静态服务。"""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader']); pg = b.new_page(viewport={'width': 600, 'height': 360}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto('http://127.0.0.1:8099/index.html?go=battle&seed=7&units=1&idle=0&weather=off', timeout=60000)
    pg.wait_for_function('window.battle && window.battle.world', timeout=90000); pg.wait_for_timeout(2000)
    r = pg.evaluate("""async()=>{const w=battle.world, wait=ms=>new Promise(r=>setTimeout(r,ms));
      w.addUnit({k:'tank',type:'apc',team:'blue',c:[0,0],face:0,id:'zza',name:'zza'}); w.addUnit({k:'inf',team:'blue',c:[0,1],face:0,id:'zzi',name:'zzi'});
      const a=w.unitById('zza'), i=w.unitById('zzi'), base=i.baseScale, log=[]; let done=false;
      w.loadInto('zzi','zza',[[0,1]],{onDone:()=>done=true});
      for(let n=0;n<600&&!done;n++){await wait(50); const alive=w.units.includes(i); log.push([alive, +(i.holder.scale.x/base).toFixed(2), +(-a.model.children[1].rotation.y).toFixed(2), !!i.dying]);}
      let out=null; w.unloadFrom('zza',{k:'inf',team:'blue',c:[0,0],face:0,id:'zzj',name:'zzj'},[0,1],{onDone:()=>out=1});
      const grow=[]; for(let n=0;n<600&&!out;n++){await wait(50); const j=w.unitById('zzj'); if(j) grow.push(+(j.holder.scale.x/j.baseScale).toFixed(2));}
      const hq=w.scene.children.find(o=>o.userData.hqGlb), c=[Math.round(hq.position.x/2),Math.round(hq.position.z/2)], s0=hq.scale.y, ys=[]; let cap=false;
      w.playCapture(c,{team:'blue',from:'neutral',f0:.5,f1:1,need:20,done:true},()=>cap=true);
      for(let n=0;n<600&&!cap;n++){await wait(50); ys.push(hq.scale.y/s0);}
      return {done, gone:!w.units.includes(i), minScale:Math.min(...log.filter(l=>l[0]).map(l=>l[1])), dying:log.some(l=>l[3]), closedEarly:log.some((l,n)=>l[0]&&n&&l[2]<log[n-1][2]-.01), out, grow:[Math.min(...grow),grow.at(-1)], cap, bounce:[+Math.min(...ys).toFixed(2),+Math.max(...ys).toFixed(2),+(hq.scale.y/s0).toFixed(3)]}}""")
    print(r)
    assert r['done'] and r['gone'] and not r['dying'] and not r['closedEarly'] and r['out'] and r['cap'] and r['bounce'][1] > 1.02 and r['bounce'][2] == 1 and not errs, (r, errs)
    b.close(); print('smoke-board OK')
