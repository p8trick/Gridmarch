import * as THREE from 'three';

// V1.3: wheel-normalized blueprint silhouette with a steeper windshield,
// compact roof, thick wheel stance and a fully enclosed rear.
// Geometry is in construction units; tire diameter = 1.0. The factory applies
// the common 0.8 display scale afterward. Wheels and weapon articulation stay intact.
export function rebuildArmoredBody({hull,turret,gun,mats,tools}) {
  const {mesh,geometry,box,rod,cyl,surface,sidePrism,towLoop}=tools;
  for(const child of [...hull.children]){child.removeFromParent();child.geometry?.dispose();}
  const V=q=>new THREE.Vector3(...q);
  function orient(p,ids){
    let volume=0;
    for(let i=0;i<ids.length;i+=3)volume+=V(p.slice(ids[i]*3,ids[i]*3+3)).dot(V(p.slice(ids[i+1]*3,ids[i+1]*3+3)).cross(V(p.slice(ids[i+2]*3,ids[i+2]*3+3))));
    if(volume<0)for(let i=0;i<ids.length;i+=3)[ids[i+1],ids[i+2]]=[ids[i+2],ids[i+1]];
  }
  function plate(parent,points,normal,depth,material,name){
    const n=V(normal).normalize(),o=V(points[0]),u=V(points[1]).sub(o).normalize(),v=n.clone().cross(u);
    const shape=points.map(q=>{const d=V(q).sub(o);return new THREE.Vector2(d.dot(u),d.dot(v));});
    const faces=THREE.ShapeUtils.triangulateShape(shape,[]),p=[],ids=[],N=points.length;
    for(const d of [0,depth])for(const q of points)p.push(q[0]+n.x*d,q[1]+n.y*d,q[2]+n.z*d);
    for(const [a,b,c] of faces)ids.push(c,b,a,N+a,N+b,N+c);
    for(let i=0;i<N;i++){const j=(i+1)%N;ids.push(i,j,N+i,j,N+j,N+i);}
    orient(p,ids);return mesh(parent,geometry(p,ids),material,[0,0,0],name);
  }
  function edgeLoop(points,r=.006,material=mats.shade){
    for(let i=0;i<points.length;i++)rod(hull,points[i],points[(i+1)%points.length],r,material,6);
  }
  function bolt(position,normal,r=.012,material=mats.shade){
    const b=cyl(hull,position,r,r,.014,material,'y',6);
    b.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),V(normal).normalize());return b;
  }

  // z, belly height, belly half-width, full half-width, lower corner height,
  // shoulder height, roof height, roof half-width. Broad rounded chamfers
  // carry the full body continuously through the rear: there is no cargo recess.
  const sections=[
    [-1.92,.52,.56,.76,.69,1.15,1.31,.64],
    [-1.78,.43,.62,.84,.62,1.23,1.40,.70],
    [-1.52,.405,.65,.85,.61,1.26,1.62,.71],
    [-1.20,.405,.65,.85,.61,1.25,1.65,.71],
    [ .55,.405,.65,.85,.61,1.24,1.65,.71],
    [ .85,.415,.64,.85,.62,1.15,1.27,.73],
    [1.20,.42,.63,.85,.62,1.18,1.35,.71],
    [1.62,.44,.61,.82,.63,1.14,1.29,.68],
    [1.79,.59,.58,.76,.73,1.08,1.22,.63],
    [1.90,.78,.55,.68,.84,.94,1.05,.57]
  ];
  const cross=s=>{
    const [,bottom,bw,w,low,shoulder,top,tw]=s;
    return [[-bw,bottom],[bw,bottom],[w*.94,low-.04],[w,low+.035],
      [w,shoulder-.06],[w-.025,shoulder+.04],[tw+.03,top-.035],[tw,top],
      [-tw,top],[-tw-.03,top-.035],[-w+.025,shoulder+.04],
      [-w,shoulder-.06],[-w,low+.035],[-w*.94,low-.04]];
  };
  const p=[],ids=[],N=14;
  sections.forEach(s=>cross(s).forEach(([x,y])=>p.push(x,y,s[0])));
  for(let k=0;k<sections.length-1;k++)for(let i=0;i<N;i++){
    const a=k*N+i,b=k*N+(i+1)%N;ids.push(a,b,a+N,b,b+N,a+N);
  }
  for(let i=1;i<N-1;i++){ids.push(0,i+1,i);const t=(sections.length-1)*N;ids.push(t,t+i,t+i+1);}
  orient(p,ids);mesh(hull,geometry(p,ids),mats.armor,[0,0,0],'continuous_full_armored_body');
  function bodySideX(y,z){
    let k=0;while(k<sections.length-2&&z>sections[k+1][0])k++;
    const t=THREE.MathUtils.clamp((z-sections[k][0])/(sections[k+1][0]-sections[k][0]),0,1);
    const A=cross(sections[k]),B=cross(sections[k+1]),ring=A.map((q,i)=>[THREE.MathUtils.lerp(q[0],B[i][0],t),THREE.MathUtils.lerp(q[1],B[i][1],t)]);
    let outer=0;
    for(let i=0;i<ring.length;i++){
      const a=ring[i],b=ring[(i+1)%ring.length];
      if(Math.abs(a[1]-b[1])<1e-9||y<Math.min(a[1],b[1])-1e-6||y>Math.max(a[1],b[1])+1e-6)continue;
      const x=a[0]+(b[0]-a[0])*(y-a[1])/(b[1]-a[1]);outer=Math.max(outer,x);
    }
    return outer;
  }
  box(hull,[0,.435,-.04],[1.10,.14,2.85],mats.dark,.035,'protected_chassis');
  box(hull,[0,1.656,-.32],[1.33,.034,1.55],mats.armor,.015,'cabin_roof_plate');

  // The blueprint bonnet has a shallow hump above the front axle, then a
  // blunt sloping nose. It is not a single long flat hood or vertical shield.
  const hoodY=z=>z<=1.20?1.27+(z-.85)*(.08/.35):z<=1.62?1.35-(z-1.20)*(.06/.42):1.29-(z-1.62)*(.07/.17);
  const hp=(x,z,d=.008)=>[x,hoodY(z)+d,z];
  plate(hull,[[-.59,1.225],[.59,1.225],[.58,1.48],[.50,1.57],[-.50,1.57],[-.58,1.48]].map(q=>hp(...q)),[0,1,.06/.42],.011,mats.panel,'raised_bonnet_center_panel');
  for(const s of [-1,1]){
    const latch=box(hull,[s*.37,hoodY(1.25)+.035,1.25],[.106,.038,.17],mats.oliveEdge,.009,'bonnet_latch');latch.rotation.x=.142;
    const clasp=box(hull,[s*.37,hoodY(1.25)+.057,1.25],[.068,.018,.086],mats.hardware,.004,'bonnet_latch_clasp');clasp.rotation.x=.142;
    box(hull,[s*.43,1.294,.88],[.15,.036,.066],mats.shade,.007,'bonnet_hinge');
    for(const z of [1.26,1.53])bolt(hp(s*.55,z,.026),[0,1,.06/.42],.011);
  }

  // Windshield orientation derives from the new armor plane, not a camera trick.
  const slope=.38/.30,nw=V([0,1,slope]).normalize(),up=V([0,nw.z,-nw.y]);
  const center=[1.46,.55+(1.65-1.46)/slope];
  const wp=(x,u,v,d)=>[x+u,center[0]+up.y*v+nw.y*d,center[1]+up.z*v+nw.z*d];
  for(const s of [-1,1]){
    const x=s*.351;
    const pane=(w,h,taper,d,depth,material,name)=>plate(hull,[[-w/2,-h/2],[w/2,-h/2],[w/2-(s>0?taper:0),h/2],[-w/2+(s<0?taper:0),h/2]].map(([u,v])=>wp(x,u,v,d)),nw.toArray(),depth,material,name);
    pane(.643,.400,.070,.008,.028,mats.light,'armored_windshield_frame');
    pane(.550,.330,.055,.037,.012,mats.dark,'windshield_gasket');
    pane(.491,.281,.050,.050,.008,mats.glass,'windshield_glass');
    plate(hull,[[-.191,.121],[-.05,.121],[-.14,.048],[-.213,.030]].map(([u,v])=>wp(x,u,v,.059)),nw.toArray(),.0015,mats.glassLight,'windshield_reflection');
    for(const u of [-.270,.270])for(const v of [-.173,.173])bolt(wp(x,u,v,.037),nw.toArray(),.009);
    surface(hull,wp(x,0,-.208,.012),[.66,.030,.038],nw.toArray(),mats.armor,.006,'windshield_lower_sill');
  }

  // The cabin's side planes are tall and broad. Door corners follow the same
  // slope as the upper hull, so fittings remain seated after the height change.
  const sideX=y=>y<=1.22?.855:.855-(y-1.22)*.30;
  for(const s of [-1,1]){
    const dp=(z,y,offset=.014)=>[s*(sideX(y)+offset),y,z];
    const door=[[.18,.63],[.27,1.22],[.14,1.56],[-.58,1.56],[-.69,1.22],[-.69,.65]];
    const lower=sidePrism([[.18,.63],[.27,1.22],[-.69,1.22],[-.69,.65]],s*.849,s*.870);
    const upper=sidePrism([[.27,1.22],[.14,1.56],[-.58,1.56],[-.69,1.22]],s*.849,s*.870);
    for(const g of [lower,upper]){
      const a=g.attributes.position;
      for(let i=0;i<a.count;i++)a.setX(i,a.getX(i)-s*Math.max(0,a.getY(i)-1.22)*.30);
      g.computeVertexNormals();mesh(hull,g,mats.panel,[0,0,0],'armored_side_door');
    }
    edgeLoop(door.map(q=>dp(...q,.031)),.0055);
    box(hull,[s*.916,.86,-.28],[.14,.54,.66],mats.armor,.034,'lower_door_service_box');
    box(hull,[s*.995,.96,-.28],[.026,.088,.18],mats.shade,.008,'service_box_handle_recess');
    box(hull,[s*1.012,.965,-.28],[.025,.030,.12],mats.steel,.005,'service_box_handle');
    // Front quarter-window: taper follows the steep armored windshield shoulder.
    const window=[[.80,1.288],[.56,1.585],[.20,1.585],[.28,1.29]];
    const glass=[[.734,1.33],[.535,1.541],[.251,1.541],[.316,1.33]];
    for(const [points,material,offset,name] of [[window,mats.dark,.014,'quarter_window_frame'],[glass,mats.glass,.030,'quarter_window_glass']]){
      const g=sidePrism(points,s*.878,s*.895);const a=g.attributes.position;
      for(let i=0;i<a.count;i++){
        const depth=Math.abs(a.getX(i))-.878;
        a.setX(i,s*(bodySideX(a.getY(i),a.getZ(i))+.008+depth+offset));
      }
      g.computeVertexNormals();mesh(hull,g,material,[0,0,0],name);
    }
    box(hull,[s*.894,1.202,-.23],[.030,.085,.18],mats.shade,.009,'door_handle_recess');
    box(hull,[s*.917,1.207,-.23],[.032,.034,.125],mats.steel,.005,'door_handle');
    cyl(hull,[s*.913,1.15,-.23],.017,.017,.016,mats.steel,'x',8);
    for(const y of [.80,1.105]){
      box(hull,[s*.895,y,.205],[.042,.139,.100],mats.shade,.010,'door_hinge_plate');
      cyl(hull,[s*.921,y,.205],.018,.018,.12,mats.hardware,'y',8);
      for(const yy of [y-.047,y+.047])bolt([s*.926,yy,.250],[s,0,0],.010);
    }
    for(const z of [-.61,.13])for(const y of [.80,1.19])bolt(dp(z,y,.061),[s,0,0],.012);
    box(hull,[s*.907,.69,.37],[.20,.27,.24],mats.olive,.023,'lower_side_stowage');
    box(hull,[s*1.015,.72,.37],[.018,.04,.085],mats.oliveEdge,.004,'lower_stowage_clasp');
    for(const x of [.91,1.025])rod(hull,[s*x,.535,.20],[s*x,.535,-.65],.018,mats.steel);
    for(const z of [-.60,-.27,.14])rod(hull,[s*.84,.535,z],[s*1.04,.535,z],.015,mats.steel);
    // Thick side viewport housing, mounted on the armor rather than in empty air.
    box(hull,[s*.781,1.435,-.52],[.071,.192,.147],mats.shade,.011,'side_vision_mount');
    box(hull,[s*.822,1.435,-.52],[.036,.149,.108],mats.steel,.008,'side_vision_block');
    box(hull,[s*.845,1.435,-.52],[.014,.091,.059],mats.dark,.003);
    box(hull,[s*.855,1.461,-.52],[.006,.029,.035],mats.glass,.002);
  }

  // Thicker wheel shoulders, broad outer chamfers and actual open dark returns.
  for(const zc of [1.20,-1.28])for(const s of [-1,1]){
    const arch=zc>0?[[zc+.70,.875],[zc+.43,1.23],[zc-.44,1.23],[zc-.68,.74],[zc-.59,.70],[zc-.40,1.055],[zc+.37,1.055],[zc+.57,.755]]:[[zc+.68,.74],[zc+.44,1.23],[zc-.43,1.23],[zc-.70,.875],[zc-.57,.755],[zc-.37,1.055],[zc+.40,1.055],[zc+.59,.70]];
    const f=sidePrism(arch,s*.68,s*1.17);
    // A second inset skin creates a broad rounded armor edge in the low-poly style.
    const cap=arch.map(([z,y])=>[zc+(z-zc)*.958,.98+(y-.98)*.91]);
    const g=sidePrism(cap,s*1.145,s*1.20);
    mesh(hull,f,mats.armor,[0,0,0],'thick_fender_core');
    mesh(hull,g,mats.panel,[0,0,0],'fender_outer_chamfer');
    const lip=[[zc+.595,.755],[zc+.40,1.062],[zc-.41,1.062],[zc-.61,.755],[zc-.56,.725],[zc-.38,1.017],[zc+.37,1.017],[zc+.55,.725]];
    mesh(hull,sidePrism(lip,s*.72,s*1.155),mats.dark,[0,0,0],'wheel_well_return');
    box(hull,[s*.97,1.232,zc-.01],[.32,.020,.60],mats.light,.008,'fender_top_seam');
    for(const z of [zc-.34,zc+.34])bolt([s*1.09,1.247,z],[0,1,0],.012);
    cyl(hull,[s*.66,.50,zc],.075,.075,.28,mats.dark,'x',10);
    if(zc<0){box(hull,[s*.94,.65,zc-.61],[.47,.24,.048],mats.rubber,.006,'rear_mud_flap');for(const dx of [-.13,.13])bolt([s*.94+dx,.751,zc-.64],[0,0,-1],.011,mats.hardware);}
  }

  // Higher light shoulders and robust towing fixtures on the blunt armored nose.
  for(const s of [-1,1]){
    box(hull,[s*.88,1.128,1.643],[.35,.176,.174],mats.dark,.015,'headlight_housing');
    box(hull,[s*.88,1.226,1.630],[.38,.039,.22],mats.armor,.010,'headlight_armor_brow');
    box(hull,[s*.813,1.128,1.736],[.139,.108,.014],mats.lamp,.003,'headlight');
    box(hull,[s*.961,1.128,1.736],[.079,.108,.014],mats.amber,.003,'front_turn_signal');
    box(hull,[s*.885,1.128,1.746],[.017,.111,.013],mats.steel,.002);
    box(hull,[s*.495,.927,1.928],[.155,.143,.065],mats.shade,.015,'front_tow_mount');
    towLoop(hull,s*.495,.886,1.984);
    for(const dx of [-.05,.05])bolt([s*.495+dx,.966,1.965],[0,0,1],.012,mats.steel);
    // Mirror stalks and boxes rise with the new bonnet/cabin junction.
    rod(hull,[s*.79,1.28,.83],[s*1.10,1.376,.88],.018,mats.steel);
    box(hull,[s*1.10,1.43,.88],[.182,.222,.105],mats.steel,.019,'mirror_housing');
    box(hull,[s*1.10,1.43,.818],[.13,.165,.014],mats.glassLight,.004,'mirror_glass');
  }
  const nose=[[-.51,.808,1.906],[.51,.808,1.906],[.59,.88,1.906],[.59,.980,1.906],[-.59,.980,1.906],[-.59,.88,1.906]];
  plate(hull,nose,[0,0,1],.010,mats.armor,'faceted_nose_armor');

  // Closed full rear box: deep central wall, broad upper armor, no pickup-like bed.
  const tail=[[-.56,.65,-1.932],[.56,.65,-1.932],[.68,.80,-1.932],[.68,1.137,-1.932],[.58,1.245,-1.932],[-.58,1.245,-1.932],[-.68,1.137,-1.932],[-.68,.80,-1.932]];
  plate(hull,tail,[0,0,-1],.022,mats.panel,'full_rear_box_panel');
  const access=[[-.29,.68,-1.960],[.29,.68,-1.960],[.32,.72,-1.960],[.32,.95,-1.960],[-.32,.95,-1.960],[-.32,.72,-1.960]];
  plate(hull,access,[0,0,-1],.012,mats.armor,'rear_lower_access_hatch');edgeLoop(access,.005);
  for(const x of [-.25,.25])for(const y of [.73,.90])bolt([x,y,-1.979],[0,0,-1],.010);
  box(hull,[-.24,1.10,-1.967],[.112,.035,.023],mats.steel,.005,'rear_handle');
  box(hull,[-.19,1.248,-1.937],[.17,.095,.030],mats.armor,.007,'rear_upper_access_fitting');
  box(hull,[.095,1.048,-1.970],[.11,.11,.035],mats.shade,.006,'rear_latch_plate');
  for(const s of [-1,1]){
    box(hull,[s*.90,1.13,-1.825],[.32,.166,.118],mats.dark,.012,'tail_light_housing');
    box(hull,[s*.944,1.13,-1.891],[.15,.104,.014],mats.tail,.003,'tail_light');
    box(hull,[s*.821,1.13,-1.891],[.064,.104,.014],mats.amber,.003,'rear_turn_signal');
    box(hull,[s*.48,.83,-1.969],[.15,.14,.062],mats.shade,.014,'rear_tow_mount');
    towLoop(hull,s*.48,.784,-2.024,mats.hardware,true);
  }
  box(hull,[.33,1.10,-2.034],[.40,.42,.148],mats.olive,.025,'rear_jerrycan');
  box(hull,[.33,1.330,-2.034],[.165,.042,.071],mats.oliveEdge,.010,'jerrycan_handle');
  for(const s of [-1,1])rod(hull,[.33+s*.17,.93,-2.115],[.33-s*.17,1.27,-2.115],.013,mats.oliveEdge);
  for(const y of [.918,1.285])rod(hull,[.14,y,-2.115],[.52,y,-2.115],.012,mats.oliveEdge);

  // Side-mounted cargo is seated against the upper rear armor, not used to hide a hollow.
  for(const s of [-1,1])for(const [z,depth,h] of [[-.78,.40,.33],[-1.23,.43,.29]]){
    const cy=1.40,top=cy+h/2;
    box(hull,[s*.87,cy,z],[.33,h,depth],mats.olive,.027,'rear_storage_case');
    box(hull,[s*.87,top+.020,z],[.35,.043,depth+.014],mats.oliveEdge,.010,'storage_case_lid');
    box(hull,[s*1.053,cy+.05,z],[.025,.058,.112],mats.hardware,.005,'storage_case_latch');
    for(const dz of [-depth*.37,depth*.37])box(hull,[s*1.047,cy,z+dz],[.024,h*.77,.026],mats.oliveEdge,.004,'case_corner_guard');
    for(const dx of [-.10,.10])box(hull,[s*.87+dx,top+.033,z],[.023,.026,depth*.89],mats.hardware,.004,'case_strap');
    rod(hull,[s*.87,top+.047,z-.07],[s*.95,top+.047,z-.07],.010,mats.oliveEdge,6);
    rod(hull,[s*.95,top+.047,z-.07],[s*.95,top+.047,z+.07],.011,mats.oliveEdge,6);
  }

  // Antenna feet and weapon ring sit on the raised continuous roof.
  for(const [s,height,z] of [[1,2.65,-1.34],[-1,2.28,-1.10]]){
    cyl(hull,[s*.59,1.636,z],.074,.103,.11,mats.shade,'y',10);
    cyl(hull,[s*.59,1.757,z],.034,.061,.16,mats.dark,'y',10);
    for(const y of [1.718,1.772])cyl(hull,[s*.59,y,z],.044,.044,.023,mats.steel,'y',10);
    cyl(hull,[s*.59,(1.837+height)/2,z],.009,.018,height-1.837,mats.steel,'y',8);
    cyl(hull,[s*.59,height-.006,z],.014,.014,.025,mats.dark,'y',8);
  }
  box(hull,[.42,1.686,-.72],[.235,.045,.24],mats.shade,.014,'roof_access_hatch');
  box(hull,[-.45,1.691,-.68],[.18,.06,.19],mats.dark,.011,'roof_vent');
  for(const x of [-.57,.57])for(const z of [.36,-.99])bolt([x,1.680,z],[0,1,0],.012);
  cyl(hull,[0,1.690,-.38],.326,.35,.078,mats.dark,'y',20);
  cyl(hull,[0,1.738,-.38],.307,.316,.031,mats.shade,'y',20);
  turret.position.set(0,1.748,-.38);gun.position.y=.174;
  hull.userData.bodyProfile={tireDiameter:1,bonnetNose:1.22,bonnetHump:1.35,bonnetRear:1.27,roof:1.65,windshieldRise:.38,windshieldRun:.30,weaponZ:-.38,rearBoxTop:1.31,fullRear:true};
}
