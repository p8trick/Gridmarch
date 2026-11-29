// +Y up, +Z forward. Rear-axle bicycle path with separate Ackermann front wheels.
export function createScoutMotion(root,wheels,{radius=.5,frontZ=1.05,rearZ=-1.10,track=1.88}={}) {
  let distance=0,steering=0;
  const wheelbase=frontZ-rearZ;
  function setSteering(angle=0) {
    steering=Math.max(-.55,Math.min(.55,angle));const curvature=Math.tan(steering)/wheelbase;
    for(const w of wheels)w.steer.rotation.y=w.front?Math.atan2(curvature*wheelbase,1-curvature*w.x):0;
    return steering;
  }
  function advance(ds,{moveRoot=false}={}) {
    if(!Number.isFinite(ds))throw new Error('Motion distance must be finite');
    const k=Math.tan(steering)/wheelbase;
    for(const w of wheels){
      const localFactor=Math.hypot(k*(w.z-rearZ),1-k*w.x);
      w.roll.rotation.x+=ds*localFactor/radius;
    }
    if(moveRoot&&ds!==0){
      const yaw=root.rotation.y,nextYaw=yaw+k*ds;
      let rearX=root.position.x+Math.sin(yaw)*rearZ,rearWorldZ=root.position.z+Math.cos(yaw)*rearZ;
      if(Math.abs(k)<1e-8){rearX+=Math.sin(yaw)*ds;rearWorldZ+=Math.cos(yaw)*ds;}
      else{rearX+=(Math.cos(yaw)-Math.cos(nextYaw))/k;rearWorldZ+=(Math.sin(nextYaw)-Math.sin(yaw))/k;}
      root.rotation.y=nextYaw;root.position.x=rearX-Math.sin(nextYaw)*rearZ;root.position.z=rearWorldZ-Math.cos(nextYaw)*rearZ;
    }
    distance+=ds;
  }
  function reset(){distance=0;setSteering(0);for(const w of wheels)w.roll.rotation.x=0;}
  return {setSteering,advance,reset,get state(){return {distance,steering,radius,wheelbase,track};}};
}
