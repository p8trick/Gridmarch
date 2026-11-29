import * as THREE from 'three';
import {mergeSameMaterial} from './geometry.js';

// Stylized animation timings/units, not a ballistic or hydraulic simulation.
export const MLRS_ANIMATION=Object.freeze({interval:.19,rocketLife:.72,smokeLife:1.35,flashLife:.12,deployTime:1.55,stowTime:1.55,barrelLength:.70,defaultElevation:40,maxElevation:45,minFiringElevation:22});
const ORDER=[0,3,4,7,1,2,5,6];
const ease=t=>{t=THREE.MathUtils.clamp(t,0,1);return t*t*(3-2*t);};

export function createLauncherAnimation(root,{applyAim,getAim,pod,locks}){
  const effects=new THREE.Group();effects.name='rocket_effects_world_space';effects.matrixAutoUpdate=false;effects.visible=false;root.add(effects);
  const silver=new THREE.MeshStandardMaterial({color:'#a4aaa4',roughness:.6,metalness:.25,flatShading:true});
  const dark=new THREE.MeshStandardMaterial({color:'#404a4d',roughness:.8,flatShading:true});
  const hot=new THREE.MeshBasicMaterial({color:'#fff1a4'}),orange=new THREE.MeshBasicMaterial({color:'#ff9a32',transparent:true,opacity:.86,depthWrite:false});
  const smokeMaterial=new THREE.MeshBasicMaterial({color:'#d7d5c7',transparent:true,opacity:.30,depthWrite:false});
  const geometries={body:new THREE.CylinderGeometry(.060,.060,.34,8),nose:new THREE.ConeGeometry(.061,.16,8),fin:new THREE.BoxGeometry(.21,.018,.12),flame:new THREE.ConeGeometry(.11,.46,7),core:new THREE.ConeGeometry(.055,.28,7),flash:new THREE.IcosahedronGeometry(.14,0),puff:new THREE.IcosahedronGeometry(1,0)};
  const pools=Array.from({length:8},(_,tube)=>{
    const rocket=new THREE.Group();rocket.name='rocket_'+tube;effects.add(rocket);
    const body=new THREE.Mesh(geometries.body,silver);body.rotation.x=Math.PI/2;rocket.add(body);
    const nose=new THREE.Mesh(geometries.nose,dark);nose.rotation.x=Math.PI/2;nose.position.z=.25;rocket.add(nose);
    for(let i=0;i<2;i++){const fin=new THREE.Mesh(geometries.fin,dark);fin.position.z=-.12;fin.rotation.z=i*Math.PI/2;rocket.add(fin);}
    mergeSameMaterial(rocket);
    const plume=new THREE.Mesh(geometries.flame,orange);plume.rotation.x=-Math.PI/2;plume.position.z=-.39;rocket.add(plume);
    const core=new THREE.Mesh(geometries.core,hot);core.rotation.x=-Math.PI/2;core.position.z=-.30;rocket.add(core);
    const flash=new THREE.Mesh(geometries.flash,hot);flash.name='muzzle_flash_'+tube;effects.add(flash);
    rocket.visible=flash.visible=false;
    return {tube,rocket,plume,core,flash,origin:new THREE.Vector3(),direction:new THREE.Vector3(),quaternion:new THREE.Quaternion(),launchedAt:-Infinity,launchCount:0};
  });
  const smoke=new THREE.InstancedMesh(geometries.puff,smokeMaterial,24);smoke.name='pooled_launch_smoke';smoke.frustumCulled=false;smoke.instanceMatrix.setUsage(THREE.DynamicDrawUsage);effects.add(smoke);
  const dummy=new THREE.Object3D(),tmp=new THREE.Vector3(),worldScale=new THREE.Vector3(),worldQuaternion=new THREE.Quaternion();
  const loaded=Array(8).fill(true),events=[];
  let clock=0,transition=null,sequence=null,queued=null,returnPending=false,lockOpen=1,phase='ready';
  const setLocks=value=>{lockOpen=THREE.MathUtils.clamp(value,0,1);for(const lock of locks)lock.rotation.z=-lock.userData.side*lockOpen*1.18;};
  const busy=()=>!!(transition||sequence||queued||returnPending);
  function beginTransition(kind,target=MLRS_ANIMATION.defaultElevation){
    const from=getAim(),to=THREE.MathUtils.clamp(target,MLRS_ANIMATION.minFiringElevation,MLRS_ANIMATION.maxElevation);
    const unlocking=kind==='deploy'&&lockOpen<1;
    // Already raised: only change pitch. Never re-close transport locks in midair.
    if(kind==='deploy'&&!unlocking&&Math.abs(to-from.elevation)<1e-6){phase='ready';return;}
    if(kind==='stow'&&Math.abs(from.elevation)<1e-6&&Math.abs(from.yaw)<1e-6&&lockOpen===0){phase='stowed';return;}
    const duration=kind==='stow'?MLRS_ANIMATION.stowTime:unlocking?MLRS_ANIMATION.deployTime:THREE.MathUtils.clamp(MLRS_ANIMATION.deployTime*Math.abs(to-from.elevation)/MLRS_ANIMATION.defaultElevation,.12,MLRS_ANIMATION.deployTime);
    transition={kind,time:0,from,to,unlocking,fromLockOpen:lockOpen,duration};
    phase=kind==='stow'?'stowing':unlocking?'deploying':'adjusting';
  }
  function deploy(elevation=MLRS_ANIMATION.defaultElevation){if(busy())return false;if(!Number.isFinite(elevation))throw new Error('Elevation must be finite');beginTransition('deploy',elevation);return true;}
  function stow(){if(busy())return false;beginTransition('stow');return true;}
  function setAim(yaw=0,elevation=MLRS_ANIMATION.defaultElevation){
    if(busy())return false;if(!Number.isFinite(yaw)||!Number.isFinite(elevation))throw new Error('Aim inputs must be finite');
    applyAim(elevation<MLRS_ANIMATION.minFiringElevation?0:yaw,elevation);setLocks(elevation>0?1:0);phase=elevation<=0?'stowed':'ready';return root;
  }
  function beginSalvo(options,age=0){
    sequence={time:0,next:0,order:ORDER.filter(i=>loaded[i]).slice(0,options.single?1:8),returnToTravel:!!options.returnToTravel};phase='firing';
    launch(sequence.order[0],age);sequence.next=1;
  }
  function fire(options={}){
    if(busy()||!loaded.some(Boolean))return false;
    if(getAim().elevation<MLRS_ANIMATION.minFiringElevation){if(options.autoDeploy===false)return false;queued={...options};beginTransition('deploy');return true;}
    beginSalvo(options);return true;
  }
  function launch(index,age){
    root.updateWorldMatrix(true,true);pod.getWorldQuaternion(worldQuaternion);root.getWorldScale(worldScale);
    const p=pools[index];pod.localToWorld(p.origin.set((index%4-1.5)*.43,.222+Math.floor(index/4)*.396,1.33));
    p.quaternion.copy(worldQuaternion);p.direction.set(0,0,1).applyQuaternion(worldQuaternion).normalize();p.launchedAt=clock-age;p.launchCount++;p.scale=worldScale.x;
    loaded[index]=false;events.push({tube:index,time:clock-age,origin:p.origin.toArray(),direction:p.direction.toArray()});
  }
  function updateTransition(dt){
    const t=transition;t.time+=dt;const duration=t.duration,normalized=Math.min(1,t.time/duration);
    if(t.kind==='deploy'){
      if(t.unlocking)setLocks(THREE.MathUtils.lerp(t.fromLockOpen,1,ease(normalized/.18)));
      const lift=t.unlocking?ease((normalized-.18)/.82):ease(normalized);applyAim(t.from.yaw,t.from.elevation+(t.to-t.from.elevation)*lift);
    }else{
      const turn=ease(normalized/.30),lower=ease((normalized-.30)/.55);applyAim(t.from.yaw*(1-turn),t.from.elevation*(1-lower));setLocks(1-ease((normalized-.85)/.15));
    }
    if(normalized<1)return 0;
    const left=Math.max(0,t.time-duration);transition=null;
    if(t.kind==='deploy'){phase='ready';if(queued){const options=queued;queued=null;beginSalvo(options,left);}}
    else phase='stowed';return left;
  }
  function renderEffects(){
    root.updateWorldMatrix(true,false);effects.matrix.copy(root.matrixWorld).invert();effects.matrixWorldNeedsUpdate=true;
    let active=0,smokeCount=0;
    for(const p of pools){
      const age=clock-p.launchedAt,scale=p.scale??1;p.rocket.visible=age>=0&&age<MLRS_ANIMATION.rocketLife;p.flash.visible=age>=0&&age<MLRS_ANIMATION.flashLife;
      if(p.rocket.visible){
        const distance=(8.0*age+7.5*age*age)*scale;p.rocket.position.copy(p.origin).addScaledVector(p.direction,distance);p.rocket.quaternion.copy(p.quaternion);p.rocket.scale.setScalar(scale);const pulse=1+.12*Math.sin(age*90+p.tube);p.plume.scale.set(pulse,1,pulse);active++;
      }
      if(p.flash.visible){p.flash.position.copy(p.origin).addScaledVector(p.direction,.14*scale);p.flash.quaternion.copy(p.quaternion);p.flash.scale.set(scale*(1-age/MLRS_ANIMATION.flashLife),scale*(1-age/MLRS_ANIMATION.flashLife),scale*1.6);active++;}
      for(let k=0;k<3;k++){
        const puffAge=age-k*.055;
        if(puffAge<0||puffAge>=MLRS_ANIMATION.smokeLife)continue;
        const fade=Math.pow(1-puffAge/MLRS_ANIMATION.smokeLife,.6),radius=(.09+puffAge*.22)*fade*scale;
        dummy.position.copy(p.origin).addScaledVector(p.direction,(.18+k*.22)*scale);dummy.position.x+=Math.sin(p.tube*2.1+k)*puffAge*.12*scale;dummy.position.y+=(puffAge*.38+k*.025)*scale;
        dummy.rotation.set(p.tube*.7,k*.9+puffAge*.2,p.tube+k);dummy.scale.setScalar(radius);dummy.updateMatrix();smoke.setMatrixAt(smokeCount++,dummy.matrix);
      }
    }
    smoke.count=smokeCount;smoke.visible=smokeCount>0;smoke.instanceMatrix.needsUpdate=true;effects.visible=active>0||smokeCount>0;return effects.visible;
  }
  function step(dt){
    const wasActive=busy()||effects.visible;clock+=dt;
    let sequenceDt=dt;
    if(transition){sequenceDt=updateTransition(dt);}
    if(sequence){
      sequence.time+=sequenceDt;
      while(sequence.next<sequence.order.length&&sequence.time+1e-9>=sequence.next*MLRS_ANIMATION.interval){const eventTime=sequence.next*MLRS_ANIMATION.interval;launch(sequence.order[sequence.next++],sequence.time-eventTime);}
      if(sequence.time>=(sequence.order.length-1)*MLRS_ANIMATION.interval+MLRS_ANIMATION.rocketLife){returnPending=sequence.returnToTravel;sequence=null;phase=returnPending?'clearing':'ready';}
    }
    const visible=renderEffects();
    if(returnPending&&!visible){returnPending=false;beginTransition('stow');}
    return wasActive||busy()||visible;
  }
  function update(dt){
    if(!Number.isFinite(dt)||dt<0)throw new Error('Animation delta must be finite and nonnegative');
    let active=false;
    // Bounded internal steps preserve transition/event order after a paused tab.
    const steps=Math.max(1,Math.ceil(dt*120));for(let i=0;i<steps;i++)active=step(dt/steps)||active;
    return active;
  }
  function reload(){if(busy()||effects.visible)return false;loaded.fill(true);events.length=0;return true;}
  function reset({travel=false}={}){transition=sequence=queued=null;returnPending=false;loaded.fill(true);events.length=0;for(const p of pools){p.launchedAt=-Infinity;p.launchCount=0;p.rocket.visible=p.flash.visible=false;}smoke.count=0;smoke.visible=false;effects.visible=false;applyAim(0,travel?0:MLRS_ANIMATION.defaultElevation);setLocks(travel?0:1);phase=travel?'stowed':'ready';return root;}
  function state(){return {phase,busy:busy(),transition:transition?{kind:transition.kind,progress:Math.min(1,transition.time/transition.duration)}:null,loaded:[...loaded],remaining:loaded.filter(Boolean).length,shots:events.map(e=>({...e,origin:[...e.origin],direction:[...e.direction]})),activeRockets:pools.filter(p=>p.rocket.visible).length,effectsVisible:effects.visible,lockOpen};}
  setLocks(getAim().elevation>0?1:0);renderEffects();
  return {setAim,deploy,stow,fire,reload,update,reset,state,effects,pools};
}
