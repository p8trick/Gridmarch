# 主页冒烟（2.37）：分层菜单、单人 / 同屏分开存档、继续、覆盖确认。先在 8099 起 http.server。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
    pg = b.new_page(viewport={'width': 874, 'height': 402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto('http://localhost:8099/index.html')
    def tap(i): pg.click(f'#menu .item[data-id={i}]')
    def battle(): pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=90000); pg.wait_for_timeout(1000)
    def leave(): pg.evaluate("()=>{delete window.__x;const h=document.querySelector('#battle [data-act=home]');h.click()}"); pg.wait_for_selector('#menu', state='visible')
    for mode, path, key in (('single', ['single'], 'gridmarch.save'), ('hot', ['multi', 'hot'], 'gridmarch.save.hot')):
        for i in path: tap(i)
        tap('new')
        if mode == 'hot':
            tap('red'); tap('money')
            assert pg.evaluate("[...document.querySelectorAll('#menu .item')].every(e=>{const r=e.getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})"), '设置页超出屏幕'
            tap('go')
        battle(); assert pg.evaluate('window.battle.game.config.aiSides') == [1], mode
        leave(); assert pg.evaluate(f"!!localStorage.getItem('{key}')"), key
    tap('continue'); battle(); assert pg.evaluate('window.battle.game.config.aiSides') == [1]; leave()
    tap('single'); tap('new'); assert pg.locator('#menu .item[data-id=yes]').count() == 1; tap('back'); tap('continue'); battle()
    assert pg.evaluate('window.battle.game.config.ai') is True and not errs, errs
    print('PASS smoke-home'); b.close()
