import * as THREE from 'three';

// Adapted from the accepted medium-tank workflow. Y up, Z forward.
export function geometry(positions,indices){
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  if(indices)g.setIndex(indices);g.computeVertexNormals();return g;
}
export function outline(w,d,b=.05,z=0){
  b=Math.min(b,w*.24,d*.24);
  return [[-w/2+b,d/2+z],[w/2-b,d/2+z],[w/2,d/2-b+z],[w/2,-d/2+b+z],[w/2-b,-d/2+z],[-w/2+b,-d/2+z],[-w/2,-d/2+b+z],[-w/2,d/2-b+z]];
}
export function loft(rings){
  const p=[],ids=[],N=rings[0].points.length;
  rings.forEach(r=>r.points.forEach(q=>p.push(q[0],r.y,q[1])));
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<N;i++){
    const a=j*N+i,b=j*N+(i+1)%N,c=b+N,d=a+N;ids.push(a,b,d,b,c,d);
  }
  for(let i=1;i<N-1;i++){ids.push(0,i+1,i);const t=(rings.length-1)*N;ids.push(t,t+i,t+i+1);}
  return geometry(p,ids);
}
export function bevel(w,h,d,b=.025){
  b=Math.min(b,w*.22,h*.22,d*.22);
  return loft([{y:-h/2,points:outline(w-2*b,d-2*b,b*.4)},
    {y:-h/2+b,points:outline(w,d,b)},
    {y:h/2-b,points:outline(w,d,b)},
    {y:h/2,points:outline(w-2*b,d-2*b,b*.4)}]);
}
export function add(parent,g,material,pos=[0,0,0],name=''){
  const m=new THREE.Mesh(g,material);m.position.set(...pos);m.name=name;m.castShadow=m.receiveShadow=true;parent.add(m);return m;
}
export function box(parent,pos,size,material,b=.025,name=''){
  return add(parent,b>0?bevel(...size,b):new THREE.BoxGeometry(...size),material,pos,name);
}
export function rod(parent,a,b,r,material,n=8,name=''){
  const A=new THREE.Vector3(...a),B=new THREE.Vector3(...b),d=B.clone().sub(A);
  const m=add(parent,new THREE.CylinderGeometry(r,r,d.length(),n),material,A.clone().add(B).multiplyScalar(.5).toArray(),name);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());return m;
}
export function cylinder(parent,pos,r,h,material,axis='y',n=12){
  const m=add(parent,new THREE.CylinderGeometry(r,r,h,n),material,pos);
  if(axis==='x')m.rotation.z=-Math.PI/2;if(axis==='z')m.rotation.x=Math.PI/2;return m;
}
// Revolve radial/axial coordinates, without degenerate pole triangles.
export function turned(profile,segments=24){
  const p=[],ids=[];
  profile.forEach(([r,y])=>{for(let i=0;i<segments;i++){const a=i/segments*Math.PI*2;p.push(r*Math.sin(a),y,r*Math.cos(a));}});
  for(let j=0;j<profile.length-1;j++)for(let i=0;i<segments;i++){
    const a=j*segments+i,b=j*segments+(i+1)%segments,c=b+segments,d=a+segments;
    if(profile[j][0]>1e-8)ids.push(a,b,d);if(profile[j+1][0]>1e-8)ids.push(b,c,d);
  }
  let volume=0;for(let i=0;i<ids.length;i+=3){const a=new THREE.Vector3().fromArray(p,ids[i]*3),b=new THREE.Vector3().fromArray(p,ids[i+1]*3),c=new THREE.Vector3().fromArray(p,ids[i+2]*3);volume+=a.dot(b.cross(c));}
  if(volume<0)for(let i=0;i<ids.length;i+=3)[ids[i+1],ids[i+2]]=[ids[i+2],ids[i+1]];
  return geometry(p,ids);
}
// Concave side profiles support actual wheel-arch cutouts rather than painted circles.
export function sideProfile(parent,points,width,x,material,name='',chamfer=0){
  const shape=new THREE.Shape();points.forEach(([z,y],i)=>i?shape.lineTo(z,y):shape.moveTo(z,y));shape.closePath();
  const g=new THREE.ExtrudeGeometry(shape,{depth:width,bevelEnabled:chamfer>0,bevelSize:chamfer,bevelThickness:chamfer,bevelSegments:1,steps:1,curveSegments:1});
  // shape XY -> world ZY. Reflection is corrected by rewinding triangles.
  const p=g.attributes.position;for(let i=0;i<p.count;i++){const z=p.getX(i),y=p.getY(i),depth=p.getZ(i);p.setXYZ(i,x+depth-width/2,y,z);}
  for(let i=0;i<p.count;i+=3){const a=[p.getX(i+1),p.getY(i+1),p.getZ(i+1)];p.setXYZ(i+1,p.getX(i+2),p.getY(i+2),p.getZ(i+2));p.setXYZ(i+2,...a);}
  g.computeVertexNormals();return add(parent,g,material,[0,0,0],name);
}
// Merge fixed parts by original material for the standard edition.
export function mergeByMaterial(parent,name=parent.name){
  parent.updateWorldMatrix(true,true);const inv=parent.matrixWorld.clone().invert(),buckets=new Map(),sources=[];
  parent.traverse(o=>{if(o.isMesh)sources.push(o);});
  for(const o of sources){
    let b=buckets.get(o.material);if(!b){b={p:[],n:[],c:[]};buckets.set(o.material,b);}
    const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv,o.matrixWorld));
    const p=g.attributes.position,n=g.attributes.normal,c=g.attributes.color;
    for(let i=0;i<p.count;i++){b.p.push(p.getX(i),p.getY(i),p.getZ(i));b.n.push(n.getX(i),n.getY(i),n.getZ(i));b.c.push(c?c.getX(i):1,c?c.getY(i):1,c?c.getZ(i):1);}g.dispose();
  }
  for(const o of sources){o.removeFromParent();o.geometry.dispose();}
  for(const [mat,b] of buckets){const g=geometry(b.p);g.setAttribute('normal',new THREE.Float32BufferAttribute(b.n,3));g.setAttribute('color',new THREE.Float32BufferAttribute(b.c,3));add(parent,g,mat,[0,0,0],name+'_'+mat.name);}
}
