"""2.21 移动冒烟：简易影子出现 / 到站撤掉并恢复投影；步兵能走进城里（附楼让位）。需先在 8099 起静态服务。"""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader']); pg = b.new_page(viewport={'width': 760, 'height': 380}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
    pg.goto('http://127.0.0.1:8099/index.html?go=battle&seed=7&units=1&idle=0&weather=off', timeout=60000)
    pg.wait_for_function('window.battle && window.battle.world', timeout=90000); pg.wait_for_timeout(2000)
    r = pg.evaluate("""async()=>{const w=battle.world;
      const casters=m=>{let n=0;m.traverse(o=>{if(o.isMesh&&o.castShadow)n++});return n};
      const frame=()=>new Promise(r=>requestAnimationFrame(()=>r()));
      // 在一座城市旁放一个步兵，走进城里让附楼让位
      const t=battle.game.terrain,H=t.length,W=t[0].length; let u=null,dest=null,n=0;
      for(let y=0;y<H&&!u;y++)for(let x=0;x<W&&!u;x++){ if(!/city/.test(t[y][x]))continue;
        for(const [dx,dy] of [[1,0],[-1,0],[0,1],[0,-1]]){ const gx=Math.round(x-(W-1)/2-.01), gy=Math.round(y-(H-1)/2-.01), id='mv'+(n++);
          try{w.addUnit({k:'inf',team:'blue',c:[gx+dx,gy+dy],face:0,id,name:id})}catch(e){continue}
          const q=w.units.find(o=>o.spec.id===id); if(!q)continue; q.reach=null; if(w.moveTo(q,[gx,gy])){u=q;dest=[gx,gy];break} } }
      if(!u)return {dest:null,n};
      const before=casters(u.model); await frame(); await frame(); await frame();
      const during=casters(u.model), blob=w.scene.children.filter(o=>o.isMesh&&o.material.alphaMap&&o.visible).length;
      for(let i=0;i<600&&u.path;i++)await frame(); for(let i=0;i<60;i++)await frame();
      return {type:u.spec.type,dest,before,during,blob,after:casters(u.model),blobAfter:w.scene.children.filter(o=>o.isMesh&&o.material.alphaMap&&o.visible).length}}""")
    print(r, errs[:5])
    assert r['dest'] and r['before'] > 0 and r['during'] == 0 and r['blob'] == 1 and r['after'] == r['before'] and r['blobAfter'] == 0 and not errs, (r, errs)
    b.close(); print('smoke-move OK')
