import * as T from 'three';
import {createFinalCoast} from './coast-final.js';
import {createCliffCoastRegion,clearCliffCoastCache} from './cliff-coast-c1.js';
import {compactCoastMeshes,coastGeometryBytes,coastTriangleCount} from './coast-performance.js';
import {MAT_TERRAIN} from 'palette';
import {validateCoastCells} from './coast47-plan.js';
import {emitCoastStrataRun} from '../board-strata.js';

const key=c=>c.join(','),clamp=x=>Math.max(0,Math.min(1,x)),smooth=x=>{x=clamp(x);return x*x*(3-2*x);};
export function createCoast47SourceTile(plan,x,z,neighbors=plan.cells){return createCliffCoastRegion([[x,z]],{profile:plan.profileForCell(x,z),profileForCell:plan.profileForCell,typeForCell:plan.typeForCell,neighbors,cutaway:false});}
export function coast47EdgeSegments(group,x,z,dx,dz){
 const axis=dx?0:2,along=2-axis,value=(dx?x:z)*2+(dx||dz),out={land:[],water:[]},seen=new Set();
 group.traverse(m=>{
  if(!m.isMesh||m.name==='cliff_face')return;const name=m.name==='water'?'water':'land',p=m.geometry.attributes.position,c=m.geometry.attributes.color;
  for(let i=0;i<p.count;i+=3)for(let j=0;j<3;j++){
   const a=i+j,b=i+(j+1)%3;if(Math.abs(p.array[a*3+axis]-value)>1e-6||Math.abs(p.array[b*3+axis]-value)>1e-6)continue;
   let u=[p.getX(a),p.getY(a),p.getZ(a),c.getX(a),c.getY(a),c.getZ(a)],v=[p.getX(b),p.getY(b),p.getZ(b),c.getX(b),c.getY(b),c.getZ(b)];
   if(Math.abs(u[along]-v[along])<1e-8)continue;if(u[along]>v[along])[u,v]=[v,u];
   const id=name+':'+[...u,...v].map(v=>v.toFixed(8)).join(',');if(seen.has(id))continue;seen.add(id);out[name].push([u,v]);
  }
 });
 for(const rows of Object.values(out))rows.sort((a,b)=>a[0][along]-b[0][along]||a[1][along]-b[1][along]);
 return out;
}
function perimeterCutaway(plan, cells, neighbors, bottom) {
  if (!Number.isFinite(bottom) || bottom >= -0.31) throw Error('MT2: bottom must be below water');
  const occupied = new Set(neighbors.map(key)), positions = [], colours = [], exposed = [], runs = [];
  try {
    for (const [x, z] of cells) {
      const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => !occupied.has(key([x + dx, z + dz])));
      if (!sides.length) continue;
      const part = createCoast47SourceTile(plan, x, z, neighbors);
      for (const [dx, dz] of sides) {
        const along = dx ? 2 : 0;
        exposed.push({ cx: x, cz: z, dx, dz });
        const segBySurface = coast47EdgeSegments(part, x, z, dx, dz);
        // 先拆分 land / water 连续段，便于准确判断陆段两端是否紧贴水段
        const grouped = {};
        for (const [name, segments] of Object.entries(segBySurface)) {
          const groups = [];
          for (const s of segments) {
            const last = groups.at(-1);
            if (!last || s[0][along] > last.hi + 1e-6) groups.push({ segments: [s], lo: s[0][along], hi: s[1][along] });
            else { last.segments.push(s); last.hi = Math.max(last.hi, s[1][along]); }
          }
          grouped[name] = groups;
        }
        const waterRuns = grouped.water || [];
        const touchesWater = s => waterRuns.some(w => Math.abs(w.lo - s) < 0.02 || Math.abs(w.hi - s) < 0.02);

        for (const [name, groups] of Object.entries(grouped)) {
          for (const run of groups) {
            const { lo, hi } = run;
            if (hi - lo < 1e-7) continue;
            runs.push({ cx: x, cz: z, dx, dz, surface: name, lo, hi });
            // 构造去重且按 s 升序的顶边折线
            const topChain = [];
            for (const seg of run.segments) {
              for (const v of seg) {
                const s = v[along];
                if (!topChain.length || Math.abs(s - topChain.at(-1).s) > 1e-7) {
                  topChain.push({ s, v });
                }
              }
            }
            runs.at(-1).top = topChain.map(p => [p.s, p.v[1], p.v[3], p.v[4], p.v[5]]);
            emitCoastStrataRun(positions, colours, {
              topChain,
              dx,
              dz,
              surface: name,
              bottom,
              touchWaterLo: name !== 'water' && touchesWater(lo),
              touchWaterHi: name !== 'water' && touchesWater(hi),
            });
          }
        }
      }
      part.traverse(m => { if (m.isMesh) m.geometry.dispose(); });
    }
  } finally {
    clearCliffCoastCache();
  }
  if (!positions.length) return null;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colours, 3));
  g.computeVertexNormals();
  const mesh = new T.Mesh(g, MAT_TERRAIN);
  mesh.name = 'board_cutaway';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.userData = { exposed, runs, bottom, internalWalls: 0 };
  return mesh;
}

export function createCoast47(plan,{cells=plan?.cells,neighbors=plan?.cells,edition='performance',cutaway=false,bottom=-.7}={}){
 if(plan?.version!=='MT2')throw Error('MT2: planCoast47 result required');validateCoastCells(cells,'render cells');validateCoastCells(neighbors,'neighbors');
 const allowed=new Set(plan.cells.map(key)),occupied=new Set(neighbors.map(key));if(cells.some(c=>!allowed.has(key(c))||!occupied.has(key(c))))throw Error('MT2: render cells must be in both the complete plan and neighbors');
 const base=createFinalCoast(plan.coastType==='shoal'?'shoal':'cliff',cells,{profile:plan.profileForCell(...cells[0]),profileForCell:plan.profileForCell,...(plan.coastType==='mixed'?{typeForCell:plan.typeForCell}:{}),edition,cutaway:false,neighbors}),group=base.group;
 for(const m of group.userData.cells){const r=plan.recordAt(m.cx,m.cz);Object.assign(m,{kind:r.kind,mask:r.mask,atlasIndex:r.atlasIndex,terrain:r.terrain,rules:r.rules,logicalCellSize:2,stationDiscValidated:false});}
 // Expanded elbow/islet shapes need not contain the logical centre. Supply a
 // point on an actual dry triangle, not a claim that a whole unit fits there.
 const metadata=new Map(group.userData.cells.map(m=>[`${m.cx},${m.cz}`,m])),anchors=new Map();
 for(const mesh of base.surfaces){
  const g=mesh.geometry,p=g.attributes.position,ranges=mesh.userData.coastSources||[{name:mesh.name,firstTriangle:0,triangles:(g.index?.count||p.count)/3}];
  for(const range of ranges){if(!['land','grass','sand'].includes(range.name))continue;
   for(let i=range.firstTriangle*3;i<(range.firstTriangle+range.triangles)*3;i+=3){
    const ids=[0,1,2].map(k=>g.index?g.index.getX(i+k):i+k),x=ids.reduce((s,j)=>s+p.getX(j)/3,0),y=ids.reduce((s,j)=>s+p.getY(j)/3,0),z=ids.reduce((s,j)=>s+p.getZ(j)/3,0),cx=Math.floor(x/2+.5),cz=Math.floor(z/2+.5),id=`${cx},${cz}`,m=metadata.get(id);
    if(!m||m.terrain==='sea')continue;const u=x-cx*2,v=z-cz*2,clearance=Math.min(1-Math.abs(u),1-Math.abs(v)),shore=Math.max(0,Math.min(.8,-plan.profileForCell(cx,cz).distance(x,z))),score=y*5+clearance*.4+shore*.5-Math.hypot(u,v)*.1;
    if(!anchors.has(id)||score>anchors.get(id).score)anchors.set(id,{score,point:[u,y,v]});
   }
  }
 }
 for(const [id,m] of metadata){m.groundAnchor=anchors.get(id)?.point||null;m.anchorPointValidated=!!m.groundAnchor;}
 group.userData.topologyVersion='MT2';group.userData.coastMode=plan.coastType;
 let edge=null,rawBytes=0,disposed=false;
 const alive=()=>{if(disposed)throw Error('MT2 coast component disposed');};
 const api={group,surfaces:base.surfaces,plan,edition,type:plan.coastType,hasBoundary:base.hasBoundary,get cutaway(){return edge;},
  setCutawayEnabled(enabled){alive();if(enabled&&base.hasBoundary&&!edge){const raw=perimeterCutaway(plan,cells,neighbors,bottom);if(raw){rawBytes=coastGeometryBytes(raw);edge=edition==='performance'?compactCoastMeshes([raw])[0]:raw;if(edge!==raw)raw.geometry.dispose();edge.name='board_cutaway';group.add(edge);}}if(edge)edge.visible=!!enabled;group.userData.cutaway=!!edge?.visible;return edge;},
  releaseCutaway(){alive();if(edge){group.remove(edge);edge.geometry.dispose();edge=null;}rawBytes=0;group.userData.cutaway=false;},
  stats(){alive();const s=base.stats(),visible=!!edge?.visible;return {...s,type:plan.coastType,triangles:s.triangles+(visible?coastTriangleCount(edge):0),meshes:s.meshes+(visible?1:0),geometryBytes:s.geometryBytes+(edge?coastGeometryBytes(edge):0),referenceMeshes:s.referenceMeshes+(visible?1:0),referenceGeometryBytes:s.referenceGeometryBytes+rawBytes,cutawayLoaded:!!edge,cutawayVisible:visible,indexBits:[...new Set([...s.indexBits,...(edge?[edge.geometry.index?edge.geometry.index.array.BYTES_PER_ELEMENT*8:0]:[])])]};},
  dispose(){if(disposed)return;api.releaseCutaway();base.dispose();disposed=true;}
 };if(cutaway)api.setCutawayEnabled(true);return api;
}
