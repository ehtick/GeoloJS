import {cliffLine} from '../src/cliff-line.js'
import {compile,heightAt} from '../src/index.js'
import {stream} from '../src/geology.js'
import {createRockNoise} from '../src/landscaping-field.js'

const sat=x=>Math.max(0,Math.min(1,x))
const mix=(a,b,t)=>a+(b-a)*t
// Sample the real toe. The river bed, debris seats and reflection depth
// use the same height grid, including when a station moves.
function apron(raw){
  const {kind,seed,lod,waterLevel}=raw
  const dry=waterLevel===null,slate=kind==='slate',chalk=kind==='chalk'
  const {toe,bend}=raw,n=bend.length
  const {fbm2}=createRockNoise(seed+804)
  const step={near:.24,mid:.36,far:.5}[lod]
  const origin=[-15,-4.5],u=Math.ceil(30/step)+1,v=Math.ceil(12/step)+1
  const p=new Float32Array(u*v*3),rgb=new Float32Array(p.length),flow=new Float32Array(u*v*2)
  const indices=[],rows=[],pieces=[]
  const edge=x=>{
    let lo=0,hi=n-1
    while(hi-lo>1){const k=(hi+lo)>>1;if(toe[3*k]<x)lo=k;else hi=k}
    const t=sat((x-toe[lo*3])/(toe[hi*3]-toe[lo*3]))
    return [mix(toe[3*lo+1],toe[3*hi+1],t),mix(toe[3*lo+2],toe[3*hi+2],t),mix(bend[lo],bend[hi],t)]
  }
  const soil=slate?[.146,.146,.136]:chalk?[.321,.292,.239]:[.34,.235,.139]
  for(let j=0;j<v;j++){
    const row=[],z=origin[1]+j*step
    for(let i=0;i<u;i++){
      const x=origin[0]+i*step,k=j*u+i
      const [base,foot,curve]=edge(x)
      const d=z-foot,bar=sat(.29-curve*.8),noise=fbm2(x*.71,z*.64,3)
      const patch=fbm2(3.12*x,3.12*z,3)
      const width=dry?1.8:1.04+2.36*bar
      // End the bar with the actual toe instead of extruding a causeway
      // along the outer grid all the way to the horizon.
      const taper=sat(1-Math.max(0,toe[0]-x,x-toe.at(-3))/.94)
      const fan=Math.exp(-((d-.11)**2)/(width*width))*taper*taper*(3-2*taper)
      const low=base+(dry?.25:-.29)
      const height=low+fan*((dry?.29:1.01)+(dry?.24:.19)*noise+(dry?0:.31*bar))
        +(dry?.041:.083)*patch+(dry?.078:.11)*noise
      row.push(height)
      const damp=dry?0:sat((waterLevel+.216-height+patch*.061)/.36)
      const value=(1+.37*noise+.31*patch)*(1-.54*damp)*(1-.39*sat(1-d/.65))
      p.set([x,height,z],3*k)
      const outer=sat((d-(dry?2.54:4.7))*.71)
      for(let c=0;c<3;c++)rgb[3*k+c]=mix(soil[c],[.157,.159,.153][c],outer)*value
      flow.set([foot,(waterLevel??0)-height],2*k)
      if(i+1<u&&j+1<v)indices.push(k,k+u,k+1,k+1,k+u,k+u+1)
    }
    rows.push(row)
  }
  const terrain={step:[step,step],origin,rows}
  const rock=chalk?'limestone':slate?'granite':'sandstone'
  const rand=stream(seed,kind,'bars'),color=slate?[.61,.68,.77]:chalk?[1.24,1.25,1.21]:kind==='loess'?[.99,1.28,1.26]:[1.01,1.08,.99]
  const centers=Array.from({length:10},(_,i)=>(i+rand())*2.37-11.85)
  for(let i=0;i<320;i++){
    const x=centers[i%centers.length]+(rand()-.5)*2.65
    const [,base,b]=edge(x)
    const size=.065+rand()**3*(i<34?(dry?1.16:.77):.28)
    const d=.32+size*.22+rand()**1.72*(dry?1.83:1.56-.55*b)
    const aspect=.65+.4*rand(),stretch=.35+.33*rand(),yaw=rand()*Math.PI
    const z=base+d
    if(pieces.some(q=>(q.x-x)**2+(q.z-z)**2<(.38*(size+q.size[0]))**2))continue
    // Average the local grade over the stone's footprint. This keeps a
    // single uphill corner from lifting a block out of a steep gravel bar.
    const c=Math.cos(yaw),s=Math.sin(yaw),r=Math.max(.12,.44*size)
    const grade=(a,b)=>Math.atan2(heightAt(terrain,x+r*a,z+r*b)-heightAt(terrain,x-r*a,z-r*b),2*r)
    const thickness=size*stretch*(slate?.59:1)
    const tilt=.79*grade(c,s)+(slate?.06+.09*Math.cos(i):.075*Math.sin(i))
    const roll=.79*grade(s,-c)
    pieces.push({id:'scree-'+i,x,z,yaw,tilt,roll,rock,kind:slate?'slab':dry||chalk?'talus':'pebble',pigment:color,
      size:[size,thickness,size*aspect],embed:thickness*(dry?.24:.31),age:dry?.49:.78,
      detailCap:size>.37?'mid':'far'})
  }
  const pile=compile({pieces,seed,lod,terrain,rock,metresPerPixel:{near:.05,mid:.106,far:.195}[lod]})
  // Stretch the outermost ring beyond the fog. The sampled contact area is unchanged.
  for(let j=0;j<v;j++)for(let i=0;i<u;i++){
    const k=j*u+i
    if(i===0||i===u-1)p[k*3]=i===0?-65:65
    if(j===0||j===v-1)p[k*3+2]=j===0?-65:65
  }
  return {ground:{positions:p,colors:rgb,flow,u,v,origin,step,indices:new Uint16Array(indices)},rubble:pile.cells[0],
    contacts:pile.objects.map(({footprint,collision,supports})=>({footprint,collision,supports}))}
}

// The client retains this worker between edits of the same line.
const cache=new Map()
self.onmessage=({data})=>{
  try{
    const wall=cliffLine(data,cache)
    const {ground,rubble,contacts}=apron(wall)
    const result={wall,ground,rubble,contacts}
    const buffers=[wall,ground,rubble].flatMap(part=>Object.values(part).filter(ArrayBuffer.isView).map(a=>a.buffer))
    self.postMessage({result},buffers)
  }catch(error){self.postMessage({error:error.message})}
}
