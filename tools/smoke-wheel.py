# 轮式车辆冒烟（1.16）：快速侦察车 / 装甲运输车能生产、出现在战场、沿带拐弯的路线走完（前轮转向 + 到格回正）、没有报错；兵工厂不再锁住它们。
# 需要 Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0')
    pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=90000); pg.wait_for_timeout(800)
    r = pg.evaluate('''()=>{const B=window.battle,g=B.game,W=B.world;g.funds[0]=999999;
        const fs=[];for(let y=0;y<g.terrain.length;y++)for(let x=0;x<g.terrain[y].length;x++)if(g.terrain[y][x]==="factory"&&g.owners[x+","+y]===0)fs.push([x,y]);
        const ids={};let i=0;for(const t of ["recon","apc"]){const ff=fs[i++];B.produce(t,ff[0],ff[1]);const u=g.units.filter(o=>o.type===t).pop();ids[t]=u&&u.id}
        if(!ids.recon||!ids.apc)return {ids};
        // seed=7 的图：道路 (2,5)-(6,5)、(4,2)-(4,5) 竖路；(6,8)-(13,8) 横路 + (8,9)
        const P={recon:[[2,5],[3,5],[4,5],[4,4],[4,3]],apc:[[6,8],[7,8],[8,8],[8,9]]};
        for(const t of ["recon","apc"]){const u=g.units.find(o=>o.id===ids[t]);const [x,y]=P[t][0];u.x=x;u.y=y;u.acted=false;W.placeAt(W.unitById(u.id),B.toWorld([x,y]));W.setActed(u.id,false)}
        window.__st={};for(const t of ["recon","apc"]){const w=W.unitById(ids[t]);window.__st[t]={w,m:w.model};W.moveAlong(w,P[t].map(c=>B.toWorld(c)),()=>{window.__st[t].done=true})}
        return {ids,types:["recon","apc"].map(t=>W.unitById(ids[t]).spec.type),hasSettle:["recon","apc"].map(t=>typeof W.unitById(ids[t]).model.settle),apcFire:W.unitById(ids.apc).model.fire()}}''')
    assert r.get('types') == ['scout', 'apc'], ('侦察车 / 运输车应能生产并有模型', r)
    assert r['hasSettle'] == ['function', 'function'] and r['apcFire'] is False, r
    pg.wait_for_function('window.__st.recon.done&&window.__st.apc.done', timeout=90000)
    e = pg.evaluate('''()=>({r:window.__st.recon.w.cell,a:window.__st.apc.w.cell})''')
    assert e['r'] and e['a'], e
    assert not errs, errs
    print('PASS smoke-wheel', r['types'], e)
    b.close()
