import * as THREE from 'three';

export function makeTools(materials) {
  function geometry(positions,indices,smooth=false) {
    let g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
    if(indices)g.setIndex(indices);
    if(!smooth&&g.index)g=g.toNonIndexed();
    g.computeVertexNormals();return g;
  }
  function mesh(parent,g,material,pos=[0,0,0],name='') {
    const m=new THREE.Mesh(g,material);m.position.set(...pos);m.name=name;
    m.castShadow=m.receiveShadow=true;parent.add(m);return m;
  }
  function outline(w,d,b=.06,z=0) {
    return [[-w/2+b,d/2+z],[w/2-b,d/2+z],[w/2,d/2-b+z],[w/2,-d/2+b+z],[w/2-b,-d/2+z],[-w/2+b,-d/2+z],[-w/2,-d/2+b+z],[-w/2,d/2-b+z]];
  }
  function loft(rings) {
    const p=[],ids=[],n=rings[0].points.length;
    rings.forEach(r=>r.points.forEach(q=>p.push(q[0],r.y,q[1])));
    for(let j=0;j<rings.length-1;j++)for(let i=0;i<n;i++){
      const a=j*n+i,b=j*n+(i+1)%n,c=b+n,d=a+n;ids.push(a,b,d,b,c,d);
    }
    for(let i=1;i<n-1;i++){ids.push(0,i+1,i);const t=(rings.length-1)*n;ids.push(t,t+i,t+i+1);}
    return geometry(p,ids);
  }
  function bevel(w,h,d,b=.025) {
    b=Math.min(b,w*.22,h*.22,d*.22);
    return loft([{y:-h/2,points:outline(w-2*b,d-2*b,b*.35)},
      {y:-h/2+b,points:outline(w,d,b)},
      {y:h/2-b,points:outline(w,d,b)},
      {y:h/2,points:outline(w-2*b,d-2*b,b*.35)}]);
  }
  function box(parent,pos,size,mat=materials.armor,b=.025,name='') {
    return mesh(parent,b>0?bevel(...size,b):new THREE.BoxGeometry(...size),mat,pos,name);
  }
  function rod(parent,a,b,r,mat=materials.steel,segments=8) {
    const A=new THREE.Vector3(...a),B=new THREE.Vector3(...b),delta=B.clone().sub(A);
    const m=mesh(parent,new THREE.CylinderGeometry(r,r,delta.length(),segments),mat,A.clone().add(B).multiplyScalar(.5).toArray());
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),delta.normalize());return m;
  }
  function cyl(parent,pos,rt,rb,h,mat=materials.armor,axis='y',n=16,open=false) {
    const m=mesh(parent,new THREE.CylinderGeometry(rt,rb,h,n,1,open),mat,pos);
    if(axis==='x')m.rotation.z=-Math.PI/2;if(axis==='z')m.rotation.x=Math.PI/2;
    return m;
  }
  function surface(parent,pos,size,normal,mat=materials.armor,b=.008,name='') {
    const m=box(parent,pos,size,mat,b,name);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0,0,1),new THREE.Vector3(...normal).normalize());return m;
  }
  // Extrude a Y/Z outline along X; concave outlines make real open wheel arches.
  function sidePrism(points,x0,x1) {
    const p=[],ids=[],n=points.length;
    for(const x of [x0,x1])points.forEach(([z,y])=>p.push(x,y,z));
    const triangles=THREE.ShapeUtils.triangulateShape(points.map(([z,y])=>new THREE.Vector2(z,y)),[]);
    for(const [a,b,c] of triangles)ids.push(c,b,a,n+a,n+b,n+c);
    for(let i=0;i<n;i++){const j=(i+1)%n;ids.push(i,j,n+i,j,n+j,n+i);}
    let volume=0;const A=new THREE.Vector3(),B=new THREE.Vector3(),C=new THREE.Vector3();
    for(let i=0;i<ids.length;i+=3){A.fromArray(p,ids[i]*3);B.fromArray(p,ids[i+1]*3);C.fromArray(p,ids[i+2]*3);volume+=A.dot(B.cross(C));}
    if(volume<0)for(let i=0;i<ids.length;i+=3)[ids[i+1],ids[i+2]]=[ids[i+2],ids[i+1]];
    return geometry(p,ids);
  }
  function turned(profile,segments=24) {
    // Radius, then axial coordinate. The axis is Y before wheel placement.
    const p=[],ids=[];
    profile.forEach(([r,y])=>{for(let i=0;i<segments;i++){const a=i/segments*Math.PI*2;p.push(r*Math.sin(a),y,r*Math.cos(a));}});
    for(let j=0;j<profile.length-1;j++)for(let i=0;i<segments;i++){
      const a=j*segments+i,b=j*segments+(i+1)%segments,c=b+segments,d=a+segments;
      if(profile[j][0]>1e-8)ids.push(a,b,d);if(profile[j+1][0]>1e-8)ids.push(b,c,d);
    }
    return geometry(p,ids,true);
  }
  function wheelFace(parent,g,mat,side,pos=[0,0,0],name='') {
    const m=mesh(parent,g,mat,pos,name);m.rotation.z=-side*Math.PI/2;return m;
  }
  function towLoop(parent,x,y,z,mat=materials.hardware,back=false) {
    // A compact open D-shackle, rather than a solid disk or a bright yellow torus.
    const curve=new THREE.CatmullRomCurve3([
      new THREE.Vector3(x-.061,y+.045,z),new THREE.Vector3(x-.063,y-.045,z+.012),
      new THREE.Vector3(x,y-.102,z+.016),new THREE.Vector3(x+.063,y-.045,z+.012),
      new THREE.Vector3(x+.061,y+.045,z)
    ]);
    const tube=new THREE.TubeGeometry(curve,12,.025,6,false),p=tube.attributes.position,ids=Array.from(tube.index.array);
    for(const end of [0,1]){
      const off=end?12*7:0,outward=curve.getTangent(end).multiplyScalar(end?1:-1);
      for(let i=1;i<5;i++){
        const a=off,b=off+i,c=off+i+1,A=new THREE.Vector3().fromBufferAttribute(p,a),B=new THREE.Vector3().fromBufferAttribute(p,b),C=new THREE.Vector3().fromBufferAttribute(p,c);
        if(B.sub(A).cross(C.sub(A)).dot(outward)>0)ids.push(a,b,c);else ids.push(a,c,b);
      }
    }
    tube.setIndex(ids);tube.computeVertexNormals();
    mesh(parent,tube,mat,[0,0,0],back?'rear_tow_shackle':'front_tow_shackle');
    rod(parent,[x-.086,y+.043,z],[x+.086,y+.043,z],.018,materials.steel);
  }
  return {mesh,geometry,outline,loft,bevel,box,rod,cyl,surface,sidePrism,turned,wheelFace,towLoop};
}
