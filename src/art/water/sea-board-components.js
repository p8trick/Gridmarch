import * as T from 'three';
import {createSeaStudy} from './sea-study.js';
import {compactSeaMeshes,describeRawSeaMesh} from './sea-performance.js';
import {MAT_WATER} from 'palette';
import {emitSeaStrataEdge} from '../board-strata.js';
export function exposedSeaEdges(cells,neighbors=cells){const mask=new Set(neighbors.map(p=>p.join(','))),out=[];for(const [x,z] of cells)for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]])if(!mask.has([x+dx,z+dz].join(',')))out.push({axis:dx?0:2,value:dx?2*x+dx:2*z+dz,along:dx?2*z:2*x,normal:new T.Vector3(dx,0,dz)});return out;}
export function createBoardCutaway(surface, { neighbors = surface.userData.cells, seed = 7, bottom = -1.6, compact = true } = {}) {
  const edges = exposedSeaEdges(surface.userData.cells, neighbors);
  if (!edges.length) return null;
  if (!Number.isFinite(bottom) || bottom >= -0.98) throw Error('bottom must be below -0.98');
  const p = surface.geometry.attributes.position, sourceColor = surface.geometry.attributes.color;
  const positions = [], colors = [], runs = [];
  let topPoints = 0;
  for (const e of edges) {
    const other = e.axis ? 0 : 2, map = new Map();
    for (let i = 0; i < p.count; i++) {
      const v = new T.Vector3().fromBufferAttribute(p, i), arr = [v.x, v.y, v.z];
      if (Math.abs(arr[e.axis] - e.value) > 1e-6 || Math.abs(arr[other] - e.along) > 1.000001) continue;
      const k = arr[other].toFixed(7);
      if (!map.has(k)) {
        map.set(k, {
          s: arr[other],
          v: [v.x, v.y, v.z, sourceColor.getX(i), sourceColor.getY(i), sourceColor.getZ(i)],
        });
      }
    }
    const chain = [...map.values()].sort((a, b) => a.s - b.s);
    if (chain.length < 2) throw Error('missing exposed water edge');
    topPoints += chain.length;
    runs.push({dx: e.normal.x, dz: e.normal.z, surface: 'water', top: chain.map(p => [p.s, p.v[1], p.v[3], p.v[4], p.v[5]])});
    emitSeaStrataEdge(positions, colors, {
      topChain: chain,
      dx: e.normal.x,
      dz: e.normal.z,
      bottom,
    });
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  const raw = new T.Mesh(g, MAT_WATER);
  const out = compact ? compactSeaMeshes([raw]) : describeRawSeaMesh(raw);
  if (compact) raw.geometry.dispose();
  out.name = 'board_water_cutaway_v08';
  out.userData = { ...out.userData, exposedEdges: edges.length, runs, topPoints, facetPatches: 0, bottom };
  return out;
}
export function createSeaRegion(cells,{neighbors=cells,cutaway=false,surfaceFactory=createSeaStudy,compact=true,...options}={}){
 const raw=surfaceFactory(cells,options),surface=compact?compactSeaMeshes([raw]):describeRawSeaMesh(raw);surface.userData={...surface.userData,cells:raw.userData.cells};if(compact)raw.geometry.dispose();surface.name='sea_surface_07';const group=new T.Group();group.add(surface);let edge=null,disposed=false;const hasBoundary=exposedSeaEdges(surface.userData.cells,neighbors).length>0;
 const api={group,surface,surfaces:[surface],get cutaway(){return edge;},get cutaways(){return edge?[edge]:[];},hasBoundary,setCutawayEnabled(enabled){if(disposed)throw Error('region disposed');if(enabled&&hasBoundary&&!edge){edge=createBoardCutaway(surface,{neighbors,seed:options.seed,compact});group.add(edge);}if(edge)edge.visible=!!enabled;return edge;},releaseCutaway(){if(edge){group.remove(edge);edge.geometry.dispose();edge=null;}},dispose(){if(disposed)return;api.releaseCutaway();surface.geometry.dispose();group.clear();disposed=true;}};
 api.setCutawayEnabled(cutaway);return api;
}
// V08 original: independent, unindexed tile meshes. Same art and real-board
// boundary rules as the performance region; no internal walls or bottom caps.
export function createSeaOriginal(cells,{neighbors=cells,...options}={}){
 const tiles=cells.map(cell=>createSeaRegion([cell],{...options,neighbors,compact:false})),group=new T.Group();for(const tile of tiles)group.add(tile.group);
 return {group,surfaces:tiles.map(t=>t.surface),get cutaways(){return tiles.flatMap(t=>t.cutaways);},hasBoundary:tiles.some(t=>t.hasBoundary),setCutawayEnabled(enabled){for(const t of tiles)t.setCutawayEnabled(enabled);return this.cutaways;},releaseCutaway(){for(const t of tiles)t.releaseCutaway();},dispose(){for(const t of tiles)t.dispose();group.clear();}};
}
