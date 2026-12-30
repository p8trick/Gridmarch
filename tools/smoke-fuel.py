"""2.26 燃料冒烟：战场能开、菜单有开关、角标已移除。需先在 8099 起静态服务。"""
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b=p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader']);g=b.new_page(viewport={'width':760,'height':380});errs=[]
    g.on('pageerror',lambda e:errs.append(str(e)));g.on('console',lambda m:m.type=='error' and errs.append(m.text))
    g.goto('http://127.0.0.1:8099/index.html?go=battle&seed=7&units=1&idle=0&weather=off',timeout=60000);g.wait_for_function('window.battle&&window.battle.world',timeout=90000);g.wait_for_timeout(2000)
    r=g.evaluate("""()=>({menu:!!document.getElementById('pFuelSt'),api:typeof battle.world.setFuel})""")
    print(r);assert r=={'menu':True,'api':'undefined'} and not errs,(r,errs);b.close();print('smoke-fuel OK')
