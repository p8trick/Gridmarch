import * as THREE from 'three';

// Blueprint V1.1 refinement. Runs in construction coordinates before the
// factory's uniform 0.8 scale and before any geometry batching.
export function refineScout({root,hull,turret,gun,barrel,wheels,mats,tools}) {
  const {mesh,geometry,outline,loft,box,rod,cyl,surface,sidePrism,turned,wheelFace,towLoop}=tools;
  for(const name of ['panel','paintLight','paintDark','rimArmor']){
    mats[name]=mats.armor.clone();mats[name].name=name;
  }
  mats.rimArmor.vertexColors=true;
  const remove=(parent,names)=>{
    for(const o of [...parent.children])if(names.includes(o.name)){o.removeFromParent();o.geometry?.dispose();}
  };
  function plate(parent,points,normal,depth,material,name){
    const n=new THREE.Vector3(...normal).normalize(),origin=new THREE.Vector3(...points[0]);
    const u=new THREE.Vector3(...points[1]).sub(origin).normalize(),v=n.clone().cross(u).normalize();
    const contour=points.map(q=>{const d=new THREE.Vector3(...q).sub(origin);return new THREE.Vector2(d.dot(u),d.dot(v));});
    const tris=THREE.ShapeUtils.triangulateShape(contour,[]),p=[],ids=[],N=points.length;
    for(const d of [0,depth])for(const q of points)p.push(q[0]+n.x*d,q[1]+n.y*d,q[2]+n.z*d);
    for(const [a,b,c] of tris)ids.push(c,b,a,N+a,N+b,N+c);
    for(let i=0;i<N;i++){const j=(i+1)%N;ids.push(i,j,N+i,j,N+j,N+i);}
    orient(p,ids);return mesh(parent,geometry(p,ids),material,[0,0,0],name);
  }
  function orient(p,ids){
    let vol=0;const A=new THREE.Vector3(),B=new THREE.Vector3(),C=new THREE.Vector3();
    for(let i=0;i<ids.length;i+=3){A.fromArray(p,ids[i]*3);B.fromArray(p,ids[i+1]*3);C.fromArray(p,ids[i+2]*3);vol+=A.dot(B.cross(C));}
    if(vol<0)for(let i=0;i<ids.length;i+=3)[ids[i+1],ids[i+2]]=[ids[i+2],ids[i+1]];
  }
  function chamferedSide(points,x0,x1){
    const center=points.reduce((a,q)=>[a[0]+q[0]/points.length,a[1]+q[1]/points.length],[0,0]);
    const cap=points.map(q=>[q[0]+(center[0]-q[0])*.055,q[1]+(center[1]-q[1])*.055]);
    const p=[],ids=[],N=points.length,step=Math.sign(x1-x0)*.045;
    for(const [x,ring] of [[x0,points],[x1-step,points],[x1,cap]])ring.forEach(([z,y])=>p.push(x,y,z));
    const tris=THREE.ShapeUtils.triangulateShape(points.map(q=>new THREE.Vector2(...q)),[]);
    for(const [a,b,c] of tris)ids.push(c,b,a,2*N+a,2*N+b,2*N+c);
    for(let k=0;k<2;k++)for(let i=0;i<N;i++){const a=k*N+i,b=k*N+(i+1)%N;ids.push(a,b,a+N,b,b+N,a+N);}
    orient(p,ids);return geometry(p,ids);
  }

  // Narrower hood, broader lower shoulders, and a more planted wheel stance.
  remove(hull,['short_sloped_hood','faceted_lower_hull','roof_top']);
  mesh(hull,loft([
    {y:.43,points:outline(1.25,2.94,.19,-.02)},
    {y:.63,points:outline(1.65,3.43,.16,-.025)},
    {y:.90,points:outline(1.76,3.56,.17,-.005)},
    {y:.99,points:outline(1.52,3.25,.12,-.05)}
  ]),mats.armor,[0,0,0],'faceted_lower_hull');
  mesh(hull,loft([
    {y:.80,points:outline(1.53,1.19,.16,1.11)},
    {y:.95,points:outline(1.60,1.17,.145,1.16)},
    {y:1.16,points:outline(1.43,.29,.06,.755)}
  ]),mats.armor,[0,0,0],'short_sloped_hood');
  box(hull,[0,1.605,-.31],[1.20,.045,1.02],mats.armor,.018,'roof_top');
  const hoodY=z=>.95+(1.745-z)*(.21/.845),hn=[0,.9705,.2412];
  const hp=(x,z)=>[x,hoodY(z)+.006,z];
  plate(hull,[[-.61,1.53],[-.22,1.53],[-.13,1.37],[-.36,1.25],[-.61,1.31]].map(q=>hp(...q)),hn,.0015,mats.paintDark,'subtle_hood_paint_patch');
  plate(hull,[[.16,1.01],[.60,1.01],[.60,1.21],[.39,1.27],[.16,1.17]].map(q=>hp(...q)),hn,.0015,mats.paintLight,'subtle_hood_paint_patch');

  // Recessed glass, warm armor surrounds, thin dark gaskets and a restrained reflection.
  remove(hull,['windshield_gasket','recessed_windshield','hood_latch']);
  const wn=[0,.716,.698],wc=[1.325,.611];
  const wp=(x,u,v,d=0)=>[x+u,wc[0]+.698*v+.716*d,wc[1]-.716*v+.698*d];
  for(const s of [-1,1]){
    const x=s*.344;
    surface(hull,[x,...wc],[.631,.393,.035],wn,mats.light,.010,'armored_windshield_frame');
    surface(hull,wp(x,0,0,.020),[.566,.323,.019],wn,mats.dark,.005,'windshield_gasket');
    surface(hull,wp(x,0,0,.031),[.529,.279,.012],wn,mats.glass,.003,'recessed_windshield');
    plate(hull,[[-.242,.123],[-.05,.123],[-.17,.043],[-.242,.032]].map(q=>wp(x,...q,.039)),wn,.0015,mats.glassLight,'windshield_reflection');
    for(const dx of [-.283,.283])for(const vy of [-.172,.171]){
      const b=cyl(hull,wp(x,dx,vy,.026),.010,.010,.012,mats.shade,'y',6);
      b.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),new THREE.Vector3(...wn).normalize());
    }
    const latch=box(hull,[s*.385,hoodY(1.18)+.025,1.18],[.105,.040,.172],mats.oliveEdge,.009,'raised_hood_latch');latch.rotation.x=.244;
    const clip=box(hull,[s*.385,hoodY(1.18)+.047,1.18],[.068,.018,.088],mats.hardware,.004,'hood_latch_clasp');clip.rotation.x=.244;
    const hinge=box(hull,[s*.44,1.174,.841],[.155,.037,.060],mats.shade,.007,'hood_upper_hinge');hinge.rotation.x=.244;
    for(const z of [1.0,1.59]){const b=cyl(hull,[s*.59,hoodY(z)+.020,z],.012,.012,.014,mats.shade,'y',6);b.rotation.x=.244;}
  }

  // Wheel arches are separate angular armor skins with chamfered outer edges.
  remove(hull,['angular_fender','black_wheel_well_return','fender_top_edge','rear_mud_flap']);
  for(const zc of [1.13,-1.22])for(const s of [-1,1]){
    const arch=[[zc+.68,.83],[zc+.43,1.17],[zc-.40,1.17],[zc-.67,.85],[zc-.59,.75],[zc-.39,1.015],[zc+.37,1.015],[zc+.57,.75]];
    mesh(hull,chamferedSide(arch,s*.70,s*1.205),mats.armor,[0,0,0],'chamfered_angular_fender');
    const lip=[[zc+.58,.765],[zc+.38,1.025],[zc-.39,1.025],[zc-.595,.765],[zc-.55,.735],[zc-.365,.979],[zc+.355,.979],[zc+.535,.735]];
    mesh(hull,sidePrism(lip,s*.765,s*1.163),mats.dark,[0,0,0],'black_wheel_well_return');
    box(hull,[s*.99,1.169,zc-.015],[.34,.022,.58],mats.light,.007,'fender_top_edge');
    for(const z of [zc-.34,zc+.34])cyl(hull,[s*1.12,1.17,z],.012,.012,.015,mats.shade,'y',6);
    if(zc<0){box(hull,[s*.99,.69,zc-.59],[.41,.24,.045],mats.rubber,.005,'rear_mud_flap');for(const dx of [-.13,.13])cyl(hull,[s*.99+dx,.789,zc-.62],.012,.012,.012,mats.hardware,'z',6);}
  }

  // Planar door sections receive an actual seam, lower guard, hinges, latch and step.
  for(const o of hull.children)if(o.name==='side_armored_door')o.material=mats.panel;
  remove(hull,['door_handle','door_hinge','side_vision_block']);
  for(const s of [-1,1]){
    const dp=(z,y,d=.012)=>[s*(.86+(y<=1.10?.110:-.337)*(y-1.10)+d),y,z];
    const outline=[[.245,.65],[.278,1.10],[.02,1.473],[-.59,1.473],[-.725,1.10],[-.725,.67]];
    for(let i=0;i<outline.length;i++)rod(hull,dp(...outline[i],.006),dp(...outline[(i+1)%outline.length],.006),.005,mats.shade,6);
    plate(hull,[[.188,.69],[.20,1.025],[-.45,1.025],[-.57,.86],[-.57,.69]].map(q=>dp(...q,.017)),[s,-.11,0],.018,mats.armor,'lower_door_armor_panel');
    plate(hull,[[-.08,1.25],[-.21,1.405],[-.52,1.405],[-.63,1.25],[-.36,1.20]].map(q=>dp(...q,.002)),[s,.337,0],.0015,mats.paintLight,'subtle_side_paint_patch');
    box(hull,[s*.884,1.072,-.33],[.027,.086,.18],mats.shade,.008,'handle_recess');
    box(hull,[s*.907,1.077,-.33],[.031,.035,.125],mats.steel,.006,'raised_door_handle');
    cyl(hull,[s*.907,1.006,-.33],.018,.018,.015,mats.steel,'x',8);
    for(const y of [.79,1.015]){
      const x=s*(.86+.11*(y-1.1)+.031);
      box(hull,[x,y,.205],[.039,.135,.101],mats.shade,.010,'door_hinge_plate');
      cyl(hull,[x+s*.023,y,.205],.017,.017,.117,mats.hardware,'y',8);
      for(const yy of [y-.043,y+.043])cyl(hull,[x+s*.024,yy,.247],.010,.010,.012,mats.steel,'x',6);
    }
    for(const x of [.91,1.015])rod(hull,[s*x,.51,.22],[s*x,.51,-.61],.019,mats.steel);
    for(const z of [-.56,-.27,.17])rod(hull,[s*.84,.51,z],[s*1.03,.51,z],.016,mats.steel);
    box(hull,[s*.88,.82,-.64],[.11,.32,.20],mats.armor,.025,'rear_door_armor_corner');
    for(const y of [.72,.92])cyl(hull,[s*.944,y,-.64],.013,.013,.015,mats.shade,'x',6);
    box(hull,[s*.789,1.35,-.60],[.071,.195,.154],mats.shade,.012,'side_vision_mount');
    box(hull,[s*.818,1.35,-.60],[.057,.163,.121],mats.steel,.009,'side_vision_block');
    box(hull,[s*.850,1.35,-.60],[.018,.103,.069],mats.dark,.003,'side_vision_aperture');
    box(hull,[s*.862,1.369,-.60],[.007,.034,.043],mats.glass,.002);
  }

  // Armor brows protect the lamp modules; white lamps sit inward, amber outward.
  remove(hull,['headlight_housing','headlight','turn_signal']);
  for(const s of [-1,1]){
    box(hull,[s*.90,1.055,1.629],[.35,.180,.174],mats.dark,.015,'headlight_housing');
    box(hull,[s*.90,1.154,1.618],[.38,.041,.22],mats.armor,.011,'armored_lamp_brow');
    box(hull,[s*.90,.960,1.628],[.37,.038,.20],mats.shade,.008,'headlight_seat');
    box(hull,[s*.833,1.055,1.722],[.139,.109,.014],mats.lamp,.003,'headlight');
    box(hull,[s*.981,1.055,1.722],[.079,.109,.014],mats.amber,.003,'turn_signal');
    box(hull,[s*.904,1.055,1.731],[.018,.112,.012],mats.steel,.002,'lamp_divider');
    for(const dx of [-.050,.050])cyl(hull,[s*.455+dx,.752,1.829],.012,.012,.016,mats.steel,'z',6);
  }

  // Stepped receiver, side ammunition box and a separate optical pod replace a cube.
  turret.position.y=1.70;
  remove(gun,['compact_remote_weapon_station','weapon_top_cover','gun_mantlet','optic_body','optic_lens','optic_reflection']);
  box(gun,[-.030,.080,-.025],[.40,.31,.42],mats.armor,.029,'stepped_weapon_receiver');
  box(gun,[-.029,.244,-.068],[.28,.046,.254],mats.light,.012,'weapon_top_cover');
  box(gun,[-.252,.069,-.104],[.172,.274,.292],mats.armor,.022,'weapon_ammunition_box');
  box(gun,[-.252,.217,-.104],[.184,.035,.304],mats.shade,.008,'ammunition_box_lid');
  box(gun,[-.348,.072,-.104],[.018,.098,.068],mats.steel,.004,'ammunition_latch');
  box(gun,[-.165,.079,.234],[.202,.234,.14],mats.steel,.018,'gun_mantlet');
  for(const dx of [-.064,.064])for(const y of [.015,.145])cyl(gun,[-.165+dx,y,.309],.012,.012,.014,mats.hardware,'z',6);
  box(gun,[.233,.088,.037],[.19,.29,.27],mats.armor,.022,'optic_armored_pod');
  box(gun,[.233,.088,.184],[.154,.243,.032],mats.dark,.008,'optic_front_frame');
  box(gun,[.233,.112,.205],[.113,.142,.014],mats.glass,.004,'optic_lens');
  box(gun,[.212,.150,.215],[.052,.052,.005],mats.glassLight,.001,'optic_reflection');
  box(gun,[.233,.242,.087],[.212,.037,.252],mats.light,.009,'optic_armored_brow');
  for(const z of [-.13,.08])cyl(gun,[-.231,.12,z],.012,.012,.016,mats.shade,'x',6);
  for(let i=0;i<4;i++)box(gun,[-.04,.002,-.249+i*.048],[.24,.018,.018],mats.shade,.003,'receiver_vent');
  // A small flexible feed curve stays within the weapon assembly.
  rod(gun,[-.29,-.038,-.03],[-.21,-.071,.12],.025,mats.dark,8);
  for(const s of [-1,1])cyl(turret,[s*.15,.09,-.02],.034,.034,.018,mats.shade,'x',10);
  for(const x of [-.22,.22])for(const z of [-.14,.11])cyl(turret,[x,.056,z],.014,.014,.015,mats.hardware,'y',6);

  // Tire width, shoulder blocks and a truly shaded recessed rim.
  for(const w of wheels){
    const s=Math.sign(w.x),roll=w.roll;
    for(const o of roll.children){
      if(o.name==='rounded_tire')o.geometry.scale(1,1.29,1);
      if(o.name==='staggered_tread_block'){
        o.position.x*=1.24;o.geometry.dispose();
        o.geometry=sidePrism([[-.068,-.025],[.068,-.025],[.073,.012],[.055,.026],[-.055,.026],[-.073,.012]],-.083,.083);
      }
      if(o.name==='concave_armored_rim'){
        o.material=mats.rimArmor;const p=o.geometry.attributes.position,colors=[];
        for(let i=0;i<p.count;i++){
          const r=Math.hypot(p.getX(i),p.getZ(i)),a=p.getY(i);
          const shade=r>.085&&r<.217&&a<.164?.56:r>.242?1.055:.93;
          colors.push(shade,shade,shade);
        }
        o.geometry.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
      }
    }
    for(let i=0;i<6;i++){
      const a=(i+.5)/6*Math.PI*2,r=.161;
      const vent=box(roll,[s*.157,r*Math.cos(a),r*Math.sin(a)],[.012,.044,.051],mats.dark,.006,'rim_vent_recess');vent.rotation.x=a;
    }
    cyl(roll,[s*.196,0,0],.087,.087,.024,mats.shade,'x',12);
    cyl(roll,[s*.216,0,0],.054,.058,.027,mats.steel,'x',12);
    for(const o of roll.children)if(!['rounded_tire','staggered_tread_block'].includes(o.name))o.position.x+=s*.025;
  }

  // Roof access panels and cargo cases get individual catches and corner guards.
  for(const s of [-1,1]){
    for(const z of [.11,-.69])cyl(hull,[s*.53,1.634,z],.014,.014,.014,mats.shade,'y',6);
    for(const z of [-1.02,-1.39]){
      box(hull,[s*.912,1.39,z],[.027,.055,.107],mats.hardware,.005,'storage_case_metal_latch');
      for(const dz of [-.123,.123])box(hull,[s*.899,1.336,z+dz],[.024,.245,.026],mats.oliveEdge,.004,'case_corner_guard');
      for(const dz of [-.07,.07])rod(hull,[s*.735,1.54,z+dz],[s*.803,1.54,z+dz],.010,mats.oliveEdge,6);
      rod(hull,[s*.803,1.54,z-.07],[s*.803,1.54,z+.07],.011,mats.oliveEdge,6);
    }
    for(const y of [.82,1.05])box(hull,[s*.39,y,-1.821],[.075,.038,.031],mats.hardware,.005,'rear_panel_hinge');
    box(hull,[s*.62,1.14,-1.785],[.145,.09,.051],mats.armor,.011,'rear_armor_edge_fitting');
    for(const y of [1.63,1.69])cyl(hull,[s*.61,y,s>0?-1.25:-1.15],.047,.047,.025,mats.steel,'y',10);
  }
  box(hull,[-.15,1.13,-1.817],[.21,.09,.024],mats.armor,.007,'rear_access_latch_plate');
  box(hull,[-.15,1.13,-1.836],[.109,.027,.024],mats.steel,.004,'rear_access_latch');
  for(const x of [-.30,.30])for(const y of [.79,1.05])cyl(hull,[x,y,-1.825],.012,.012,.014,mats.shade,'z',6);
}
