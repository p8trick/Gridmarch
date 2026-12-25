import * as T from 'three';
import {MAT_TERRAIN} from 'palette';

export const COLORS={sand:0xf5be56,sandLight:0xffd579,sandDark:0xe6a344,cactus:0x7fae24,cactusLight:0x9cbe28,cactusDark:0x608a21,moss:0x738731,mossLight:0xa7b43b,mud:0x4e4926,bank:0x5e5830,water:0x2b574c,waterLight:0x35685c,lily:0x7caf47,reed:0x8fae27,reedLight:0xc8ce39,reedDark:0x66882b,wood:0x8e6036,cutwood:0xc49558};
export const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
export function hash(x,z,s=1){let h=Math.imul(x|0,374761393)^Math.imul(z|0,668265263)^Math.imul(s|0,1442695041);h=Math.imul(h^(h>>>13),1274126177);return ((h^(h>>>16))>>>0)/4294967296;}
export function rng(seed){return ()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return (seed>>>0)/4294967296;};}
const colorCache=new Map();
export function rgb(hex){if(!colorCache.has(hex))colorCache.set(hex,new T.Color(hex));return colorCache.get(hex);}
export class GeometryBuilder {
 constructor(name='expansion'){this.name=name;this.positions=[];this.colors=[];}
 tri(a,b,c,hex,shade=1){
  const ux=b[0]-a[0],uy=b[1]-a[1],uz=b[2]-a[2],vx=c[0]-a[0],vy=c[1]-a[1],vz=c[2]-a[2];
  if(Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx)<1e-10)return;
  this.positions.push(...a.slice(0,3),...b.slice(0,3),...c.slice(0,3));
  const col=typeof hex==='number'?rgb(hex):hex;
  for(let i=0;i<3;i++)this.colors.push(col.r*shade,col.g*shade,col.b*shade);
 }
 up(a,b,c,hex,shade=1){if((b[2]-a[2])*(c[0]-a[0])-(b[0]-a[0])*(c[2]-a[2])<0)[b,c]=[c,b];this.tri(a,b,c,hex,shade);}
 quad(a,b,c,d,color,shade=1){this.tri(a,b,c,color,shade);this.tri(a,c,d,color,shade);}
 polygon(points,y,color){const contour=points.map(p=>new T.Vector2(p[0],p[1]));for(const [a,b,c] of T.ShapeUtils.triangulateShape(contour,[]))this.up([points[a][0],y,points[a][1]],[points[b][0],y,points[b][1]],[points[c][0],y,points[c][1]],color);}
 mesh(material=MAT_TERRAIN){
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(this.positions,3));g.setAttribute('color',new T.Float32BufferAttribute(this.colors,3));g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
  const mesh=new T.Mesh(g,material);mesh.name=this.name;mesh.castShadow=true;mesh.receiveShadow=true;return mesh;
 }
}
export function tube(b,points,radii,color,sides=8,cap=true){
 const p=points.map(v=>new T.Vector3(...v));const rings=p.map((v,k)=>{
  const tangent=p[Math.min(k+1,p.length-1)].clone().sub(p[Math.max(0,k-1)]).normalize();
  const reference=Math.abs(tangent.y)>.85?new T.Vector3(0,0,1):new T.Vector3(0,1,0),u=new T.Vector3().crossVectors(reference,tangent).normalize(),w=new T.Vector3().crossVectors(tangent,u);
  return Array.from({length:sides},(_,i)=>v.clone().addScaledVector(u,Math.cos(i*2*Math.PI/sides)*radii[k]).addScaledVector(w,Math.sin(i*2*Math.PI/sides)*radii[k]).toArray());
 });
 for(let j=0;j<rings.length-1;j++)for(let i=0;i<sides;i++){
  const k=(i+1)%sides,shade=1+(i%3-1)*.045;
  b.quad(rings[j][i],rings[j][k],rings[j+1][k],rings[j+1][i],color,shade);
 }
 if(cap)for(let i=0;i<sides;i++){const k=(i+1)%sides;b.tri(points[0],rings[0][k],rings[0][i],color,.86);b.tri(points.at(-1),rings.at(-1)[i],rings.at(-1)[k],color,1.05);}
}
export function geometryStats(root){const out={triangles:0,meshes:0,bytes:0};root.traverse(o=>{if(!o.isMesh)return;out.meshes++;out.triangles+=(o.geometry.index?.count||o.geometry.attributes.position.count)/3;for(const a of Object.values(o.geometry.attributes))out.bytes+=a.array.byteLength;if(o.geometry.index)out.bytes+=o.geometry.index.array.byteLength;});return out;}
