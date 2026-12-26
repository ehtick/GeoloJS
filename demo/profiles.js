import {RefinementWorker} from '../src/refinement-worker.js'

// Landscape framing assumes a 36 degree vertical field of view.
export const profiles={
  loessOverGravel:{
    label:'Loess over gravel',title:'Loess over gravel',
    note:'Fine, warm loess rests on a coarse gravel bed beneath the dark topsoil.',
    eye:[2.15,1.94,4.9],aim:[.12,.98,-.3]
  },
  clayOverChalk:{
    label:'Clay over chalk',title:'Clay over chalk',
    note:'A dense clay horizon sits above pale, fractured chalk.',
    eye:[-2.05,1.88,4.85],aim:[-.12,.98,-.3]
  },
  riverTerrace:{
    label:'River terrace',title:'River terrace',
    note:'A sandy deposit holds a lens of gravel between finer layers.',
    eye:[2.1,1.86,4.95],aim:[.12,.98,-.3]
  },
  forestBrownEarth:{
    label:'Forest brown earth',title:'Forest brown earth',
    note:'Brown earth gives way to weathered rock and a darker bedrock base.',
    eye:[-2.05,1.92,4.9],aim:[-.12,.98,-.3]
  }
}

export const profileWorker=new RefinementWorker(()=>
  new Worker(new URL('./profile-worker.js',import.meta.url),{type:'module'}))

import * as T from 'three/webgpu'
import {vec2,vec3,texture,positionWorld,normalWorldGeometry,cameraViewMatrix,mix,smoothstep} from 'three/tsl'
import {mesh} from '../src/three.js'

const earth={
  turf:[.083,.058,.024],topsoil:[.104,.052,.026],clay:[.34,.138,.059],
  sand:[.54,.355,.175],gravel:[.256,.19,.132],loess:[.49,.301,.124],
  chalk:[.79,.742,.613],weatheredRock:[.313,.205,.135],bedrock:[.171,.157,.14],
  forestClay:[.235,.112,.04]
}
const layers={
  loessOverGravel:['turf','topsoil','loess','gravel'],
  clayOverChalk:['turf','topsoil','clay','chalk'],
  riverTerrace:['turf','topsoil','clay','sand','gravel'],
  forestBrownEarth:['topsoil','forestClay','weatheredRock','bedrock']
}

// Metric, triplanar fields work on the cut, the roof and the returns alike.
// The caller owns the shared weather texture.
function earthMaterial(weather){
  const mat=new T.MeshStandardNodeMaterial({vertexColors:true,side:T.DoubleSide,roughness:.96})
  if(!weather)return mat
  const p=positionWorld,n=normalWorldGeometry.normalize()
  const w=n.abs().pow(4)
  const weights=w.div(w.dot(vec3(1)).max(.001))
  const sample=(scale)=>{
    const a=texture(weather,p.zy.mul(scale)),b=texture(weather,p.xz.mul(scale)),c=texture(weather,p.xy.mul(scale))
    return {a,b,c,blend:a.mul(weights.x).add(b.mul(weights.y)).add(c.mul(weights.z))}
  }
  const broad=sample(.46),grain=sample(1.38),fine=sample(5.1)
  const m=broad.blend.r.sub(.5),g=grain.blend.r.sub(.5),s=fine.blend.b.sub(.5)
  const fleck=smoothstep(.70,.86,fine.blend.b.add(grain.blend.g.sub(.5).mul(.23)))
  // Small mineral grains brighten the dark humus and break up the pale beds.
  mat.colorNode=vec3(1).mul(m.mul(.44).add(g.mul(.65)).add(s.mul(.48)).add(1))
    .add(vec3(.12,.09,.055).mul(fleck))
  mat.roughnessNode=grain.blend.g.mul(.12).add(.87)
  const slope=(set)=>{
    const a=set.a.xy.sub(.5),b=set.b.xy.sub(.5),c=set.c.xy.sub(.5)
    return vec3(0,a.y,a.x).mul(weights.x).add(vec3(b.x,0,b.y).mul(weights.y))
      .add(vec3(c.x,c.y,0).mul(weights.z))
  }
  const detail=slope(grain).mul(.40).add(slope(fine).mul(.28))
  const tangent=detail.sub(n.mul(detail.dot(n)))
  mat.normalNode=cameraViewMatrix.transformDirection(n.add(tangent).normalize())
  return mat
}

function geometry(p,c,i){
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(c,3))
  geo.setIndex(i);geo.computeVertexNormals()
  return geo
}

// Join the front section to a shallow, solid-looking specimen. Each boundary
// follows the matching front horizon all the way around both ends and the back.
function specimenReturns(raw){
  const bands=raw.boundaries,types=layers[raw.preset]??layers.loessOverGravel
  const top=k=>k===bands.length?bands.at(-1).bottom:bands[k].top
  const last=top(0).length-1,depth=1.27
  const onSection=(k,i,t)=>{
    const [x,y,z]=top(k)[i]
    return [x*(1-.018*t),y+t*.018*Math.sin(.94*x+1.7*k),
      z+t*(-depth+.032*Math.sin(1.3*x+.4))]
  }
  const path=[]
  for(let j=0;j<=12;j++)path.push([last,j/12])
  for(let j=last-3;j>0;j-=3)path.push([j,1])
  path.push([0,1])
  for(let j=11;j>=0;j--)path.push([0,j/12])
  const p=[],c=[],idx=[]
  for(let k=0;k<bands.length;k++){
    const color=earth[types[k]]??earth.topsoil
    const base=p.length/3,rows=5
    for(let j=0;j<=rows;j++)for(const [i,t] of path){
      const a=onSection(k,i,t),b=onSection(k+1,i,t),v=j/rows
      const x=a[0]+(b[0]-a[0])*v,y=a[1]+(b[1]-a[1])*v,z=a[2]+(b[2]-a[2])*v
      p.push(x,y,z)
      const l=.94+.055*Math.sin(x*11+y*7+z*9)+.035*Math.sin(x*27-y*18)
      c.push(...color.map(v=>v*l))
    }
    const n=path.length
    for(let j=0;j<rows;j++)for(let i=0;i<n-1;i++){
      const a=base+j*n+i
      idx.push(a,a+n,a+n+1,a,a+n+1,a+1)
    }
  }
  const returns=geometry(p,c,idx)
  const rp=[],rc=[],ri=[],front=top(0),n=front.length,rows=14
  const forest=raw.preset==='forestBrownEarth'
  for(let j=0;j<=rows;j++)for(let i=0;i<n;i++){
    const t=j/rows,[x,y,z]=onSection(0,i,t)
    const mound=Math.sin(Math.PI*t)*(.018+.018*Math.sin(x*3.1+z*4.3))
    // Separate the roof from the narrow turf lip by less than a millimetre.
    rp.push(x,y+mound+.0006,z)
    const patch=.5+.24*Math.sin(x*4.7+z*3.8)+.20*Math.sin(x*9.1-z*7.4)
    const lo=forest?[.055,.038,.019]:[.052,.063,.017]
    const hi=forest?[.097,.094,.035]:[.102,.135,.029]
    rc.push(...lo.map((v,k)=>v+(hi[k]-v)*patch))
  }
  for(let j=0;j<rows;j++)for(let i=0;i<n-1;i++){
    const a=j*n+i
    ri.push(a,a+1,a+n+1,a,a+n+1,a+n)
  }
  return [returns,geometry(rp,rc,ri)]
}

function studioFloor(weather){
  const mat=new T.MeshStandardNodeMaterial({roughness:.97})
  const base=vec3(.047,.054,.058)
  mat.colorNode=weather?base.mul(texture(weather,positionWorld.xz.mul(.25)).r.sub(.5).mul(.20).add(1)):base
  const floor=new T.Mesh(new T.PlaneGeometry(160,160),mat)
  floor.rotation.x=-Math.PI/2
  floor.receiveShadow=true;floor.name='Studio floor'
  return floor
}

function contactShade(){
  const mat=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false})
  const q=positionWorld.xz.sub(vec2(0,-.33)).abs().sub(vec2(2.12,.64)).max(vec2(0))
  mat.colorNode=vec3(.006,.007,.008)
  mat.opacityNode=smoothstep(.0,.32,q.length()).oneMinus().mul(.27)
  const shade=new T.Mesh(new T.PlaneGeometry(6.6,3.8),mat)
  shade.rotation.x=-Math.PI/2;shade.position.set(0,.002,-.33)
  shade.name='Contact shade'
  return shade
}

function surveyPin(){
  const group=new T.Group()
  const shaftMat=new T.MeshStandardNodeMaterial({roughness:.62,metalness:.18})
  const band=smoothstep(.48,.52,positionWorld.y.sub(.022).mul(5).fract())
  shaftMat.colorNode=mix(vec3(.66,.61,.49),vec3(.28,.071,.032),band)
  const shaft=new T.Mesh(new T.CylinderGeometry(.018,.018,1,14),shaftMat)
  shaft.position.y=.522
  const foot=new T.Mesh(new T.CylinderGeometry(.075,.105,.024,20),
    new T.MeshStandardNodeMaterial({color:0x53504a,roughness:.72,metalness:.35}))
  foot.position.y=.012
  for(const m of [shaft,foot]){m.castShadow=true;m.receiveShadow=true;group.add(m)}
  group.position.set(2.65,0,.53);group.name='1 m survey pin'
  return group
}

export function profileStage(raw,weather){
  const group=new T.Group(),section=new T.Group(),material=earthMaterial(weather)
  group.name='Soil profile study'
  const front=mesh(raw,material)
  front.name='Soil section'
  const [returns,roof]=specimenReturns(raw)
  for(const m of [front,new T.Mesh(returns,material),new T.Mesh(roof,material)]){
    m.castShadow=true;m.receiveShadow=true;section.add(m)
  }
  section.position.y=-.12
  group.add(studioFloor(weather),contactShade(),section,surveyPin())
  return group
}
