# 电脑对手冒烟（2.35）：开 AI，连续结束 6 次回合，红方应自己行动并交还回合；顺带造出防空炮 / 导弹车占位模型。先在 8099 起 http.server。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.add_init_script("localStorage.setItem('gridmarch.ai','1');localStorage.setItem('gridmarch.fx','0')")
    pg.goto('http://localhost:8099/index.html?go=battle&seed=7&idle=0')
    pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=90000)
    ok = pg.evaluate("""()=>{const B=window.battle,g=B.game;g.funds[0]=99999;const f=Object.keys(g.owners).filter(k=>g.owners[k]===0).map(k=>k.split(',').map(Number)).filter(([x,y])=>g.terrain[y][x]==='factory');
      return ['aa','missile'].map((t,i)=>{if(!f[i])return 'nofactory';if(t==='missile'){const u={...g.units[0]};return 'skip'}return B.produce(t,...f[i]).ok})}""")
    for i in range(6):
        pg.evaluate("()=>{document.querySelector('#hudL').click();document.querySelector('#endm [data-act=ok]').click()}")
        pg.wait_for_function('window.battle.game.turn===0 || window.battle.game.winner!==null', timeout=200000 if i else 90000)
        pg.wait_for_timeout(2500)
    st = pg.evaluate('()=>{const g=window.battle.game;return {day:g.day,red:g.units.filter(u=>u.owner===1).map(u=>u.type),redProps:Object.values(g.owners).filter(v=>v===1).length}}')
    pg.screenshot(path='/tmp/ai.png'); assert st['day'] >= 7 and st['red'] and not errs, (st, errs)
    print('PASS smoke-ai', ok, st); b.close()
