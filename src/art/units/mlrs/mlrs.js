import * as THREE from 'three';
import {mesh,box,cylinder,rod,face,sidePrism,turned,tubeRing,mergeSameMaterial,taperedProfile,loft,outline} from './geometry.js';
import {createColourBatcher} from './colour-batching.js';
import {createWheelMotion} from './wheel-motion.js';
import {createLauncherAnimation,MLRS_ANIMATION} from './mlrs-animation.js';

// V1.5.1: blueprint-style broad yellow rockers fold down for low transport.
// +Y up, +Z forward. Nominal dimensions are stylized gameplay units.
export const MLRS_SPEC=Object.freeze({length:5.30,width:2.62,wheelRadius:.59,axleZ:[1.38,-.71,-1.91],cabRoof:2.22,podLength:2.60,podWidth:1.78,defaultElevation:MLRS_ANIMATION.defaultElevation,maxElevation:MLRS_ANIMATION.maxElevation,blueprintElevation:25,tubes:8});
// Artist-defined rig in model units. The two rigid rocker plates never stretch.
export const MLRS_RIG=Object.freeze({armLength:.54,baseY:.175,transportTopY:.15,podOffsetY:.04,podOffsetZ:.45,raisedArmAngle:-6,fullyRaisedAt:25,driveY:.34,actuatorY:.095});
export function createMLRS({faction='sand',performance=false,batch=true}={}){
  const root=new THREE.Group();root.name='Gridmarch_MLRS_V1_5_1';
  const palettes={sand:['#dfac3d','#f1c65c','#ae7c23'],blue:['#487fc8','#70a6ed','#2e5794'],red:['#c74f3f','#eb7561','#96372f'],green:['#8da341','#b7c960','#657b2d']};
  const mats={},paint=palettes[faction]??palettes.sand;
  const mat=(name,color,extra={})=>{const m=new THREE.MeshStandardMaterial({color,roughness:.82,flatShading:true,...extra});m.name=name;return mats[name]=m;};
  mat('armor',paint[0],{vertexColors:true});mat('light',paint[1]);mat('shade',paint[2]);
  mat('frame','#30363c');mat('edge','#51575b');mat('black','#11181d');mat('inner','#252c33');mat('liner','#41464b');
  mat('rubber','#282c31',{roughness:.94});mat('tread','#363a3f',{roughness:.94});
  mat('metal','#818789',{roughness:.4,metalness:.55});
  mat('glass','#2d4153',{roughness:.28,metalness:.25});mat('mirror','#4b5c6a',{roughness:.28,metalness:.25});
  mat('lamp','#fff0bd',{emissive:'#f1dc9e',emissiveIntensity:.14});
  mat('amber','#e6a02b',{emissive:'#d28b1f',emissiveIntensity:.07});mat('tail','#c83f2b',{emissive:'#b83225',emissiveIntensity:.08});
  const body=new THREE.Group();body.name='fixed_chassis';root.add(body);
  const yaw=new THREE.Group();yaw.name='launcher_yaw';yaw.position.set(0,1.34,-1.13);root.add(yaw);
  const rig=MLRS_RIG,foldedArmAngle=Math.acos((rig.transportTopY-rig.baseY)/rig.armLength);
  const armBaseZ=rig.armLength*Math.sin(foldedArmAngle)-rig.podOffsetZ;
  const driveZ=(rig.actuatorY-rig.baseY-rig.driveY*Math.cos(foldedArmAngle))/Math.sin(foldedArmAngle);
  const rocker=new THREE.Group();rocker.name='folding_yellow_rockers';rocker.position.set(0,rig.baseY,armBaseZ);yaw.add(rocker);
  const tilt=new THREE.Group();tilt.name='launcher_elevation';yaw.add(tilt);
  const pod=new THREE.Group();pod.name='eight_tube_pod';pod.position.set(0,rig.podOffsetY,rig.podOffsetZ);pod.updateMatrix();tilt.add(pod);
  const hydraulics=new THREE.Group();hydraulics.name='hydraulic_assembly';yaw.add(hydraulics);
  const antenna=new THREE.Group();antenna.name='pod_rear_antenna';yaw.add(antenna);
  const mergeGroups=[body,yaw,rocker,tilt,pod,antenna],wheels=[],locks=[];

  // Compact ladder chassis; wheel centers are independent of body proportions.
  for(const s of [-1,1])box(body,[s*.58,.75,-.02],[.17,.24,4.49],mats.frame,.025,'chassis_rail');
  for(const z of [-2.14,-1.13,.09,1.38,2.20])box(body,[0,.72,z],[1.47,.14,.15],mats.edge,.015,'crossmember');
  for(const z of MLRS_SPEC.axleZ){cylinder(body,[0,.58,z],.095,.095,2.02,mats.frame,'x',10,'axle');box(body,[0,.55,z],[.36,.25,.30],mats.frame,.055,'differential');for(const s of [-1,1]){box(body,[s*.66,.70,z],[.105,.065,.66],mats.edge,.012,'leaf_spring');box(body,[s*.66,.75,z],[.12,.055,.49],mats.frame,.01);}}
  box(body,[0,1.245,-.88],[2.28,.17,3.20],mats.armor,.035,'flatbed');
  box(body,[0,1.337,-.89],[1.99,.025,3.07],mats.shade,.008,'bed_inset');
  for(const s of [-1,1]){
    box(body,[s*1.125,1.255,-.90],[.13,.22,3.20],mats.armor,.025,'bed_edge');
    box(body,[s*1.13,1.365,-.90],[.14,.035,3.17],mats.light,.008,'bed_edge_cap');
    for(const z of [-2.30,-1.62,-.95,-.28,.48]){box(body,[s*1.20,1.26,z],[.023,.10,.18],mats.shade,.006,'bed_join');for(const dz of [-.055,.055])cylinder(body,[s*1.217,1.26,z+dz],.015,.015,.018,mats.edge,'x',6,'bed_bolt');}
    // Short tank and separate gray equipment box clear both adjacent tires.
    box(body,[s*.96,.81,.40],[.38,.61,.57],mats.armor,.067,'fuel_tank');
    for(const z of [.17,.63])box(body,[s*1.16,.81,z],[.034,.58,.047],mats.shade,.008,'fuel_strap');
    cylinder(body,[s*.97,1.13,.43],.052,.052,.043,mats.edge,'y',8,'filler_cap');
    box(body,[s*.99,.81,.012],[.40,.59,.22],mats.edge,.028,'utility_box');
    box(body,[s*1.205,.81,.012],[.02,.44,.14],mats.frame,.006);
    for(const y of [.60,1.02])cylinder(body,[s*1.223,y,.012],.014,.014,.015,mats.metal,'x',6);
    box(body,[s*.88,1.425,-.22],[.44,.15,.67],mats.armor,.020,'equipment_bin');
    box(body,[s*.88,1.509,-.22],[.46,.018,.69],mats.light,.005,'equipment_lid');
    box(body,[s*1.115,1.45,-.42],[.034,.063,.075],mats.edge,.007,'equipment_latch');
    for(const z of [-.49,.05])cylinder(body,[s*1.113,1.42,z],.014,.014,.016,mats.shade,'x',6,'box_bolt');
  }

  // Shorter cab rear, taller tires and a visibly narrower roof replace the boxy V1.0 shell.
  const cabProfile=[[.91,1.31,1.12],[1.99,1.31,1.12],[2.25,.85,1.05],[2.54,.85,1.04],[2.54,1.34,1.09],[2.30,1.55,1.12],[1.94,2.17,1.00],[1.04,2.21,1.00],[.91,2.10,1.07]];
  mesh(body,taperedProfile(cabProfile),mats.armor,[0,0,0],'tapered_cab_shell');
  const cabX=y=>1.12-Math.max(0,y-1.55)*(.12/.62);
  // Roof cap follows the cab taper; hatch is a shallow sloped cover, not a second roof.
  mesh(body,loft([{y:2.185,points:outline(2.01,1.00,.065,1.48)},{y:2.23,points:outline(1.96,.94,.065,1.48)}]),mats.light,[0,0,0],'chamfered_roof');
  mesh(body,loft([{y:2.23,points:outline(.71,.48,.055,1.38)},{y:2.335,points:outline(.52,.32,.035,1.36)}]),mats.armor,[0,0,0],'low_roof_hatch');
  for(const s of [-1,1]){box(body,[s*.72,2.258,1.20],[.12,.046,.13],mats.frame,.012,'roof_fitting');box(body,[s*.69,2.25,1.74],[.11,.025,.10],mats.shade,.005);}
  // Three front levels: inclined hood, recessed service panel and low dark bumper.
  box(body,[0,1.09,2.548],[1.44,.34,.045],mats.armor,.02,'front_service_panel');
  for(const x of [-.65,.65])for(const y of [.96,1.22])cylinder(body,[x,y,2.582],.016,.016,.015,mats.shade,'z',6,'front_panel_bolt');
  box(body,[0,.885,2.58],[.64,.043,.024],mats.black,.005,'front_lower_slot');
  box(body,[0,.715,2.55],[2.44,.32,.22],mats.frame,.044,'front_bumper');
  box(body,[0,.715,2.678],[1.27,.23,.035],mats.edge,.015,'bumper_plate');
  for(const s of [-1,1]){
    box(body,[s*.929,1.055,2.605],[.36,.29,.105],mats.frame,.024,'headlight_housing');
    box(body,[s*.929,1.055,2.665],[.285,.225,.022],mats.shade,.009,'headlight_bezel');
    box(body,[s*.929,1.055,2.68],[.238,.173,.018],mats.lamp,.008,'headlight_lens');
    box(body,[s*.955,.715,2.687],[.38,.255,.040],mats.edge,.018,'bumper_end');
    box(body,[s*.955,.715,2.714],[.215,.156,.018],mats.frame,.006);
    box(body,[s*.955,.715,2.727],[.157,.125,.016],mats.amber,.005,'lower_amber_lamp');
    rod(body,[s*.66,.67,2.73],[s*.66,.51,2.73],.025,mats.shade,8,'tow_loop');
    rod(body,[s*.81,.67,2.73],[s*.81,.51,2.73],.025,mats.shade,8);
    rod(body,[s*.66,.51,2.73],[s*.81,.51,2.73],.027,mats.shade,8);
    box(body,[s*1.11,1.16,2.40],[.035,.17,.09],mats.amber,.009,'front_side_marker');
  }
  // Trapezoid glazing follows the narrowing shell, with real gasket and center post.
  const windZ=y=>2.30-(y-1.55)*(.36/.62);
  function frontPane(x0,x1,top0,top1,y0,y1,material,offset,name){return face(body,[[x0,y0,windZ(y0)+offset],[x1,y0,windZ(y0)+offset],[top1,y1,windZ(y1)+offset],[top0,y1,windZ(y1)+offset]],material,name);}
  for(const s of [-1,1]){
    const lo=s<0?[-.990,-.022]:[.022,.990],hi=s<0?[-.913,-.022]:[.022,.913];
    const glassLo=s<0?[-.955,-.047]:[.047,.955],glassHi=s<0?[-.880,-.047]:[.047,.880];
    frontPane(...lo,...hi,1.604,2.130,mats.frame,.008,'windscreen_gasket');
    frontPane(...glassLo,...glassHi,1.645,2.095,mats.glass,.015,'windscreen');
    const xx=s*.46;rod(body,[xx-.145,1.665,windZ(1.665)+.029],[xx+.14,1.677,windZ(1.677)+.029],.009,mats.black,6,'small_wiper');
    rod(body,[xx+.10,1.676,windZ(1.676)+.029],[xx+.15,1.626,windZ(1.626)+.025],.009,mats.frame,6);
    const latch=box(body,[s*.77,1.445,2.428],[.115,.045,.14],mats.edge,.01,'hood_latch');latch.rotation.x=-.48;
    for(const x of [s*.70,s*.97])cylinder(body,[x,1.515,2.35],.011,.011,.018,mats.shade,'z',6);
  }
  // Door panels retain the wheel-arch cutout and sit on the actual sloping side plane.
  for(const s of [-1,1]){
    const sideFace=(points,offset,material,name)=>face(body,(s<0?points:[...points].reverse()).map(([z,y])=>[s*(cabX(y)+offset),y,z]),material,name);
    sideFace([[.99,1.345],[1.96,1.345],[2.22,1.59],[1.87,2.155],[.99,2.155]],.009,mats.shade,'door_seam');
    sideFace([[1.025,1.374],[1.938,1.374],[2.175,1.599],[1.847,2.13],[1.025,2.13]],.015,mats.armor,'door_skin');
    sideFace([[1.072,1.684],[2.09,1.684],[1.834,2.11],[1.072,2.11]],.023,mats.frame,'side_glass_gasket');
    sideFace([[1.11,1.72],[2.025,1.72],[1.812,2.075],[1.11,2.075]],.030,mats.glass,'side_glass');
    sideFace([[1.28,1.707],[1.313,1.707],[1.313,2.095],[1.28,2.095]],.037,mats.armor,'window_post');
    box(body,[s*1.145,1.588,1.16],[.045,.063,.17],mats.frame,.009,'door_handle');
    for(const y of [1.44,1.99])box(body,[s*(cabX(y)+.034),y,1.025],[.045,.083,.085],mats.shade,.01,'door_hinge');
    box(body,[s*1.09,.87,2.15],[.34,.095,.38],mats.edge,.018,'cab_step');
    for(const z of [2.03,2.12,2.21,2.30])box(body,[s*1.10,.924,z],[.24,.015,.024],mats.frame,.003);
    // The broad face is transverse to the truck, instead of a thin fore-aft slab.
    const mirrorBase=new THREE.Vector3(s*1.30,1.85,1.65);
    const mirrorRotation=new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0,1,0),s*THREE.MathUtils.degToRad(12));
    const mirrorPoint=local=>new THREE.Vector3(...local).applyQuaternion(mirrorRotation).add(mirrorBase);
    const mirrorBox=(local,size,material,b,name)=>{const o=box(body,mirrorPoint(local).toArray(),size,material,b,name);o.quaternion.copy(mirrorRotation);return o;};
    rod(body,[s*cabX(2.025),2.025,1.62],mirrorPoint([-s*.090,.185,-.015]).toArray(),.024,mats.frame,8,'mirror_upper_arm');
    rod(body,[s*cabX(1.625),1.625,1.62],mirrorPoint([-s*.090,-.185,-.015]).toArray(),.024,mats.frame,8,'mirror_lower_arm');
    mirrorBox([0,0,0],[.245,.45,.125],mats.frame,.026,'deployed_mirror');
    mirrorBox([0,0,-.069],[.188,.355,.018],mats.mirror,.008,'mirror_surface');
    mirrorBox([0,0,.069],[.182,.350,.016],mats.edge,.008,'mirror_back_cover');
    mirrorBox([-s*.074,0,.082],[.018,.29,.014],mats.frame,.004,'mirror_back_rib');
  }

  // Continuous angular arches, with no disconnected caps at the shoulder corners.
  const frontArch=[[.60,.68],[.60,.99],[.96,1.39],[1.80,1.39],[2.16,.99],[2.16,.68],[2.02,.68],[2.02,.94],[1.75,1.265],[1.01,1.265],[.74,.94],[.74,.68]];
  const rearArch=[[.08,.68],[.08,1.04],[-.15,1.335],[-2.49,1.335],[-2.66,1.01],[-2.66,.68],[-2.52,.68],[-2.46,.96],[-2.26,1.23],[-1.56,1.23],[-1.34,.96],[-1.31,.80],[-1.28,.96],[-1.06,1.23],[-.36,1.23],[-.14,.96],[-.06,.68]];
  const frontLip=[[.60,.68],[.60,.99],[.96,1.39],[1.80,1.39],[2.16,.99],[2.16,.68],[2.115,.68],[2.115,.975],[1.78,1.345],[.98,1.345],[.645,.975],[.645,.68]];
  const rearLip=[[.08,.68],[.08,1.04],[-.15,1.335],[-2.49,1.335],[-2.66,1.01],[-2.66,.68],[-2.615,.68],[-2.615,.99],[-2.47,1.29],[-.17,1.29],[.035,1.02],[.035,.68]];
  for(const s of [-1,1])for(const [shape,lip,name]of [[frontArch,frontLip,'front_arch'],[rearArch,rearLip,'rear_arch']]){
    mesh(body,sidePrism(shape,.36),mats.frame,[s*1.11,0,0],name);
    mesh(body,sidePrism(lip,.028),mats.edge,[s*1.305,0,0],name+'_edge');
  }

  // Thick sidewalls and smaller plain gold hubs match the blueprint wheel design.
  const tireProfile=[[.245,-.185],[.31,-.225],[.43,-.248],[.50,-.228],[.554,-.18],[.575,-.12],[.575,.12],[.554,.18],[.50,.228],[.43,.248],[.31,.225],[.245,.185],[.245,-.185]];
  const rimProfile=[[0,-.032],[.16,-.032],[.232,-.020],[.258,.009],[.268,.036],[.257,.055],[.233,.055],[.214,.003],[.158,-.018],[.142,.024],[.108,.057],[0,.057]];
  function buildWheel(parent,side,{spare=false}={}){
    const roll=new THREE.Group();roll.name=spare?'spare_tire':'wheel_roll';parent.add(roll);mergeGroups.push(roll);
    const tire=mesh(roll,turned(tireProfile,24),mats.rubber,[0,0,0],'tire_sidewall');tire.rotation.z=-Math.PI/2;
    for(let i=0;i<24;i++)for(const half of [-1,1]){const a=i/24*Math.PI*2+(half>0?.035:0),r=.574;const tread=box(roll,[half*.115,Math.cos(a)*r,Math.sin(a)*r],[.23,.031,.124],mats.tread,.010,'tire_tread');tread.rotation.x=a;tread.rotation.y=half*.12;}
    const rg=turned(rimProfile,24).toNonIndexed(),rp=rg.attributes.position,colors=[];
    for(let i=0;i<rp.count;i+=3){let r=0,y=0;for(let j=0;j<3;j++){r+=Math.hypot(rp.getX(i+j),rp.getZ(i+j))/3;y+=rp.getY(i+j)/3;}const value=r>.14&&r<.238&&y<.026?.60:1;for(let j=0;j<3;j++)colors.push(value,value,value);}
    rg.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));const rim=mesh(roll,rg,mats.armor,[side*.182,0,0],'small_recessed_rim');rim.rotation.z=-side*Math.PI/2;
    cylinder(roll,[side*.242,0,0],.181,.181,.040,mats.shade,'x',20,'hub_seat');
    cylinder(roll,[side*.267,0,0],.168,.176,.025,mats.armor,'x',20,'plain_hub');
    cylinder(roll,[side*.282,0,0],.153,.159,.012,mats.light,'x',20,'hub_cap');
    return roll;
  }
  for(const [i,z]of MLRS_SPEC.axleZ.entries())for(const s of [-1,1]){const steer=new THREE.Group();steer.name=(i===0?'front':'rear_'+i)+(s>0?'_left_steer':'_right_steer');steer.position.set(s*1.04,.59,z);root.add(steer);const roll=buildWheel(steer,s);wheels.push({steer,roll,front:i===0,side:s,axle:i});}
  // A full-size spare rises behind the shortened rear cab wall.
  box(body,[.20,1.43,.64],[1.65,.13,.14],mats.frame,.018,'spare_carrier');
  const sparePivot=new THREE.Group();sparePivot.name='fixed_spare';sparePivot.position.set(.60,1.83,.63);sparePivot.rotation.y=Math.PI/2;body.add(sparePivot);
  const spare=buildWheel(sparePivot,1,{spare:true});spare.scale.setScalar(.91);
  box(body,[-.69,1.70,.59],[.23,.69,.22],mats.shade,.022,'spare_equipment');
  box(body,[-.69,2.047,.59],[.25,.038,.24],mats.light,.008);
  for(const y of [1.47,1.87])box(body,[-.824,y,.59],[.024,.09,.073],mats.edge,.008);

  // Raised rear corner blocks, low central frame and separate rubber mud flaps.
  box(body,[0,.84,-2.48],[1.75,.61,.13],mats.frame,.035,'rear_frame');
  box(body,[0,.82,-2.563],[.65,.39,.045],mats.edge,.018,'rear_center_panel');
  for(const s of [-1,1]){
    box(body,[s*.96,1.16,-2.43],[.49,.33,.18],mats.armor,.024,'rear_light_block');
    box(body,[s*.96,1.16,-2.532],[.39,.225,.024],mats.frame,.008);
    box(body,[s*1.035,1.16,-2.553],[.135,.15,.021],mats.tail,.006,'tail_lamp');
    box(body,[s*.877,1.16,-2.553],[.125,.15,.021],mats.amber,.006,'rear_indicator');
    box(body,[s*1.055,.64,-2.46],[.46,.53,.055],mats.rubber,.009,'rear_mud_flap');
    box(body,[s*1.08,1.43,-2.21],[.22,.19,.36],mats.armor,.022,'rear_upper_box');
    for(const x of [s*.47,s*.70])cylinder(body,[x,.94,-2.597],.017,.017,.018,mats.metal,'z',6,'rear_bolt');
  }
  box(body,[0,.49,-2.57],[.25,.15,.15],mats.frame,.018,'tow_block');rod(body,[-.09,.48,-2.67],[.09,.48,-2.67],.026,mats.shade,8,'rear_tow_loop');
  for(const s of [-1,1]){rod(body,[s*1.17,1.36,-2.41],[s*1.17,1.57,-2.40],.032,mats.shade,8,'rear_rail');rod(body,[s*1.17,1.57,-2.40],[s*1.17,1.38,-2.12],.032,mats.shade,8);}

  // Broad yellow two-pin rockers match the blueprint's visual load-bearing frame.
  // The upper trunnions move with the rockers; the pod has its own coaxial tilt.
  cylinder(yaw,[0,.005,0],.56,.60,.08,mats.frame,'y',24,'swivel_bearing');cylinder(yaw,[0,.052,0],.50,.55,.028,mats.shade,'y',24,'swivel_ring');
  for(const side of [-1,1]){
    box(yaw,[side*.94,.070,armBaseZ],[.34,.140,.43],mats.armor,.028,'rocker_anchor_foot');
    box(yaw,[side*.94,.145,armBaseZ],[.30,.028,.34],mats.shade,.009,'rocker_anchor_cap');
    const armProfile=[[-.12,-.10],[.11,-.10],[.13,.06],[.105,rig.armLength-.10],[.055,rig.armLength+.10],[-.055,rig.armLength+.10],[-.11,rig.armLength-.06],[-.13,.08]];
    mesh(rocker,sidePrism(armProfile,.19),mats.armor,[side*.94,0,0],'broad_yellow_rocker');
    // Raised side skin leaves a broad solid face between the two large pin covers.
    mesh(rocker,sidePrism([[-.086,.09],[.087,.09],[.067,rig.armLength-.075],[-.065,rig.armLength-.075]],.018),mats.light,[side*1.045,0,0],'rocker_face_relief');
    for(const [y,r,name]of [[0,.151,'lower'],[rig.armLength,.135,'upper']]){
      cylinder(rocker,[side*1.044,y,0],r+.011,r+.011,.027,mats.shade,'x',20,'rocker_'+name+'_washer');
      cylinder(rocker,[side*1.067,y,0],r,r,.032,mats.armor,'x',20,'rocker_'+name+'_pin');
      cylinder(rocker,[side*1.088,y,0],r*.67,r*.67,.016,mats.light,'x',16,'rocker_'+name+'_cap');
      cylinder(rocker,[side*1.101,y,0],.027,.027,.014,mats.shade,'x',8,'rocker_'+name+'_bolt');
    }
    // Separate upper stub axles keep the interior clear for the folded actuators.
    cylinder(tilt,[side*.89,0,0],.082,.082,.31,mats.frame,'x',16,'upper_carrier_stub');
    box(pod,[side*.84,-.035,0],[.105,.070,2.43],mats.frame,.015,'black_pod_cradle_rail');
    box(yaw,[side*.75,.035,-.12],[.095,.055,2.14],mats.frame,.012,'cradle_longeron');
    box(yaw,[side*.66,.049,-1.08],[.23,.09,.27],mats.shade,.016,'cylinder_anchor_foot');
    for(const z of [-.75,.73]){
      box(yaw,[side*.46,.0245,z],[.27,.047,.42],mats.shade,.012,'transport_saddle');
      box(yaw,[side*.46,.064,z],[.22,.027,.34],mats.rubber,.008,'saddle_pad');
    }
    const lock=new THREE.Group();lock.name='transport_lock';lock.position.set(side*.99,.15,.73);lock.userData.side=side;yaw.add(lock);locks.push(lock);mergeGroups.push(lock);
    cylinder(lock,[0,0,0],.042,.042,.18,mats.edge,'z',10,'lock_hinge');
    box(lock,[-side*.058,.052,0],[.15,.060,.145],mats.shade,.009,'lock_jaw');
    box(lock,[side*.018,-.045,0],[.042,.13,.08],mats.frame,.007,'lock_lever');
  }
  box(rocker,[0,rig.driveY,driveZ],[1.89,.085,.10],mats.frame,.014,'rocker_drive_crossbar');

  // The pod is shorter, steeper and farther aft; mouths have near-square proportions.
  const frontZ=1.30,rearZ=-1.30,W=1.78,H=.84;
  mesh(pod,tubeRing(W,H,.045,.037,rearZ,frontZ-.03),mats.armor,[0,H/2,0],'pod_chamfered_shell');
  box(pod,[0,H/2,rearZ-.023],[W-.025,H-.025,.073],mats.armor,.032,'pod_back');
  for(let row=0;row<2;row++)for(let col=0;col<4;col++){
    const x=(col-1.5)*.43,y=.222+row*.396;
    mesh(pod,tubeRing(.414,.370,.046,.021,frontZ-.10,frontZ+.024),mats.armor,[x,y,0],'tube_'+row+'_'+col+'_rim');
    mesh(pod,tubeRing(.382,.338,.038,.010,frontZ-.12,frontZ+.009),mats.liner,[x,y,0],'tube_'+row+'_'+col+'_bezel');
    mesh(pod,tubeRing(.362,.318,.033,.011,frontZ-.55,frontZ-.017),mats.inner,[x,y,0],'tube_'+row+'_'+col+'_sleeve');
    const cap=[[-.157,-.145],[.157,-.145],[.177,-.125],[.177,.125],[.157,.145],[-.157,.145],[-.177,.125],[-.177,-.125]];
    face(pod,cap.map(([xx,yy])=>[xx+x,yy+y,frontZ-.556]),mats.black,'tube_'+row+'_'+col+'_deep_cap');
  }
  for(const s of [-1,1]){
    for(let i=0;i<3;i++){const z=-.84+i*.83;box(pod,[s*.897,.42,z],[.034,.70,.79],mats.armor,.012,'pod_side_panel');for(const y of [.12,.72])for(const dz of [-.30,.30])cylinder(pod,[s*.922,y,z+dz],.014,.014,.016,mats.shade,'x',6,'pod_panel_rivet');if(i===2){for(const y of [.19,.63])box(pod,[s*.935,y,z+.33],[.023,.105,.052],mats.light,.004,'panel_hinge');box(pod,[s*.933,.42,z-.33],[.025,.095,.056],mats.shade,.005,'panel_latch');}}
    for(const z of [-1.255,-.425,.405,1.245])box(pod,[s*.918,.42,z],[.042,.80,.035],mats.light,.007,'pod_panel_join');
    for(const z of [-.75,.73])box(pod,[s*.46,-.055,z],[.17,.115,.58],mats.frame,.018,'pod_underside_rail');
    box(pod,[s*.65,.43,-1.365],[.29,.49,.083],mats.shade,.021,'rear_cover');
    box(pod,[s*.57,.73,-1.42],[.18,.075,.072],mats.armor,.010,'rear_hinge');
  }
  box(pod,[.60,.40,-1.43],[.35,.40,.11],mats.frame,.022,'rear_electrical_box');
  box(pod,[.60,.40,-1.493],[.22,.26,.02],mats.edge,.007);
  for(const x of [.47,.73])for(const y of [.26,.54])cylinder(pod,[x,y,-1.51],.012,.012,.014,mats.shade,'z',6);
  box(pod,[.978,.41,-1.075],[.115,.405,.405],mats.frame,.022,'side_control_box');
  box(pod,[1.044,.41,-1.075],[.024,.31,.31],mats.edge,.008,'side_control_cover');
  for(const y of [.285,.535])for(const z of [-1.20,-.95])cylinder(pod,[1.062,y,z],.013,.013,.016,mats.shade,'x',6,'control_cover_bolt');
  // Antenna base follows the actual rear corner; the rod stays upright in yaw space.
  box(antenna,[0,.055,0],[.15,.16,.16],mats.frame,.018,'antenna_foot');cylinder(antenna,[0,.19,0],.043,.052,.17,mats.edge,'y',10,'antenna_spring');
  rod(antenna,[0,.26,0],[0,.85,0],.011,mats.frame,6,'antenna');rod(antenna,[0,.85,0],[0,1.05,0],.0055,mats.black,6,'antenna_tip');
  const struts=[];
  for(const s of [-1,1]){
    const lower=cylinder(hydraulics,[0,0,0],.085,.085,1,mats.frame,'y',12,'hydraulic_barrel');
    const upper=cylinder(hydraulics,[0,0,0],.042,.042,1,mats.metal,'y',12,'hydraulic_rod');
    const collar=cylinder(hydraulics,[0,0,0],.095,.095,.048,mats.edge,'y',12,'barrel_gland');
    cylinder(hydraulics,[s*.66,rig.actuatorY,-1.08],.080,.080,.18,mats.shade,'x',12,'strut_base');
    const pin2=cylinder(hydraulics,[0,0,0],.075,.075,.18,mats.shade,'x',12,'strut_top');
    const hoses=Array.from({length:4},()=>cylinder(hydraulics,[0,0,0],.013,.013,1,mats.black,'y',6,'flex_hose'));
    struts.push({lower,upper,collar,pin2,hoses,side:s,barrelLength:MLRS_ANIMATION.barrelLength,base:new THREE.Vector3(s*.66,rig.actuatorY,-1.08),top:new THREE.Vector3(s*.66,rig.driveY,driveZ),topFrame:rocker});
  }
  let aim={yaw:0,elevation:MLRS_SPEC.defaultElevation};
  const axisY=new THREE.Vector3(0,1,0),direction=new THREE.Vector3(),top=new THREE.Vector3(),joint=new THREE.Vector3();
  const hosePoints=Array.from({length:5},()=>new THREE.Vector3());
  const between=(o,a,b)=>{o.position.copy(a).add(b).multiplyScalar(.5);direction.copy(b).sub(a);o.scale.y=direction.length();o.quaternion.setFromUnitVectors(axisY,direction.normalize());};
  function setAim(yawDegrees=0,elevationDegrees=MLRS_SPEC.defaultElevation){
    if(!Number.isFinite(yawDegrees)||!Number.isFinite(elevationDegrees))throw new Error('Aim inputs must be finite');
    aim={yaw:THREE.MathUtils.clamp(yawDegrees,-100,100),elevation:THREE.MathUtils.clamp(elevationDegrees,0,MLRS_SPEC.maxElevation)};yaw.rotation.y=THREE.MathUtils.degToRad(aim.yaw);
    const lift=THREE.MathUtils.smoothstep(aim.elevation,0,rig.fullyRaisedAt),armAngle=THREE.MathUtils.lerp(foldedArmAngle,THREE.MathUtils.degToRad(rig.raisedArmAngle),lift);
    rocker.rotation.x=-armAngle;rocker.updateMatrix();
    tilt.position.set(0,rig.armLength,0).applyMatrix4(rocker.matrix);tilt.rotation.x=-THREE.MathUtils.degToRad(aim.elevation);tilt.updateMatrix();
    for(const st of struts){
      top.copy(st.top).applyMatrix4(st.topFrame.matrix);direction.copy(top).sub(st.base).normalize();joint.copy(st.base).addScaledVector(direction,st.barrelLength);
      between(st.lower,st.base,joint);between(st.upper,joint,top);st.pin2.position.copy(top);st.collar.position.copy(joint);st.collar.quaternion.copy(st.lower.quaternion);
      for(let i=0;i<5;i++){const t=i/4;hosePoints[i].copy(st.base).lerp(joint,t);hosePoints[i].x+=st.side*(.075+Math.sin(t*Math.PI)*.10);hosePoints[i].y+=Math.sin(t*Math.PI)*(.035+.015*Math.cos(THREE.MathUtils.degToRad(aim.elevation)));}
      for(let i=0;i<4;i++)between(st.hoses[i],hosePoints[i],hosePoints[i+1]);
    }
    antenna.position.set(.77,.77,-1.35).applyMatrix4(pod.matrix).applyMatrix4(tilt.matrix);return root;
  }
  setAim();
  const colourBatcher=performance?createColourBatcher():null;
  if(batch)for(const parent of mergeGroups){const sources=parent.children.filter(o=>o.isMesh);if(!sources.length)continue;if(performance)colourBatcher.merge(parent,sources,parent.name+'_batch');else mergeSameMaterial(parent);}
  if(performance&&batch)for(const side of [-1,1]){const same=wheels.filter(w=>w.side===side),templates=same[0].roll.children;for(const w of same.slice(1))w.roll.children.forEach((o,i)=>{o.geometry.dispose();o.geometry=templates[i].geometry;o.material=templates[i].material;});}
  function setFaction(next){const c=palettes[next];if(!c)return false;mats.armor.color.set(c[0]);mats.light.color.set(c[1]);mats.shade.color.set(c[2]);colourBatcher?.refresh();root.userData.faction=next;return true;}
  const motion=createWheelMotion(root,wheels,{radius:MLRS_SPEC.wheelRadius,wheelbase:2.69,track:2.08});
  let triangles=0,meshes=0;root.traverse(o=>{if(o.isMesh){triangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;meshes++;}});
  root.userData={version:'1.5.1',kind:'MLRS',faction,performance,triangles,meshes,tubes:8,wheelCount:6,dimensions:MLRS_SPEC};
  root.setFaction=setFaction;root.setAim=setAim;root.getAim=()=>({...aim});root.advanceMotion=motion.advance;root.resetMotion=motion.reset;root.motionState=motion.state;
  root.parts={body,yaw,rocker,tilt,pod,antenna,wheels,struts,locks};root.getTubeMuzzles=()=>Array.from({length:8},(_,i)=>pod.localToWorld(new THREE.Vector3((i%4-1.5)*.43,.222+Math.floor(i/4)*.396,frontZ+.03)));
  const animation=createLauncherAnimation(root,{applyAim:setAim,getAim:root.getAim,pod,locks});
  root.setAim=animation.setAim;root.deploy=animation.deploy;root.stow=animation.stow;root.fireSalvo=animation.fire;root.reloadRockets=animation.reload;root.updateAnimation=animation.update;root.resetAnimation=animation.reset;root.animationState=animation.state;
  root.parts.effects=animation.effects;
  root.userData.reservedEffectGeometryTriangles=0;root.userData.reservedEffectMeshes=0;
  animation.effects.traverse(o=>{if(o.isMesh){root.userData.reservedEffectGeometryTriangles+=(o.geometry.index?.count??o.geometry.attributes.position.count)/3;root.userData.reservedEffectMeshes++;}});
  return root;
}
