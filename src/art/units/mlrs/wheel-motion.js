import * as THREE from 'three';

export function createWheelMotion(root,wheels,{radius=.53,wheelbase=2.72,track=2.02}={}) {
  const state={distance:0,steering:0,heading:0};
  function advance(distance,steering=0,{moveRoot=false}={}) {
    if(!Number.isFinite(distance)||!Number.isFinite(steering))throw new Error('Motion inputs must be finite');
    steering=THREE.MathUtils.clamp(steering,-.55,.55);
    const curvature=Math.tan(steering)/wheelbase;
    for(const wheel of wheels){
      const axleCurvature=1-wheel.side*track*.5*curvature;
      const turn=wheel.front?Math.atan2(wheelbase*curvature,axleCurvature):0;
      wheel.steer.rotation.y=turn;
      const travel=distance*Math.hypot(axleCurvature,wheel.front?wheelbase*curvature:0);
      wheel.roll.rotation.x+=travel/radius;
    }
    if(moveRoot&&distance!==0){
      const scale=root.getWorldScale(new THREE.Vector3());
      if(Math.abs(scale.x-scale.y)>1e-5||Math.abs(scale.x-scale.z)>1e-5||scale.x<=0)throw new Error('Use positive uniform root scaling');
      const yaw=root.rotation.y,delta=distance*curvature;
      const dx=Math.abs(curvature)<1e-10?Math.sin(yaw)*distance:(Math.cos(yaw)-Math.cos(yaw+delta))/curvature;
      const dz=Math.abs(curvature)<1e-10?Math.cos(yaw)*distance:(Math.sin(yaw+delta)-Math.sin(yaw))/curvature;
      root.position.x+=dx*scale.x;root.position.z+=dz*scale.x;root.rotation.y+=delta;
    }
    state.distance+=distance;state.steering=steering;state.heading=root.rotation.y;
  }
  function reset(){for(const wheel of wheels){wheel.steer.rotation.y=0;wheel.roll.rotation.x=0;}state.distance=0;state.steering=0;state.heading=root.rotation.y;}
  return {advance,reset,state};
}
