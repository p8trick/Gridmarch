# 建筑动画冒烟测试（1.28；同 smoke-attack.py：Playwright + 无头 Chromium，先 python3 -m http.server 8099 放后台）：
# ① 有主的兵工厂烟囱冒烟，本回合生产过的冒得更勤（平均同时可见的烟团 ≥ 平常 ×1.5）；无主的不冒；② 小城市窗灯忽明忽暗：两组窗户各自有亮有灭，且不同时全亮（1.30：总部 / 大城市整栋一组 + 大门不亮 + 附楼同步；河流流向属性）；③ 树高默认 0.86；④ 关掉待机动画后烟散、灯灭。
from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width':874,'height':402}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.goto('http://localhost:8099/index.html?go=battle&seed=1&units=1&idle=0&glbb=0'); pg.wait_for_function('window.battle && window.battle.world && !document.querySelector("#loading")', timeout=120000); pg.wait_for_timeout(800)
    assert abs(pg.evaluate('()=>window.battle.world.state.treeK') - .86) < 1e-6, '树高默认 0.86'
    r = pg.evaluate('''()=>{const w=window.battle.world,an=w.animate;w.animate=()=>{};w.setIdle(true);
      const facs=w.buildings.filter(x=>x.type==='bld_factory'),owned=facs.filter(x=>x.owner&&x.owner!=='neutral'),neut=facs.filter(x=>!x.owner||x.owner==='neutral');
      const fx=owned[0];const FC=[0x9a9da2,0x6f7378],cnt=()=>w.scene.children.filter(o=>o.isMesh&&o.visible&&o.renderOrder===5&&FC.includes(o.material.color.getHex())).length;   // 只数兵工厂烟囱的烟（车辆排气是浅灰 0xcfd2d6）
      const run=(T0,secs)=>{let sum=0,n=0;for(let k=0;k<secs*15;k++){for(const q of w.buildings)q.visual.visible=true;an(T0+k/15);sum+=cnt();n++}return sum/n};
      // 只留一个有主兵工厂冒烟，别的兵工厂先设成无主，免得数混
      const saved=facs.map(x=>x.owner);for(const x of facs)if(x!==fx)x.owner='neutral';
      w.setBuilt([]);const normal=run(100,30);for(const q of w.scene.children)if(q.isMesh&&q.renderOrder===5)q.visible=false;
      w.setBuilt([fx.cell[0]+','+fx.cell[1]]);const busy=run(200,30);
      facs.forEach((x,i)=>x.owner=saved[i]);
      // 无主不冒：把它设成无主再跑
      for(const x of facs)x.owner='neutral';w.setIdle(false);w.setIdle(true);const none=run(300,10);facs.forEach((x,i)=>x.owner=saved[i]);
      // 窗灯
      const cities=w.buildings.filter(x=>x.glow&&!x.hq&&!x.large);let on=[0,0],off=[0,0],both=0,total=0,edges=0,prevOn=false;
      for(let k=0;k<60*15;k++){for(const q of w.buildings)q.visual.visible=true;an(400+k/15);const c=cities[0];for(let g=0;g<2;g++){const o=c.glow[g].material.opacity;if(o>.5)on[g]++;if(o<.05)off[g]++}const o0=c.glow[0].material.opacity>.5;if(o0&&!prevOn)edges++;prevOn=o0;if(c.glow[0].material.opacity>.5&&c.glow[1].material.opacity>.5)both++;total++}
      // 总部：窗灯更稳（亮的时间占多数）+ 屋顶信号灯约 2.5 秒一闪
      const hq=w.buildings.find(x=>x.hq&&x.beacon);let hqOn=0,hqN=0,pulses=0,pv=false;
      for(let k=0;k<20*15;k++){for(const q of w.buildings)q.visual.visible=true;an(600+k/15);if(hq.glow[0].material.opacity>.5)hqOn++;hqN++;const hv=hq.beacon.halo.material.opacity>.3;if(hv&&!pv)pulses++;pv=hv}
      // 1.30：总部 / 大城市窗灯整栋一组（一起亮一起灭），大门不透光；大城市附楼窗灯与主楼同步
      const hq1=w.buildings.find(x=>x.hq),lg=w.buildings.find(x=>x.large);const hqWin=hq1.visual.getObjectByName('building').userData.windows;
      const hqSingle=hq1.glow.length===1&&hqWin.some(q=>q.door)&&hq1.glow[0].geometry.attributes.position.count===(hqWin.filter(q=>!q.door).length*4);
      let sync=true,annexOn=0;for(let k=0;k<30*15;k++){for(const q of w.buildings)q.visual.visible=true;an(700+k/15);const o=lg.glow[0].material.opacity;for(const a of lg.glowAnnex)if(Math.abs(a.material.opacity-o)>1e-9)sync=false;if(o>.5)annexOn++}
      const lgOk=lg.glow.length===1&&lg.glowAnnex.length===2&&sync&&annexOn>40&&annexOn<30*15-40;
      // 1.34 河流流向：流向图（R=沿河坐标 s，往下游增大）；种子 1 的左河没有入海口，按北→南流，s 随 z 增大；待机动画开关控制重画
      const fl=w.flow,wf0=w.wfx;let flowInfo={on:fl.on};
      if(fl.on){const tx=wf0.u.uFlow.value,fd=tx.image.data,W2=tx.image.width,bx=wf0.u.uBox.value,RES=5,HF=window.battle.THREE.DataUtils.fromHalfFloat;let n=0,sx=0,sy=0,sxx=0,sxy=0;
        for(const [cx,cz] of w.water.board){if(w.water.typeAt(cx,cz)!=='river'||cx>0)continue;const i=Math.floor((cx*2-bx.x)*RES),j=Math.floor((cz*2-bx.y)*RES),sv=HF(fd[(j*W2+i)*4]),z=cz*2;n++;sx+=z;sy+=sv;sxx+=z*z;sxy+=z*sv}
        const slope=(n*sxy-sx*sy)/(n*sxx-sx*sx);flowInfo={on:true,n,slope};w.setIdle(true);flowInfo.tickOn=w.flowTick(5);w.setIdle(false);flowInfo.tickOff=w.flowTick(6);}
      // 1.34 水面：几何已换成每个水格一个四边形（海 + 河面共几百个三角形）；距离图（R 离海岸 / A 离河岸）；待机开关；风格开关
      const wf=w.wfx;let waterInfo={on:wf.on};
      if(wf.on){const tex=wf.u.uSdf.value,d=tex.image.data,N=tex.image.width*tex.image.height;let nearSea=0,nearRiver=0;for(let k=0;k<N;k++){if(d[k*4]<255*.1)nearSea++;if(d[k*4+3]<255*.1)nearRiver++}
        w.setIdle(true);const tOn=w.waterTick(3);const act1=wf.u.uAct.value;w.setIdle(false);const tOff=w.waterTick(4);
        w.setWaterStyle(1);const st1=wf.u.uStyle.value;w.setWaterStyle(2);const st2=wf.u.uStyle.value;
        waterInfo={on:true,seg:wf.stats.segments,river:wf.stats.river,seaTri:wf.stats.seaTri,riverTri:wf.stats.riverTri,seaTriOld:wf.stats.seaTriOld,nearSea,nearRiver,tOn,tOff,act1,act0:wf.u.uAct.value,mats:wf.mats.length,st1,st2};}
      w.setIdle(false);const lightsOff=cities.every(c=>c.glow.every(m=>!m.visible&&m.material.opacity===0));const puffs=w.scene.children.filter(o=>o.isMesh&&o.visible&&o.renderOrder===5).length;
      w.animate=an;return {hqSingle,lgOk,flowInfo,waterInfo,edges,hq:!!hq,hqDuty:hqOn/hqN,pulses,owned:owned.length,cities:cities.length,normal,busy,none,on,off,both,total,lightsOff,puffs,chim:!!fx.chimney}}''')
    print(r)
    assert r['owned'] >= 1 and r['chim'], '应有有主的兵工厂且带烟囱口标记'
    assert r['normal'] > .5 and r['busy'] > r['normal'] * 1.5, ('生产过的兵工厂应冒得更勤更浓', r['normal'], r['busy'])
    assert r['none'] < .1, ('无主的兵工厂不冒烟', r['none'])
    assert r['edges'] >= 6, ('城市窗灯周期应 ≤10 秒（60 秒内至少 6 个亮起沿）', r['edges'])
    assert r['hq'] and r['hqDuty'] > .5 and 6 <= r['pulses'] <= 9, ('总部：窗灯亮的时间占多数、信号灯约 2.5 秒一闪（20 秒 ≈ 8 次）', r['hq'], r['hqDuty'], r['pulses'])
    assert r['cities'] >= 2 and min(r['on']) > 60 and min(r['off']) > 60 and r['both'] < r['total'] * .35, ('窗灯：两组都有亮有灭，且不会长时间同时全亮', r)
    assert r['hqSingle'], '总部窗灯只有一组且排除了大门玻璃'
    assert r['lgOk'], '大城市窗灯一组 + 两栋附楼窗灯同步、有亮有灭'
    wi = r['waterInfo']
    if wi['on']: assert wi['seg'] > 100 and wi['seaTri'] < 400 and wi['seaTriOld'] > 10 * wi['seaTri'] and wi['nearSea'] > 100 and wi['tOn'] and not wi['tOff'] and wi['act1'] == 1 and wi['act0'] == 0 and wi['st1'] == 1 and wi['st2'] == 2, ('水面：几何减面 / 距离图 / 待机开关 / 风格开关', wi)
    fi = r['flowInfo']
    if fi['on']: assert fi['n'] >= 5 and fi['slope'] > 0.3 and fi['tickOn'] and not fi['tickOff'], ('河流流向（种子 1 的左河 s 随 z 增大）/ 待机动画开关', fi)
    assert r['lightsOff'] and r['puffs'] == 0, '关掉待机动画后灯灭、烟散'
    assert not errs, errs
    print('建筑动画冒烟测试通过', 'errors:', errs); b.close()
