import * as THREE from 'three';
import {add,box,rod,cylinder,loft,outline,turned,sideProfile,mergeByMaterial,geometry} from './geometry.js';
import {createColourBatcher} from './colour-batching.js';
import {createAPCMotion} from './apc-motion.js';

/** Blueprint V2.1 reconstruction. No weapons, body shake or suspension solver. */
export function createAPC({faction='sand',performance=false,batch=true}={}){
  const root=new THREE.Group();root.name='Gridmarch_APC_V1_6_1';
  // Side-view calibration: extend the rigid layout and axle spacing together;
  // wheel prototypes keep their circular geometry and original tire diameter.
  const longitudinal=1.08;
  const bodyHeight=1.035;
  const body=new THREE.Group();body.name='chassis_and_armor';root.add(body);
  const palette={sand:['#bd9c50','#d6b46b','#947b42'],blue:['#386dbc','#5b91d8','#2d5083'],red:['#bc4840','#da6454','#863831'],green:['#839445','#a5b85c','#5d6e33']};
  const mats={};
  function mat(name,color,extra={}){const m=new THREE.MeshStandardMaterial({color,roughness:.86,flatShading:true,...extra});m.name=name;return mats[name]=m;}
  const colors=palette[faction]||palette.sand;
  mat('armor',colors[0],{vertexColors:true});mat('light',colors[1]);mat('shade',colors[2]);
  // Tires share the fuel-box gray; wheel hubs use the blueprint faction colors.
  const runningGearGray='#42484b';
  mat('rubber',runningGearGray,{roughness:.96});mat('tread',runningGearGray,{roughness:.96});
  mat('steel',runningGearGray,{metalness:.15});mat('edge','#656965',{metalness:.15});
  mat('rim',colors[0],{metalness:.15});mat('rimShade',colors[2],{metalness:.15});
  mat('glass','#243746',{roughness:.3,metalness:.25});mat('glassLight','#3a5365',{roughness:.3,metalness:.25});
  mat('black','#1c2529');mat('white','#e6e3ce');mat('lamp','#f2e9c5',{emissive:'#f2e9c5',emissiveIntensity:.18,roughness:.45});
  mat('amber','#e9a03c',{emissive:'#ed8c19',emissiveIntensity:.18,roughness:.45});
  mat('red','#ae3c2d',{emissive:'#af281b',emissiveIntensity:.1,roughness:.45});
  const cb=performance?createColourBatcher():null;
  const B=(pos,size,m=mats.armor,b=.025,name='')=>box(body,pos,size,m,b,name);
  function surface(parent,points,normal,material,name=''){
    const v=points.map(a=>new THREE.Vector3(...a));let ids=[];for(let i=1;i<v.length-1;i++)ids.push(0,i,i+1);
    const n=v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0]));if(n.dot(new THREE.Vector3(...normal))<0)ids=ids.flatMap((_,i)=>i%3?[]:[ids[i],ids[i+2],ids[i+1]]);
    return add(parent,geometry(v.flatMap(v=>v.toArray()),ids),material,[0,0,0],name);
  }
  // Longitudinal frame, differentials, axles and a visible side fuel/step box.
  B([0,.70,-.05],[1.34,.28,4.50],mats.black,.04,'frame');
  for(const x of [-.57,.57])B([x,.69,-.10],[.16,.20,4.55],mats.steel,.012);
  const axleZ=[1.64,-.64,-1.74];
  axleZ.forEach(z=>{cylinder(body,[0,.52,z],.085,1.96,mats.steel,'x');B([0,.52,z],[.35,.28,.30],mats.steel,.06);});
  for(const s of [-1,1]){
    // Broad, flush-mounted fuel box with a wraparound center retaining band.
    // Keep its upper face just below the lower armor, as in the blueprint.
    // Keep the forward face at Z=.80; trim only the end beside the rear axle.
    B([s*.88,.74,.40],[.46,.57,.80],mats.steel,.043,'fuel_box');
    B([s*1.12,.85,.40],[.032,.35,.245],mats.steel,.015,'fuel_retaining_band');
    B([s*1.141,.85,.40],[.012,.29,.186],mats.steel,.008,'fuel_band_inset');
    B([s*.88,1.031,.40],[.42,.024,.245],mats.steel,.008,'fuel_band_top');
    for(const z of [.10,.70])B([s*1.114,.73,z],[.011,.39,.014],mats.black,.002,'fuel_box_seam');
    B([s*1.0,.59,.94],[.34,.085,.28],mats.black,.016,'cab_step');
    B([s*1.015,.642,.94],[.27,.020,.22],mats.edge,.003,'cab_step_tread');
    B([s*.91,.65,-2.25],[.26,.52,.055],mats.rubber,.012,'rear_mudflap');
    B([s*.95,.68,1.02],[.29,.44,.05],mats.rubber,.008,'front_mudflap');
  }
  // Short sloped armored nose. The cabin is built independently of the rear box.
  add(body,loft([
    {y:.99,points:outline(1.58,.98,.14,2.025)},
    {y:1.25,points:outline(1.86,.98,.15,2.025)},
    {y:1.48,points:outline(1.59,.30,.065,1.72)}
  ]),mats.armor,[0,0,0],'sloping_bonnet');
  const cabStart=body.children.length;
  add(body,loft([
    {y:.99,points:outline(1.73,1.47,.10,1.005)},
    {y:1.43,points:outline(1.96,1.47,.09,1.005)},
    {y:2.13,points:outline(1.77,1.16,.065,.895)},
    {y:2.24,points:outline(1.71,1.01,.045,.875)}
  ]),mats.armor,[0,0,0],'cab_shell');
  // Windshield: broad dark recess, separate twin panes and a thick center mullion.
  const pane=(x0,x1,y0,y1,offset,material)=>{
    const z=y=>1.744-(y-1.43)*(.265/.70)+offset;
    return surface(body,[[x0,y0,z(y0)],[x1,y0,z(y0)],[x1,y1,z(y1)],[x0,y1,z(y1)]],[0,.64,.77],material,'windshield');
  };
  pane(-.814,.814,1.545,2.073,.012,mats.shade);
  for(const s of [-1,1]){
    const [a,b]=s===1?[.075,.735]:[-.735,-.075];pane(a,b,1.602,2.021,.018,mats.black);
    pane(a+.025,b-.025,1.63,1.995,.022,mats.glass);
    // A restrained geometric reflection, contained inside the pane.
    const z=y=>1.744-(y-1.43)*(.265/.70)+.024;
    surface(body,[[a+.035,1.648,z(1.648)],[b-.10,1.958,z(1.958)],[b-.035,1.974,z(1.974)],[a+.035,1.73,z(1.73)]],[0,.64,.77],mats.glassLight);
    rod(body,[s*.13,1.587,1.641],[s*.56,1.67,1.572],.012,mats.steel,6);
  }
  const forwardCabParts=body.children.slice(cabStart);
  B([0,1.447,2.21],[.43,.075,.23],mats.light,.026,'bonnet_access');
  B([0,1.465,2.21],[.25,.018,.12],mats.shade,.005);
  // Pull the lower guard, fog lamps and tow eyes back toward the armored nose.
  const bumperInset=.08;
  B([0,.875,2.565-bumperInset],[1.92,.30,.23],mats.steel,.045,'front_bumper');
  B([0,.90,2.688-bumperInset],[.45,.10,.012],mats.black,.005);
  for(const s of [-1,1]){
    B([s*.78,1.151,2.492],[.40,.255,.14],mats.steel,.018,'headlamp_recess');
    B([s*.78,1.153,2.569],[.30,.145,.014],mats.black,.003);
    B([s*.735,1.156,2.581],[.15,.103,.014],mats.lamp,.002);
    B([s*.884,1.156,2.581],[.068,.103,.014],mats.amber,.002);
    B([s*.75,.872,2.69-bumperInset],[.28,.17,.025],mats.black,.007);
    B([s*.75,.872,2.71-bumperInset],[.17,.096,.018],mats.amber,.004);
    rod(body,[s*.37,.71,2.57-bumperInset],[s*.37,.76,2.68-bumperInset],.034,mats.steel,8);
  }
  // Cab doors, side panes, mirror arms and roof marker lights.
  const cabDoorStart=body.children.length;
  for(const s of [-1,1]){
    const sx=y=>s*(y<1.43?.865+(y-.99)*(.115/.44):.98-(y-1.43)*(.095/.70));
    const door=[[.90,1.05],[1.42,1.05],[1.73,1.46],[1.487,2.09],[.90,2.09]];
    surface(body,door.map(([z,y])=>[sx(y)+s*.009,y,z]),[s,0,0],mats.shade,'cab_door_reveal');
    surface(body,[[.925,1.09],[1.39,1.09],[1.69,1.46],[1.45,2.055],[.925,2.055]].map(([z,y])=>[sx(y)+s*.014,y,z]),[s,0,0],mats.armor,'cab_door');
    const wp=[[.99,1.74],[1.68,1.59],[1.49,2.08],[.99,2.08]];
    surface(body,wp.map(([z,y])=>[sx(y)+s*.012,y,z]),[s,0,0],mats.black,'side_window_frame');
    const gp=[[1.02,1.78],[1.645,1.63],[1.455,2.045],[1.02,2.045]];
    surface(body,gp.map(([z,y])=>[sx(y)+s*.021,y,z]),[s,0,0],mats.glass,'side_window');
    B([s*.974,1.41,1.02],[.07,.075,.21],mats.black,.012,'door_handle');
    B([s*.991,1.432,1.02],[.025,.028,.15],mats.edge,.004);
    for(const y of [1.19,1.53])B([s*.993,y,.93],[.05,.10,.08],mats.steel,.01);
    // Deployed mirrors: the wide face spans the vehicle width, clear of the door.
    // The reflective face points rearward toward the driver, not toward the nose.
    B([s*.99,1.48,1.38],[.085,.15,.13],mats.black,.014,'mirror_mount');
    cylinder(body,[s*1.045,1.50,1.40],.042,.10,mats.steel,'y',8);
    rod(body,[s*1.045,1.50,1.40],[s*1.30,1.50,1.60],.024,mats.steel,8,'mirror_arm_deployed');
    rod(body,[s*1.30,1.50,1.60],[s*1.30,1.94,1.60],.021,mats.steel,8,'mirror_upright');
    const mirror=new THREE.Group();mirror.name=s===1?'mirror_left_deployed':'mirror_right_deployed';
    mirror.position.set(s*1.32,1.80,1.60);mirror.rotation.y=-s*THREE.MathUtils.degToRad(10);body.add(mirror);
    box(mirror,[0,0,0],[.255,.41,.12],mats.steel,.025,'mirror_housing');
    box(mirror,[0,0,-.067],[.200,.345,.014],mats.black,.010,'mirror_recess');
    box(mirror,[0,0,-.078],[.173,.312,.012],mats.glass,.006,'mirror_glass_rear');
    box(mirror,[0,0,.062],[.165,.30,.012],mats.rubber,.010,'mirror_back');
    B([s*.66,2.226,1.35],[.23,.075,.19],mats.black,.018);
    B([s*.66,2.274,1.35],[.14,.065,.12],mats.amber,.018,'roof_beacon');
    for(let i=0;i<3;i++)B([s*.96,1.86+i*.10,.66],[.075,.042,.23-i*.012],mats.shade,.012,'cab_vent');
    B([s*.979,1.46,.68],[.065,.31,.24],mats.steel,.018,'cab_equipment');
  }
  // Blueprint side view puts the windshield almost above the front axle.
  // Shift only cab armor / fittings, never scale or reposition the wheel assemblies.
  forwardCabParts.push(...body.children.slice(cabDoorStart));
  forwardCabParts.forEach(part=>part.position.z+=.40);
  // Real angular wheel arches. The lower edge cuts around both rear tires.
  const rearSide=[ [.90,1.12],[.90,2.11],[.75,2.24],[-2.33,2.24],[-2.46,2.10],[-2.46,1.02],[-2.38,1.02],
    [-2.17,1.24],[-1.44,1.24],[-1.19,1.06],[-.94,1.24],[-.34,1.24],[-.08,1.08],[.34,1.08] ];
  for(const s of [-1,1])sideProfile(body,rearSide,.12,s*1.01,mats.armor,'cargo_side');
  for(const s of [-1,1]){
    sideProfile(body,[[.91,1.13],[.91,2.10],[.76,2.23],[.61,2.12],[.61,1.30],[.43,1.13]],.10,s*1.055,mats.light,'cargo_front_chamfer',.012);
    sideProfile(body,[[1.27,1.20],[1.07,1.31],[.78,1.31],[.78,1.11],[1.08,1.11]],.24,s*.93,mats.shade,'cab_lower_return',.010);
    B([s*1.035,1.106,.27],[.12,.065,.58],mats.shade,.012,'armor_over_fuel_box');
  }
  add(body,loft([{y:2.12,points:outline(2.12,3.38,.11,-.77)},{y:2.29,points:outline(1.92,3.31,.09,-.77)}]),mats.light,[0,0,0],'cargo_roof');
  B([0,1.255,-.77],[1.93,.14,3.35],mats.shade,.012,'cargo_floor');
  B([0,1.70,.84],[1.93,.91,.12],mats.shade,.015,'cargo_bulkhead');
  // Roof shoulder seams and mount clamps, without a weapon turret.
  for(const s of [-1,1]){
    for(const z of [.71,-.92,-2.26]){
      B([s*.94,2.27,z],[.14,.13,.16],mats.steel,.016,'roof_clamp');
      B([s*1.078,2.04,z],[.037,.22,.13],mats.steel,.012,'side_clamp');
      B([s*1.10,2.045,z],[.012,.035,.045],mats.edge,.002);
    }
    rod(body,[s*.73,2.31,-1.95],[s*.73,2.31,-1.07],.026,mats.shade,8,'roof_rail');
    for(const z of [-1.91,-1.12])B([s*.73,2.29,z],[.13,.07,.13],mats.shade,.012);
  }
  B([0,2.28,1.05],[.77,.12,.69],mats.shade,.055,'observation_base');
  B([0,2.39,1.05],[.66,.18,.53],mats.armor,.06,'observation_cover');
  B([0,2.425,1.325],[.42,.075,.04],mats.black,.008,'observation_slit');
  B([0,2.50,1.00],[.33,.052,.23],mats.light,.018);
  B([0,2.54,.98],[.19,.025,.095],mats.steel,.005);
  B([0,2.32,-.97],[.61,.07,.57],mats.shade,.04,'roof_service_hatch');
  B([0,2.36,-.97],[.50,.055,.46],mats.armor,.025);
  for(const s of [-1,1]){
    const z=s===1?-.05:-1.62;
    cylinder(body,[s*.70,2.34,z],.095,.10,mats.steel,'y',10);
    rod(body,[s*.70,2.39,z],[s*.70,2.86,z],.014,mats.black,6,'antenna');
    cylinder(body,[s*.70,2.87,z],.018,.045,mats.steel,'y',6);
  }
  // Supply covers and triangle identification marks are geometry, not bitmap decals.
  function bolts(x,centerY,centerZ,w,h){
    for(const y of [-1,1])for(const z of [-1,1])cylinder(body,[x,centerY+y*h/2,centerZ+z*w/2],.019,.018,mats.shade,'x',6);
  }
  function panel(s,z,width=.80,height=.60,cy=1.73){
    B([s*1.079,cy,z],[.035,height+.07,width],mats.shade,.02,'service_reveal');
    B([s*1.105,cy,z],[.045,height,width-.07],mats.light,.025,'supply_hatch');
    bolts(s*1.137,cy,z,width-.17,height-.13);
    for(const y of [cy-height*.37,cy+height*.37])B([s*1.14,y,z-width*.44],[.04,.10,.08],mats.shade,.009);
  }
  // Left: forward access door / central marked bay / rear landscape hatch.
  // Right: two landscape supply hatches, not a mirrored copy of the left side.
  panel(1,.24,.76,.80);panel(1,-1.53,.86,.56);
  panel(-1,-.25,.94,.65);panel(-1,-1.52,.84,.60);
  B([1.081,1.73,-.59],[.022,.87,.86],mats.shade,.012,'marked_bay_reveal');
  B([1.098,1.73,-.59],[.022,.83,.82],mats.armor,.012,'marked_bay_panel');
  const triX=1.113;
  const outer=[[-.33,1.56],[-.85,1.56],[-.59,1.96]],inner=[[-.45,1.64],[-.73,1.64],[-.59,1.83]];
  for(let i=0;i<3;i++){const j=(i+1)%3;surface(body,[[triX,outer[i][1],outer[i][0]],[triX,outer[j][1],outer[j][0]],[triX,inner[j][1],inner[j][0]],[triX,inner[i][1],inner[i][0]]],[1,0,0],mats.white,'faction_mark');}
  for(const s of [-1,1]){
    B([s*1.083,1.95,-2.19],[.075,.28,.23],mats.steel,.018,'rear_side_box');
    B([s*1.083,1.12,-2.37],[.075,.23,.12],mats.steel,.013);
    B([s*1.126,1.15,-2.37],[.019,.13,.08],mats.red,.004);
    for(const z of [-2.06,-1.01,.32])B([s*1.084,1.29,z],[.047,.18,.12],mats.steel,.012);
  }
  // Compact blueprint-style armor lips: narrower ledges, thinner upper bands,
  // shorter trailing ends, and a shallow bridge between the two rear arches.
  // Tire radii and wheel centers remain independent of these profiles.
  const frontOuter=[[.65,.89],[.42,1.25],[.31,1.31],[-.39,1.31],[-.65,1.25],[-.65,.89]];
  const frontInner=[[-.54,.89],[-.36,1.16],[.28,1.16],[.42,1.02],[.55,.89]];
  const frontProfile=[...frontOuter,...frontInner].map(([z,y])=>[z+axleZ[0],y/bodyHeight]);
  const rearOuter=[[.13,1.00],[-.19,1.30],[-2.17,1.30],[-2.43,1.04],[-2.43,.93]];
  const rearInner=[[-2.30,.91],[-2.17,1.11],[-2.04,1.16],[-1.46,1.16],[-1.28,1.01],[-1.10,1.01],[-.92,1.16],[-.34,1.16],[-.08,1.08],[.06,.93]];
  const rearProfile=[...rearOuter,...rearInner].map(([z,y])=>[z,y/bodyHeight]);
  for(const s of [-1,1]){
    sideProfile(body,frontProfile,.30,s*.998,mats.armor,'front_armored_fender',.010);
    sideProfile(body,rearProfile,.27,s*1.014,mats.armor,'tandem_armored_fender',.010);
    sideProfile(body,frontProfile.map(([z,y])=>[z,y-.020]),.26,s*.934,mats.black,'front_wheel_well_liner');
    sideProfile(body,rearProfile.map(([z,y])=>[z,y-.020]),.24,s*.955,mats.black,'rear_wheel_well_liner');
    for(const z of [1.37,1.91])cylinder(body,[s*1.162,1.23/bodyHeight,z],.015,.012,mats.shade,'x',6);
    for(const z of [-.37,-.92,-1.46,-2.02])cylinder(body,[s*1.163,1.225/bodyHeight,z],.015,.012,mats.shade,'x',6);
  }
  // Solid inboard wheel-house metal and boxed chassis; the front bulkhead
  // is recessed farther to clear steering. These volumes close the sightline.
  for(const s of [-1,1]){
    sideProfile(body,[[2.20,.40],[2.20,1.08],[2.05,1.26],[1.28,1.26],[.94,1.04],[.94,.40]].map(([z,y])=>[z,y/bodyHeight]),.10,s*.47,mats.black,'front_wheelhouse_backplate',.010);
    sideProfile(body,[[.08,.25],[.08,1.05],[-.22,1.26],[-2.14,1.26],[-2.43,1.04],[-2.43,.25]].map(([z,y])=>[z,y/bodyHeight]),.10,s*.69,mats.black,'rear_wheelhouse_backplate',.010);
  }
  B([0,.62/bodyHeight,1.64],[1.02,.44/bodyHeight,1.12],mats.black,.035,'front_boxed_underbody');
  B([0,.59/bodyHeight,-1.18],[1.46,.61/bodyHeight,2.48],mats.black,.035,'rear_boxed_underbody');
  B([0,1.145/bodyHeight,1.64],[1.64,.09/bodyHeight,1.00],mats.black,.015,'front_wheelhouse_ceiling');
  B([0,1.145/bodyHeight,-1.18],[1.96,.09/bodyHeight,2.36],mats.black,.015,'rear_wheelhouse_ceiling');
  // Rear aperture and two outward-hinged doors. A simple dark interior, no crew rig.
  B([0,1.25,-2.44],[1.92,.12,.18],mats.steel,.012,'rear_sill');
  B([0,2.12,-2.44],[1.93,.20,.15],mats.armor,.025,'rear_header');
  for(const s of [-1,1])B([s*.95,1.68,-2.44],[.16,.93,.18],mats.armor,.025,'rear_pillar');
  B([0,1.75,-2.17],[1.70,.73,.026],mats.black,0,'interior_shadow');
  B([0,1.35,-2.23],[1.70,.06,.32],mats.steel,.008);
  B([0,.86,-2.49],[1.94,.29,.20],mats.steel,.025,'rear_bumper');
  B([0,.79,-2.62],[.72,.10,.15],mats.steel,.018,'rear_step');
  const doors=[];
  for(const s of [-1,1]){
    const d=new THREE.Group();d.name=s===1?'rear_door_left':'rear_door_right';d.position.set(s*.858,1.68,-2.526);root.add(d);doors.push({group:d,side:s});
    box(d,[-s*.423,0,0],[.842,.95,.105],mats.shade,.025);
    box(d,[-s*.423,0,-.063],[.79,.90,.045],mats.armor,.02,'rear_door_panel');
    box(d,[-s*.72,-.05,-.094],[.047,.21,.045],mats.black,.01,'rear_handle');
    for(const y of [-.31,.30]){
      box(d,[-s*.06,y,-.087],[.19,.15,.05],mats.steel,.012,'rear_hinge');
      cylinder(d,[0,y,-.046],.028,.19,mats.edge,'y',8);
    }
    for(const y of [-.37,.37])for(const x of [-.73,-.12])box(d,[s*x,y,-.092],[.025,.025,.015],mats.shade,.003);
    for(const y of [1.16,2.08]){
      B([s*1.002,y,-2.52],[.145,.24,.08],mats.steel,.015,'taillight_body');
      B([s*1.002,y+.047,-2.569],[.094,.076,.014],mats.red,.004);
      B([s*1.002,y-.045,-2.569],[.094,.064,.014],mats.amber,.004);
    }
  }
  // Quiet triangular armor facets (subtle local shading, no expensive surface subdivision).
  for(const s of [-1,1])surface(body,[[s*1.072,2.11,.15],[s*1.072,1.96,-.61],[s*1.072,2.11,-1.0]],[s,0,0],mats.light,'armor_facet');
  let sourceMeshes=0;root.traverse(o=>{if(o.isMesh)sourceMeshes++;});
  const merge=g=>{
    if(!batch)return;
    if(cb){const sources=[];g.traverse(o=>{if(o.isMesh)sources.push(o);});cb.merge(g,sources,g.name);}
    else mergeByMaterial(g);
  };
  merge(body);doors.forEach(d=>merge(d.group));
  body.scale.z=longitudinal;
  body.scale.y=bodyHeight;
  doors.forEach(d=>{d.group.position.z*=longitudinal;d.group.scale.z=longitudinal;d.group.position.y*=bodyHeight;d.group.scale.y=bodyHeight;});
  // One shared wheel prototype; all six tires keep their true circular profile.
  const proto=new THREE.Group();proto.name='wheel';
  const tire=turned([[.29,-.16],[.42,-.185],[.485,-.145],[.514,-.09],[.52,.075],[.49,.15],[.42,.185],[.29,.17],[.29,-.16]],24);
  const tm=add(proto,tire,mats.rubber);tm.rotation.z=-Math.PI/2;
  for(let i=0;i<24;i++)for(const lane of [-1,1]){
    const a=(i+.18*lane)/24*Math.PI*2;
    const lug=box(proto,[lane*.086,.516*Math.cos(a),.516*Math.sin(a)],[.153,.056,.104],mats.tread,.008,'tread_lug');lug.rotation.x=a;lug.rotation.y=lane*.10;
  }
  const rimG=turned([[0,.19],[.13,.19],[.13,.171],[.21,.154],[.24,.175],[.31,.17],[.342,.19],[.356,.18],[.356,.145],[.31,.128],[0,.128]],24);
  const rim=add(proto,rimG,mats.rim);rim.rotation.z=-Math.PI/2;
  cylinder(proto,[.194,0,0],.127,.066,mats.rimShade,'x',16);
  cylinder(proto,[.235,0,0],.097,.03,mats.rim,'x',12);
  for(let i=0;i<6;i++){const a=i/6*Math.PI*2;cylinder(proto,[.216,.20*Math.sin(a),.20*Math.cos(a)],.021,.022,mats.rimShade,'x',6);}
  // Add a visible valve / phase marker so rolling can be assessed at close range.
  box(proto,[.21,.294,0],[.035,.045,.035],mats.rubber,.004,'valve');
  sourceMeshes+=proto.children.length*6;merge(proto);
  const wheels=[];
  for(const [axle,rawZ] of axleZ.entries())for(const side of [1,-1]){
    const z=rawZ*longitudinal;
    const pivot=new THREE.Group();pivot.name=`wheel_${axle}_${side===1?'left':'right'}_steer`;pivot.position.set(side*.992,.546,z);root.add(pivot);
    const orient=new THREE.Group();orient.rotation.y=side===1?0:Math.PI;pivot.add(orient);
    const roll=new THREE.Group();roll.name=`wheel_${axle}_${side}_roll`;orient.add(roll);
    for(const mesh of proto.children){const m=mesh.clone();m.geometry=mesh.geometry;m.material=mesh.material;roll.add(m);}
    wheels.push({pivot,roll,side,x:side*.992,z,front:axle===0});
  }
  const motion=createAPCMotion({root,wheels,radius:.544,frontZ:axleZ[0]*longitudinal,rearZ:(axleZ[1]+axleZ[2])*longitudinal*.5});
  root.advanceMotion=motion.advance;root.setSteering=motion.steer;root.resetMotion=motion.reset;root.motionState=motion.state;
  root.setDoors=(fraction=0)=>{const value=THREE.MathUtils.clamp(fraction,0,1);doors.forEach(d=>d.group.rotation.y=-d.side*value*THREE.MathUtils.degToRad(108));root.userData.doors=value;};
  root.setFaction=value=>{
    if(!palette[value])return;
    ['armor','light','shade'].forEach((k,i)=>mats[k].color.set(palette[value][i]));mats.rim.color.set(palette[value][0]);mats.rimShade.color.set(palette[value][2]);cb?.refresh();root.userData.faction=value;
  };
  let triangles=0,meshes=0;root.traverse(o=>{if(o.isMesh){meshes++;triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;}});
  root.userData={version:'1.6.1',blueprint:'APC V2.1',faction:palette[faction]?faction:'sand',performance,triangles,meshes,sourceMeshes,doors:0,dimensions:{length:5.76,width:2.94,roof:2.64,wheelRadius:.544,axles:axleZ.map(z=>z*longitudinal)},coordinateSystem:'+Y up / +Z forward'};
  root.getWheelNodes=()=>wheels;root.getDoorNodes=()=>doors.map(d=>d.group);
  return root;
}
