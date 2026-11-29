import * as THREE from 'three';
import {makeTools} from './geometry.js';
import {createColourBatcher} from './tank-batching.js';
import {createScoutMotion} from './scout-motion.js';
import {refineScout} from './scout-detail.js';
import {rebuildArmoredBody} from './scout-body.js';

export function createScout({faction='sand',performance=false}={}) {
  const root=new THREE.Group();root.name='Gridmarch_FastScout_V1_3';
  const palette={sand:['#c6a255','#e0bb6b','#94783e'],blue:['#426fb3','#6092d0','#2e4e80'],red:['#bd5147','#df7160','#873d36'],green:['#809344','#a3b65e','#5b6c32']};
  const mats={};
  const mat=(name,color,extra={})=>mats[name]=new THREE.MeshStandardMaterial({name,color,roughness:.84,metalness:.06,flatShading:true,...extra});
  mat('armor',palette.sand[0]);mat('light',palette.sand[1]);mat('shade',palette.sand[2]);
  mat('rubber','#25292d',{roughness:.97,metalness:0,flatShading:false});
  mat('tread','#34383d',{roughness:.97,metalness:0,flatShading:false});
  mat('dark','#23292d');mat('steel','#42494c');mat('hardware','#a59871');
  mat('olive','#636a4c');mat('oliveEdge','#4b513d');
  mat('glass','#263f5b',{roughness:.30,metalness:.28});
  mat('glassLight','#547a9c',{roughness:.30,metalness:.28});
  mat('lamp','#ead9b3',{emissive:'#ffe1a2',emissiveIntensity:.16});
  mat('amber','#bf6d29',{emissive:'#f7943e',emissiveIntensity:.06});
  mat('tail','#a13527',{emissive:'#b72f1c',emissiveIntensity:.08});
  const {mesh,geometry,outline,loft,box,rod,cyl,surface,sidePrism,turned,wheelFace,towLoop}=makeTools(mats);
  const hull=new THREE.Group();hull.name='hull';root.add(hull);

  // The narrow belly leaves four real wheel openings; the roof is only 1.60 high.
  mesh(hull,loft([
    {y:.43,points:outline(1.25,2.94,.19,-.02)},
    {y:.63,points:outline(1.61,3.43,.13,-.025)},
    {y:.90,points:outline(1.68,3.56,.13,-.005)},
    {y:.99,points:outline(1.52,3.25,.12,-.05)}
  ]),mats.armor,[0,0,0],'faceted_lower_hull');
  box(hull,[0,.445,-.12],[1.09,.14,2.75],mats.dark,.035,'protected_chassis');

  // Low engine hood; the front plate is distinct from the raked windshield.
  mesh(hull,loft([
    {y:.80,points:outline(1.61,1.19,.14,1.11)},
    {y:.95,points:outline(1.69,1.17,.12,1.16)},
    {y:1.16,points:outline(1.43,.29,.06,.755)}
  ]),mats.armor,[0,0,0],'short_sloped_hood');

  // Chamfered cabin: eight-point horizontal sections maintain sloping side armor.
  mesh(hull,loft([
    {y:.69,points:outline(1.58,1.92,.10,-.10)},
    {y:1.10,points:outline(1.67,1.89,.10,-.11)},
    {y:1.53,points:outline(1.38,1.33,.075,-.28)},
    {y:1.60,points:outline(1.24,1.18,.06,-.30)}
  ]),mats.armor,[0,0,0],'raked_armored_cabin');
  box(hull,[0,1.605,-.31],[1.15,.035,1.02],mats.light,.014,'roof_top');
  box(hull,[0,1.073,-1.32],[1.60,.22,.87],mats.armor,.05,'rear_cargo_deck');

  // Split windshield attached to the actual upper cabin plane.
  const wn=[0,.716,.698],wc=[1.325,.611];
  for(const s of [-1,1]){
    const x=s*.344;
    surface(hull,[x,wc[0],wc[1]],[.617,.374,.029],wn,mats.shade,.008,'windshield_gasket');
    surface(hull,[x,wc[0]+.013,wc[1]+.013],[.543,.289,.019],wn,mats.glass,.004,'recessed_windshield');
    // Thin lower sill and small bolt heads give the window a substantial frame.
    surface(hull,[x,1.177,.757],[.633,.030,.035],wn,mats.light,.004,'windshield_sill');
    for(const dx of [-.278,.278])cyl(hull,[x+dx,1.197,.746],.012,.012,.015,mats.hardware,'z',6);
    const latch=box(hull,[s*.36,1.071,1.163],[.10,.028,.18],mats.shade,.008,'hood_latch');latch.rotation.x=.27;
  }

  // Fender arches have a faceted exterior and a separate dark inner return.
  for(const zc of [1.05,-1.10])for(const s of [-1,1]){
    const arch=[
      [zc+.68,.83],[zc+.43,1.17],[zc-.40,1.17],[zc-.67,.85],
      [zc-.59,.75],[zc-.39,1.015],[zc+.37,1.015],[zc+.57,.75]
    ];
    mesh(hull,sidePrism(arch,s*.70,s*1.135),mats.armor,[0,0,0],'angular_fender');
    const lip=[
      [zc+.58,.765],[zc+.38,1.025],[zc-.39,1.025],[zc-.595,.765],
      [zc-.55,.735],[zc-.365,.979],[zc+.355,.979],[zc+.535,.735]
    ];
    mesh(hull,sidePrism(lip,s*.765,s*1.118),mats.dark,[0,0,0],'black_wheel_well_return');
    const top=box(hull,[s*.94,1.169,zc-.015],[.36,.020,.61],mats.light,.007,'fender_top_edge');
    if(zc<0)box(hull,[s*.92,.69,zc-.59],[.38,.24,.045],mats.rubber,.005,'rear_mud_flap');
  }

  // Door plates are tapered along X to follow the cabin side, not floating boxes.
  for(const s of [-1,1]){
    // Split at the cabin's waist so every armor face is planar. A single
    // triangulated nonplanar polygon would add spurious diagonal folds.
    const lowerDoor=sidePrism([[.245,.635],[.278,1.10],[-.725,1.10],[-.725,.665]],s*.840,s*.860);
    const upperDoor=sidePrism([[.278,1.10],[.02,1.473],[-.59,1.473],[-.725,1.10]],s*.840,s*.860);
    for(const [g,slope] of [[lowerDoor,.110],[upperDoor,-.337]]){
      const p=g.attributes.position;for(let i=0;i<p.count;i++)p.setX(i,p.getX(i)+s*(p.getY(i)-1.10)*slope);
    }
    const doorGeometry=geometry([...lowerDoor.attributes.position.array,...upperDoor.attributes.position.array]);
    lowerDoor.dispose();upperDoor.dispose();mesh(hull,doorGeometry,mats.light,[0,0,0],'side_armored_door');
    // Small quarter window; its trapezoid mirrors the blueprint side silhouette.
    const sideWindow=[[.685,1.123],[.397,1.455],[.111,1.455],[.111,1.172]];
    const gw=sidePrism(sideWindow,s*.843,s*.857);const gp=gw.attributes.position;
    for(let i=0;i<gp.count;i++)gp.setX(i,gp.getX(i)-s*Math.max(0,gp.getY(i)-1.10)*.325);
    gw.computeVertexNormals();mesh(hull,gw,mats.dark,[0,0,0],'side_window_frame');
    const sideGlass=[[.611,1.169],[.373,1.405],[.161,1.405],[.161,1.198]];
    const gg=sidePrism(sideGlass,s*.858,s*.867);const ggp=gg.attributes.position;
    for(let i=0;i<ggp.count;i++)ggp.setX(i,ggp.getX(i)-s*Math.max(0,ggp.getY(i)-1.10)*.325);
    gg.computeVertexNormals();mesh(hull,gg,mats.glass,[0,0,0],'side_window_glass');
    box(hull,[s*.878,1.072,-.33],[.038,.053,.145],mats.steel,.006,'door_handle');
    for(const z of [-.56,.102])box(hull,[s*.837,.716,z],[.044,.095,.041],mats.shade,.007,'door_hinge');
    rod(hull,[s*.91,.507,.10],[s*.91,.507,-.63],.023,mats.steel);
    box(hull,[s*.851,.627,-.008],[.20,.24,.29],mats.olive,.024,'lower_side_stowage');
    for(const z of [-.64,.15])for(const y of [.76,1.0])cyl(hull,[s*(.868+.11*(y-1.1)),y,z],.014,.014,.012,mats.shade,'x',6);
    // Upright mirror housings on short stems, wide apart from the windshield.
    rod(hull,[s*.78,1.126,.80],[s*1.043,1.24,.823],.018,mats.steel);
    box(hull,[s*1.044,1.295,.823],[.185,.225,.105],mats.steel,.019,'side_mirror_housing');
    box(hull,[s*1.044,1.295,.763],[.131,.170,.014],mats.glassLight,.004,'mirror_glass');
    // Small framed optical fitting on the side wall.
    box(hull,[s*.789,1.35,-.60],[.071,.175,.136],mats.steel,.010,'side_vision_block');
    box(hull,[s*.829,1.35,-.60],[.018,.100,.063],mats.dark,.003);
  }

  // Recessed light clusters sit on the nose's broad fender shoulders.
  for(const s of [-1,1]){
    box(hull,[s*.85,1.027,1.604],[.34,.176,.159],mats.dark,.014,'headlight_housing');
    box(hull,[s*.915,1.029,1.691],[.132,.105,.012],mats.lamp,.003,'headlight');
    box(hull,[s*.768,1.029,1.691],[.082,.105,.012],mats.amber,.003,'turn_signal');
    box(hull,[s*.455,.713,1.786],[.13,.126,.054],mats.shade,.014,'front_tow_mount');
    towLoop(hull,s*.455,.674,1.827);
    box(hull,[s*.902,1.014,-1.752],[.32,.156,.126],mats.dark,.012,'tail_lamp_housing');
    box(hull,[s*.948,1.014,-1.822],[.158,.095,.015],mats.tail,.003,'tail_lamp');
    box(hull,[s*.824,1.014,-1.822],[.065,.095,.015],mats.amber,.003);
    box(hull,[s*.45,.665,-1.768],[.13,.12,.055],mats.shade,.012,'rear_tow_mount');
    towLoop(hull,s*.45,.619,-1.828,mats.hardware,true);
  }

  // Rear access door and offset jerrycan, plus olive storage cases on each side.
  box(hull,[0,.928,-1.784],[.95,.37,.05],mats.shade,.019,'rear_access_panel');
  box(hull,[-.22,1.011,-1.819],[.117,.037,.026],mats.steel,.006,'rear_access_handle');
  box(hull,[.28,1.095,-1.857],[.415,.49,.139],mats.olive,.025,'rear_jerrycan');
  box(hull,[.28,1.355,-1.856],[.165,.042,.07],mats.oliveEdge,.010,'jerrycan_handle');
  for(const s of [-1,1])rod(hull,[.28+s*.17,.90,-1.937],[.28-s*.17,1.27,-1.937],.013,mats.oliveEdge);
  rod(hull,[.09,.892,-1.934],[.47,.892,-1.934],.012,mats.oliveEdge);
  rod(hull,[.09,1.286,-1.934],[.47,1.286,-1.934],.012,mats.oliveEdge);
  for(const s of [-1,1])for(const z of [-1.02,-1.39]){
    box(hull,[s*.725,1.336,z],[.33,.326,.336],mats.olive,.028,'rear_storage_case');
    box(hull,[s*.725,1.511,z],[.35,.043,.35],mats.oliveEdge,.010,'storage_case_lid');
    box(hull,[s*.902,1.385,z],[.025,.071,.12],mats.oliveEdge,.006,'storage_case_latch');
    for(const dx of [-.10,.10])box(hull,[s*.725+dx,1.524,z],[.024,.027,.31],mats.hardware,.004,'case_strap');
  }
  // Two unequal segmented whip antennas.
  for(const [s,height,z] of [[1,2.72,-1.25],[-1,2.43,-1.15]]){
    cyl(hull,[s*.61,1.545,z],.072,.105,.12,mats.shade,'y',10);
    cyl(hull,[s*.61,1.68,z],.034,.064,.17,mats.dark,'y',10);
    cyl(hull,[s*.61,(1.755+height)/2,z],.009,.018,height-1.755,mats.steel,'y',8);
    cyl(hull,[s*.61,height-.005,z],.014,.014,.025,mats.dark,'y',8);
  }

  // Roof fittings stay behind the windshield and clear of the weapon's traverse.
  box(hull,[.42,1.64,-.67],[.24,.05,.24],mats.shade,.015,'roof_hatch');
  box(hull,[-.45,1.645,-.67],[.19,.065,.20],mats.dark,.012,'roof_vent');
  cyl(hull,[0,1.665,-.145],.326,.36,.104,mats.dark,'y',20);
  cyl(hull,[0,1.724,-.145],.314,.314,.052,mats.shade,'y',20);

  const turret=new THREE.Group();turret.name='weapon_yaw';turret.position.set(0,1.746,-.145);root.add(turret);
  cyl(turret,[0,.025,0],.265,.295,.048,mats.armor,'y',16);
  box(turret,[0,.099,-.02],[.25,.15,.30],mats.steel,.018,'weapon_yoke');
  const gun=new THREE.Group();gun.name='weapon_pitch';gun.position.set(0,.198,.025);turret.add(gun);
  box(gun,[0,.081,0],[.49,.357,.43],mats.armor,.030,'compact_remote_weapon_station');
  box(gun,[0,.269,-.04],[.28,.05,.235],mats.light,.011,'weapon_top_cover');
  box(gun,[-.165,.079,.244],[.205,.258,.125],mats.steel,.015,'gun_mantlet');
  box(gun,[.227,.091,.065],[.155,.276,.31],mats.dark,.014,'optic_body');
  box(gun,[.227,.103,.229],[.108,.167,.021],mats.glass,.005,'optic_lens');
  box(gun,[.227,.145,.244],[.07,.063,.008],mats.glassLight,.002,'optic_reflection');
  for(const s of [-1,1])cyl(gun,[s*.27,.068,-.038],.046,.046,.025,mats.shade,'x',10);
  const barrel=new THREE.Group();barrel.name='barrel_recoil';barrel.position.set(-.165,.08,.30);gun.add(barrel);
  cyl(barrel,[0,0,.126],.062,.062,.25,mats.steel,'z',12);
  cyl(barrel,[0,0,.455],.038,.046,.44,mats.steel,'z',12);
  // A real open muzzle with a dark bore, visible from the front.
  const muzzleProfile=[[.030,-.054],[.061,-.054],[.064,-.028],[.064,.047],[.052,.065],[.030,.065],[.030,-.054]];
  const muzzle=mesh(barrel,turned(muzzleProfile,12),mats.steel,[0,0,.711],'open_machinegun_muzzle');muzzle.rotation.x=Math.PI/2;
  cyl(barrel,[0,0,.691],.029,.029,.004,mats.dark,'z',12);

  const wheels=[],radius=.50,frontZ=1.20,rearZ=-1.28;
  for(const z of [frontZ,rearZ])for(const s of [-1,1]){
    const steer=new THREE.Group();steer.name=(z>0?'front':'rear')+'_'+(s>0?'left':'right')+'_steer';steer.position.set(s*.94,radius,z);root.add(steer);
    const roll=new THREE.Group();roll.name=steer.name.replace('_steer','_roll');steer.add(roll);
    // Sidewall and tread bed form a rounded broad tire, without scaling its circle.
    const tireProfile=[[.252,-.213],[.345,-.213],[.409,-.202],[.450,-.168],[.467,-.105],[.467,.105],[.450,.168],[.409,.202],[.345,.213],[.252,.213],[.252,-.213]];
    wheelFace(roll,turned(tireProfile,24),mats.rubber,s,[0,0,0],'rounded_tire');
    for(let i=0;i<20;i++)for(let lane=-1;lane<=1;lane++){
      const a=(i+(lane===0?.46:0))/20*Math.PI*2,r=.474;
      const tread=box(roll,[lane*.136,r*Math.cos(a),r*Math.sin(a)],[.126,.050,.127],mats.tread,0,'staggered_tread_block');tread.rotation.x=a;
    }
    // A deeply dished sand-colored metal wheel: lip, dark recess and raised hub.
    const rimProfile=[[0,.179],[.231,.179],[.257,.191],[.268,.213],[.260,.232],[.232,.239],[.211,.222],[.185,.184],[.125,.176],[.090,.205],[.075,.239],[0,.239]];
    wheelFace(roll,turned(rimProfile.map(([r,a])=>[r,a-.040]),24),mats.armor,s,[0,0,0],'concave_armored_rim');
    const ring=mesh(roll,new THREE.TorusGeometry(.200,.012,6,24),mats.shade,[s*.185,0,0],'rim_recess_ring');ring.rotation.y=Math.PI/2;
    cyl(roll,[s*.195,0,0],.070,.070,.026,mats.steel,'x',12);
    for(let i=0;i<6;i++){const a=i/6*Math.PI*2;cyl(roll,[s*.178,Math.cos(a)*.119,Math.sin(a)*.119],.014,.014,.018,mats.shade,'x',6);}
    wheels.push({steer,roll,x:s*.94,z,front:z>0,radius});
    // Axle and knuckle remain fixed on the chassis rather than following wheel spin.
    cyl(hull,[s*.61,.50,z],.075,.075,.21,mats.dark,'x',10);
  }

  refineScout({root,hull,turret,gun,barrel,wheels,mats,tools:makeTools(mats)});
  rebuildArmoredBody({hull,turret,gun,mats,tools:makeTools(mats)});

  const flash=new THREE.Group();flash.name='muzzle_flash';flash.position.set(0,0,.807);flash.visible=false;barrel.add(flash);
  const flashMat=new THREE.MeshBasicMaterial({color:'#ffd078',toneMapped:false});
  const f1=new THREE.Mesh(new THREE.ConeGeometry(.10,.27,6),flashMat);f1.rotation.x=Math.PI/2;f1.position.z=.11;flash.add(f1);
  const f2=new THREE.Mesh(new THREE.ConeGeometry(.046,.17,6),new THREE.MeshBasicMaterial({color:'#fff3cc',toneMapped:false}));f2.rotation.x=Math.PI/2;f2.position.z=.075;flash.add(f2);
  // Match the completed medium-tank and infantry scale, while retaining the
  // measured blueprint ratios in the construction coordinates above.
  const unitScale=.80,scaledGeometry=new Set();
  root.traverse(o=>{o.position.multiplyScalar(unitScale);if(o.isMesh&&!scaledGeometry.has(o.geometry)){o.geometry.scale(unitScale,unitScale,unitScale);scaledGeometry.add(o.geometry);}});
  for(const w of wheels){w.x*=unitScale;w.z*=unitScale;w.radius*=unitScale;}
  let burstTime=-1,burstDuration=.46;
  root.fire=()=>{if(burstTime>=0)return false;burstTime=0;return true;};
  root.updateFire=dt=>{
    if(!Number.isFinite(dt)||dt<0)throw new Error('Fire delta must be nonnegative and finite');
    if(burstTime<0)return false;burstTime+=dt;
    if(burstTime>=burstDuration){burstTime=-1;flash.visible=false;barrel.position.z=.30*unitScale;return true;}
    const pulse=burstTime%.115;flash.visible=pulse<.032;flash.scale.setScalar(1+.14*Math.sin(burstTime*71));
    barrel.position.z=(.30-.024*Math.max(0,1-pulse/.09))*unitScale;return true;
  };
  root.resetFire=()=>{burstTime=-1;flash.visible=false;barrel.position.z=.30*unitScale;};
  root.fireState=()=>({active:burstTime>=0,elapsed:Math.max(0,burstTime)});
  root.setAim=(yaw=0,pitch=0)=>{turret.rotation.y=THREE.MathUtils.degToRad(yaw);gun.rotation.x=-THREE.MathUtils.degToRad(Math.max(-8,Math.min(40,pitch)));};
  root.motion=createScoutMotion(root,wheels,{radius:radius*unitScale,frontZ:frontZ*unitScale,rearZ:rearZ*unitScale,track:1.88*unitScale});
  root.setSteering=angle=>root.motion.setSteering(angle);
  root.advanceMotion=(distance,options={})=>root.motion.advance(distance,options);
  root.resetMotion=()=>root.motion.reset();
  const batcher=createColourBatcher();
  if(performance)for(const parent of [hull,turret,gun,barrel,...wheels.map(w=>w.roll)]){
    const sources=parent.children.filter(o=>o.isMesh&&o.material.isMeshStandardMaterial);
    if(sources.length)batcher.merge(parent,sources,parent.name+'_batch');
  }
  root.setFaction=name=>{
    const c=palette[name]||palette.sand;
    ['armor','light','shade'].forEach((key,i)=>mats[key].color.set(c[i]));
    mats.panel.color.copy(mats.armor.color).lerp(mats.light.color,.15);
    mats.paintLight.color.copy(mats.armor.color).lerp(mats.light.color,.30);
    mats.paintDark.color.copy(mats.armor.color).lerp(mats.shade.color,.24);
    mats.rimArmor.color.copy(mats.armor.color);
    batcher.refresh();root.userData.faction=palette[name]?name:'sand';
  };
  root.setFaction(faction);
  let triangles=0,meshes=0;root.traverse(o=>{if(o.isMesh){triangles+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3;meshes++;}});
  root.userData={...root.userData,version:'1.3',unit:'fast_scout',performance,triangles,meshes,dimensions:{bodyLength:3.82*unitScale,overallWidth:2.43*unitScale,roofHeight:1.673*unitScale,wheelDiameter:unitScale},wheelbase:2.48*unitScale,coordinateSystem:'+Y up, +Z forward',notes:'No body shake or suspension simulation. JSON is a geometry snapshot; use this factory for animation.'};
  root.parts={hull,turret,gun,barrel,wheels,flash};
  return root;
}
