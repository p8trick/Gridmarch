import * as THREE from 'three';

// Geometry helpers follow the accepted medium-tank source. +Y up, +Z forward.
export function geometry(positions,indices) {
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  if(indices)g.setIndex(indices);
  g.computeVertexNormals();return g;
}
export function outline(w,d,b=.05,z=0) {
  return [[-w/2+b,d/2+z],[w/2-b,d/2+z],[w/2,d/2-b+z],[w/2,-d/2+b+z],[w/2-b,-d/2+z],[-w/2+b,-d/2+z],[-w/2,-d/2+b+z],[-w/2,d/2-b+z]];
}
export function loft(rings) {
  const p=[],idx=[],n=rings[0].points.length;
  rings.forEach(r=>r.points.forEach(q=>p.push(q[0],r.y,q[1])));
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<n;i++) {
    const a=j*n+i,b=j*n+(i+1)%n,c=b+n,d=a+n;idx.push(a,b,d,b,c,d);
  }
  for(let i=1;i<n-1;i++){idx.push(0,i+1,i);const t=(rings.length-1)*n;idx.push(t,t+i,t+i+1);}
  return geometry(p,idx);
}
export function bevel(w,h,d,b=.025) {
  b=Math.min(b,w*.24,h*.24,d*.24);
  return loft([{y:-h/2,points:outline(w-2*b,d-2*b,b*.4)},
    {y:-h/2+b,points:outline(w,d,b)},{y:h/2-b,points:outline(w,d,b)},
    {y:h/2,points:outline(w-2*b,d-2*b,b*.4)}]);
}
export function mesh(parent,g,m,pos=[0,0,0],name='') {
  const o=new THREE.Mesh(g,m);o.position.set(...pos);o.name=name;
  o.castShadow=o.receiveShadow=true;parent.add(o);return o;
}
export function box(parent,pos,size,m,b=.025,name='') {
  return mesh(parent,b>0?bevel(...size,b):new THREE.BoxGeometry(...size),m,pos,name);
}
export function cylinder(parent,pos,r1,r2,h,m,axis='y',n=12,name='') {
  const o=mesh(parent,new THREE.CylinderGeometry(r1,r2,h,n),m,pos,name);
  if(axis==='x')o.rotation.z=-Math.PI/2;
  if(axis==='z')o.rotation.x=Math.PI/2;return o;
}
export function rod(parent,a,b,r,m,n=8,name='') {
  const aa=new THREE.Vector3(...a),bb=new THREE.Vector3(...b),delta=bb.clone().sub(aa);
  const o=cylinder(parent,aa.clone().add(bb).multiplyScalar(.5).toArray(),r,r,delta.length(),m,'y',n,name);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());return o;
}
export function face(parent,points,m,name='') {
  // Convex, ordered exterior perimeter. Used for actual planar glazing and panels.
  const p=points.flat(),ids=[];for(let i=1;i<points.length-1;i++)ids.push(0,i,i+1);
  const g=geometry(p,ids);g.userData.surface=true;
  return mesh(parent,g,m,[0,0,0],name);
}
export function sidePrism(points,w) {
  // Side profile supplied as [z,y], counter-clockwise viewed from +X.
  const shape=new THREE.Shape();points.forEach(([z,y],i)=>i?shape.lineTo(z,y):shape.moveTo(z,y));shape.closePath();
  const source=new THREE.ExtrudeGeometry(shape,{depth:w,bevelEnabled:false,steps:1,curveSegments:1});
  const p=source.attributes.position;
  for(let i=0;i<p.count;i++)p.setXYZ(i,p.getZ(i)-w/2,p.getY(i),p.getX(i));
  // (z,y,x) exchanges two axes: restore outward winding.
  for(let i=0;i<p.count;i+=3){const b=[p.getX(i+1),p.getY(i+1),p.getZ(i+1)];p.setXYZ(i+1,p.getX(i+2),p.getY(i+2),p.getZ(i+2));p.setXYZ(i+2,...b);}
  source.computeVertexNormals();return source;
}
export function taperedProfile(profile){
  // A solid with the exact side silhouette and a variable half-width per vertex.
  const contour=profile.map(([z,y])=>new THREE.Vector2(z,y));
  const triangles=THREE.ShapeUtils.triangulateShape(contour,[]),p=[],ids=[],N=profile.length;
  for(const s of [-1,1])for(const [z,y,w]of profile)p.push(s*w,y,z);
  for(const [a,b,c]of triangles){ids.push(a,b,c,N+a,N+c,N+b);}
  for(let i=0;i<N;i++){const j=(i+1)%N;ids.push(i,N+i,N+j,i,N+j,j);}
  let v=0;const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  for(let i=0;i<ids.length;i+=3){a.fromArray(p,ids[i]*3);b.fromArray(p,ids[i+1]*3);c.fromArray(p,ids[i+2]*3);v+=a.dot(b.cross(c));}
  if(v<0)for(let i=0;i<ids.length;i+=3)[ids[i+1],ids[i+2]]=[ids[i+2],ids[i+1]];
  return geometry(p,ids);
}
export function turned(profile,segments=20) {
  const p=[],ids=[];
  for(const [r,y]of profile)for(let i=0;i<segments;i++){const a=i/segments*Math.PI*2;p.push(r*Math.sin(a),y,r*Math.cos(a));}
  for(let j=0;j<profile.length-1;j++)for(let i=0;i<segments;i++){
    const a=j*segments+i,b=j*segments+(i+1)%segments,c=b+segments,d=a+segments;
    if(profile[j][0]>1e-8)ids.push(a,b,d);if(profile[j+1][0]>1e-8)ids.push(b,c,d);
  }
  let volume=0;const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3();
  for(let i=0;i<ids.length;i+=3){a.fromArray(p,ids[i]*3);b.fromArray(p,ids[i+1]*3);c.fromArray(p,ids[i+2]*3);volume+=a.dot(b.cross(c));}
  if(volume<0)for(let i=0;i<ids.length;i+=3)[ids[i+1],ids[i+2]]=[ids[i+2],ids[i+1]];
  return geometry(p,ids);
}
export function chamferRect(w,h,b=.04) {
  return [[-w/2+b,-h/2],[w/2-b,-h/2],[w/2,-h/2+b],[w/2,h/2-b],[w/2-b,h/2],[-w/2+b,h/2],[-w/2,h/2-b],[-w/2,-h/2+b]];
}
export function tubeRing(w,h,b,wall,z0,z1) {
  const outer=chamferRect(w,h,b),inner=chamferRect(w-2*wall,h-2*wall,Math.max(.012,b-wall*.35));
  const p=[],ids=[];for(const z of [z0,z1])for(const ring of [outer,inner])for(const [x,y]of ring)p.push(x,y,z);
  const quad=(a,b,c,d)=>ids.push(a,b,c,a,c,d);
  for(let i=0;i<8;i++){const j=(i+1)%8;quad(i,j,16+j,16+i);quad(8+j,8+i,24+i,24+j);quad(j,i,8+i,8+j);quad(16+i,16+j,24+j,24+i);}
  return geometry(p,ids);
}
export function mergeSameMaterial(parent) {
  const buckets=new Map();parent.updateWorldMatrix(true,true);
  const inverse=parent.matrixWorld.clone().invert();
  for(const o of [...parent.children])if(o.isMesh){let b=buckets.get(o.material.uuid);if(!b){b={material:o.material,p:[],n:[],c:[],sources:[]};buckets.set(o.material.uuid,b);}const g=o.geometry.index?o.geometry.toNonIndexed():o.geometry.clone();g.applyMatrix4(o.matrix);const p=g.attributes.position,n=g.attributes.normal,c=g.attributes.color;for(let i=0;i<p.count;i++){b.p.push(p.getX(i),p.getY(i),p.getZ(i));b.n.push(n.getX(i),n.getY(i),n.getZ(i));b.c.push(c?.getX(i)??1,c?.getY(i)??1,c?.getZ(i)??1);}b.sources.push(o);g.dispose();}
  for(const b of buckets.values()){const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(b.p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(b.n,3));g.setAttribute('color',new THREE.Float32BufferAttribute(b.c,3));mesh(parent,g,b.material,[0,0,0],parent.name+'_'+b.material.name);for(const o of b.sources){o.removeFromParent();o.geometry.dispose();}}
}
