import {soilProfile} from '../src/soil.js'

// One fixed section lets changes in soil type and seed be compared directly.
self.onmessage=({data:{preset,lod,seed,profile}})=>{
  try{
    const result=soilProfile({
      path:[[-2.2,.35],[-1,0],[1,0],[2.2,.22]],
      top:2.08,preset,lod,seed,profile
    })
    result.preset=preset
    self.postMessage({result},[result.positions.buffer,result.normals.buffer,
      result.colors.buffer,result.indices.buffer])
  }catch(error){self.postMessage({error:error?.message||String(error)})}
}
