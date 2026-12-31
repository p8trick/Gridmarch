// 船坞用的地形采样与水池检查（2.34 从旧建筑模块拆出）
import * as T from 'three';
import {MAT_WATER} from 'palette';

export const DOCKYARD_TERRAIN_INTERFACE=Object.freeze({version:'D1',cellSize:2,landY:0,waterY:-.3,deckY:.085,landStandY:.087,capacity:1});
const supports=new Map();
// Samples actual approved coast/sea triangles. Never rotates, cuts or recolors
// terrain. Recreate this sampler after replacing the terrain group's meshes.
export function createDockyardTerrainSampler(group){
 const meshes=[];group.traverse(o=>{if(o.isMesh&&o.name!=='board_cutaway'&&!o.name.includes('cutaway'))meshes.push(o);});
 const ray=new T.Raycaster(),down=new T.Vector3(0,-1,0);
 return (x,z)=>{group.updateMatrixWorld(true);ray.set(new T.Vector3(x,100,z),down);
  const hit=ray.intersectObjects(meshes,false).find(h=>h.object.visible);if(!hit)return null;
  return {height:hit.point.y,kind:hit.object.material===MAT_WATER||/water|sea_surface/.test(hit.object.name)?'water':'solid'};
 };
}
export function getDockyardAnchors(root,{waterY=root.userData.terrainMount?.waterY??-.3}={}){
 root.updateMatrixWorld(true);const berth=root.getObjectByName('berth_module');
 const ground=berth.localToWorld(new T.Vector3(0,.087,.40)),ship=berth.localToWorld(new T.Vector3(0,0,.40));ship.y=waterY;
 return {ground,ship,heading:root.rotation.y+berth.rotation.y};
}
export function getDockyardVisualCells(root){
 root.updateMatrixWorld(true);const box=new T.Box3(),cells=[];
 // During auto-fit the old render batch has not been rebuilt yet. Measure the
 // actual editable components instead, so stale batches cannot reserve cells.
 root.traverse(o=>{if(!o.isMesh||o.userData.buildingRenderBatch)return;for(let p=o.parent;p&&p!==root;p=p.parent)if(!p.visible)return;o.geometry.computeBoundingBox();box.union(o.geometry.boundingBox.clone().applyMatrix4(o.matrixWorld));});
 for(let x=Math.floor((box.min.x+1+1e-6)/2);x<=Math.floor((box.max.x+1-1e-6)/2);x++)for(let z=Math.floor((box.min.z+1+1e-6)/2);z<=Math.floor((box.max.z+1-1e-6)/2);z++)cells.push([x,z]);
 return cells;
}
export function inspectDockyardBasin(root,sampleTerrain,{waterY=root.userData.terrainMount?.waterY??-.3}={}){
 if(typeof sampleTerrain!=='function')throw Error('sampleTerrain(x,z) required');
 const berth=root.getObjectByName('berth_module'),width=root.userData.waterWidth??1.1,samples=[],blocked=[];
 root.updateMatrixWorld(true);
 // Clear rectangle inside the fixed-width side piers, ahead of the back quay.
 for(const x of [-width/2+.10,0,width/2-.10])for(const z of [0,.14,.28,.42,.56,.70,.84]){
  const p=berth.localToWorld(new T.Vector3(x,0,z)),surface=sampleTerrain(p.x,p.z),ok=surface?.kind==='water'&&Math.abs(surface.height-waterY)<.035;
  const row={x:p.x,z:p.z,height:surface?.height??null,kind:surface?.kind??'missing',ok};samples.push(row);if(!ok)blocked.push(row);
 }
 return {ok:blocked.length===0,samples: samples.length,blocked,waterY,clearWidth:width-.20,clearLength:.84};
}
