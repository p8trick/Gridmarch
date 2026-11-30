# 多管火箭车冒烟（1.17）：兵工厂造一台 → 对红军单位放一次攻击：展开炮箱、转向目标、八管连射（八发都发射）、每发火箭安排落点爆炸、
# 攻击回调要等最后一发炸完才返回；攻击后炮箱保持展开；再让它走一小段：开始行驶时炮箱收起、前轮转向。页面不许有错误。出错直接 assert。
# 需要 Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&units=1&idle=0')
    pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=90000); pg.wait_for_timeout(800)
    r = pg.evaluate('''()=>{const B=window.battle,g=B.game,W=B.world;g.funds[0]=999999;let f=null;for(let y=0;y<g.terrain.length&&!f;y++)for(let x=0;x<g.terrain[y].length;x++)if(g.terrain[y][x]==="factory"&&g.owners[x+","+y]===0&&!g.units.some(u=>u.x===x&&u.y===y)){f=[x,y];break}
        B.produce("rocket",f[0],f[1]);const a=g.units.find(u=>u.type==="rocket"&&u.owner===0);if(!a)return {err:"not produced"};
        const e=g.units.find(o=>o.owner===1);const w=W.unitById(a.id);
        // 目标放在火箭车正前方 4 格（射程 3~5）
        const ex=a.x+4,ey=a.y;e.x=ex;e.y=ey;W.placeAt(W.unitById(e.id),B.toWorld([ex,ey]));W.setActed(a.id,false);
        const bb=new B.THREE.Box3().setFromObject(w.holder),sz=bb.getSize(new B.THREE.Vector3());
        return {id:a.id,eid:e.id,k:w.spec.k,type:w.spec.type,salvo:!!w.model.salvo,stowed:w.model.getAim().elevation,size:[+sz.x.toFixed(2),+sz.y.toFixed(2),+sz.z.toFixed(2)]}}''')
    assert 'id' in r and r['k'] == 'art' and r['type'] == 'mlrs' and r['salvo'], ('火箭车应能生产并带齐射接口', r)
    assert r['stowed'] == 0, ('出厂是收纳行军状态', r)
    pg.evaluate('''([id,eid])=>{const B=window.battle;window.__done=false;window.__t0=performance.now();B.world.playAttack(id,eid,()=>{window.__done=true;window.__dt=performance.now()-window.__t0},"howitzer")}''', [r['id'], r['eid']])
    pg.wait_for_timeout(3500); pg.screenshot(path='/tmp/rocket_fire.png')
    pg.wait_for_function('()=>window.__done===true', timeout=90000)
    st = pg.evaluate('''([id])=>{const u=window.battle.world.unitById(id),s=u.model.animationState();return {elev:u.model.getAim().elevation,shots:s.shots.length,remaining:s.remaining,active:u.model.fireState().active}}''', [r['id']])
    assert st['shots'] == 8 and st['remaining'] == 0, ('八管应全部发射', st)
    assert st['elev'] > 22, ('攻击后炮箱保持展开', st)
    # 行驶：开始行驶炮箱收起
    pg.evaluate('''([id])=>{const B=window.battle,u=B.world.unitById(id),c=[...u.cell];window.__mv=false;B.world.moveAlong(u,[c,[c[0]-1,c[1]],[c[0]-1,c[1]-1]].map(q=>q),()=>{window.__mv=true})}''', [r['id']])
    pg.wait_for_function('()=>window.__mv===true', timeout=90000)
    try: pg.wait_for_function('(id)=>window.battle.world.unitById(id).model.getAim().elevation===0', arg=r['id'], timeout=90000)   # 无头软件渲染帧率低，收起要走满 1.55 秒的动画时间
    except Exception: pass
    el = pg.evaluate('([id])=>window.battle.world.unitById(id).model.getAim().elevation', [r['id']])
    assert el == 0, ('行驶后炮箱应收起', el)
    assert not errs, errs
    print('PASS smoke-rocket', r['size'], st)
    b.close()
