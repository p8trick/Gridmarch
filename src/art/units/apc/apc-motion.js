import * as THREE from 'three';

// Kinematic animation, not suspension physics. Distances use unscaled model units.
export function createAPCMotion({root,wheels,radius=.52,frontZ=1.64,rearZ=-1.19}){
  const wheelbase=frontZ-rearZ,limit=THREE.MathUtils.degToRad(28);
  const state={distance:0,steering:0,wheelbase,radius,wheelDistances:Array(6).fill(0)};
  function steer(value=0){
    state.steering=THREE.MathUtils.clamp(value,-limit,limit);
    const k=Math.tan(state.steering)/wheelbase;
    wheels.forEach(w=>{w.pivot.rotation.y=w.front?Math.atan2(wheelbase*k,1-w.x*k):0;});
  }
  function advance(distance,{steering=state.steering,moveRoot=false}={}){
    if(!Number.isFinite(distance)||!Number.isFinite(steering))throw new Error('Motion inputs must be finite');
    steer(steering);const k=Math.tan(state.steering)/wheelbase;
    wheels.forEach((w,i)=>{
      const dz=w.z-rearZ,travel=distance*Math.hypot(1-w.x*k,dz*k);
      state.wheelDistances[i]+=travel;w.roll.rotation.x=w.side*state.wheelDistances[i]/radius;
    });
    state.distance+=distance;
    if(moveRoot&&distance){
      if(Math.abs(root.scale.x-root.scale.y)>1e-6||Math.abs(root.scale.x-root.scale.z)>1e-6||root.scale.x<=0)throw new Error('moveRoot requires positive uniform scale');
      const old=root.rotation.y,theta=k*distance;
      const dx=Math.abs(k)>1e-9?(Math.cos(old)-Math.cos(old+theta))/k:Math.sin(old)*distance;
      const dz=Math.abs(k)>1e-9?(Math.sin(old+theta)-Math.sin(old))/k:Math.cos(old)*distance;
      root.position.x+=dx*root.scale.x;root.position.z+=dz*root.scale.x;root.rotation.y+=theta;
    }
  }
  function reset(){state.distance=0;state.wheelDistances.fill(0);wheels.forEach(w=>w.roll.rotation.x=0);steer(0);}
  return {advance,steer,reset,state};
}
