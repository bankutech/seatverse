import { BufferGeometry, Mesh } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { SeatModelKind } from "./seatGeometry";

type Parts = Record<"upholstery" | "shell" | "hardware" | "cupholders",BufferGeometry|null>;
const library = new Map<string,Promise<Parts>>();

// A single set of buffers per model and detail level. Booking IDs stay on
// the live instances. Authored props never supply inventory or prices.
export function loadAuthoredSeat(kind:SeatModelKind, lod:0|1):Promise<Parts> {
  const url="/models/seat_"+kind+"_lod"+lod+".glb";
  const cached=library.get(url);
  if(cached)return cached;
  const task=new GLTFLoader().loadAsync(url).then(({scene})=>{
    const groups:Record<keyof Parts,BufferGeometry[]>={upholstery:[],shell:[],hardware:[],cupholders:[]};
    scene.updateMatrixWorld(true);
    scene.traverse(node=>{
      if(!(node instanceof Mesh))return;
      const key=node.name.split("_").pop();
      const group=key==="upholstery"||key==="shell"||key==="hardware"?key:
        key==="cupholders"||key==="inside"?"cupholders":key==="thread"||key==="accent"?"hardware":"shell";
      groups[group].push(node.geometry.clone().applyMatrix4(node.matrixWorld));
    });
    const parts={} as Parts;
    for(const key of Object.keys(groups) as (keyof Parts)[]){
      const source=groups[key];
      parts[key]=source.length>1?mergeGeometries(source):source[0]??null;
      if(source.length>1)source.forEach(geometry=>geometry.dispose());
    }
    if(!parts.upholstery||!parts.hardware)throw Error("Seat mesh incomplete");
    return parts;
  }).catch(e=>{library.delete(url);throw e});
  library.set(url,task);
  return task;
}
