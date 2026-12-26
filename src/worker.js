import {cliffLine,compile} from './index.js'
const lineCache=new Map()
self.onmessage=({data})=>{
  try {
    if(Object.hasOwn(data,'cliffLine')){
      const result=cliffLine(data.cliffLine,lineCache)
      self.postMessage({result},Object.values(result).filter(ArrayBuffer.isView).map(a=>a.buffer))
      return
    }
    const result=compile(data)
    self.postMessage({result},result.cells.flatMap(c=>[c.positions,c.indices,c.colors,c.normals,c.visibility,c.exposure,c.rockPositions,c.joints,c.waterDistance].filter(Boolean).map(a=>a.buffer)))
  } catch(error) {
    self.postMessage({error:error.message})
  }
}
