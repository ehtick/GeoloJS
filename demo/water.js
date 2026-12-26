import * as T from 'three/webgpu'
import {attribute,reflector,positionWorld,cameraPosition,vec2,vec3,float,mix,smoothstep,uniform,dFdx,dFdy} from 'three/tsl'

// Layer 0 is common to both views. The main view sees the detailed bank
// on layer 1. Its reflected camera sees a low-frequency proxy on layer 2.
export function streamSurface(geometry,camera,level=-.095,coast=false,lift=null,sample=null,ends=null) {
  const phase=uniform(0)
  const mat=new T.MeshBasicNodeMaterial({transparent:true,depthWrite:false})
  const reflection=reflector({resolutionScale:.36,bounces:false,samples:0})
  const at=positionWorld
  const p=at.xz
  const flow=sample??attribute('flow','vec2')
  const depth=(lift?flow.y.add(lift):flow.y).clamp(0,1)
  const x=p.x,z=p.y.sub(flow.x.mul(.73))
  const width=dFdx(p).length().max(dFdy(p).length())
  const stripe=(a,b,speed,gain,shift)=>{
    const attenuation=smoothstep(.84,3.54,width.mul(Math.hypot(a,b))).oneMinus()
    return x.mul(a).add(z.mul(b)).sub(phase.mul(speed)).add(shift).sin().mul(attenuation).mul(gain)
  }
  // Centimetre ripples use filtered surface normals. The calmer center
  // reflects larger patches than the narrow riffles near submerged banks.
  const wake=x.mul(5.33).add(z.mul(2.42)).sub(phase.mul(1.71)).sin()
  const pulse=x.mul(16).sub(z.mul(6.51)).sub(phase.mul(4.01)).cos()
  const shallow=smoothstep(.032,.19,depth).oneMinus()
  let bank=null
  if(ends){
    const dist=p.y.sub(flow.x),along=x.sub(ends[0]).min(x.negate().add(ends[1]))
    const contact=smoothstep(-.7,.32,along).mul(smoothstep(-1.54,-.54,dist))
    bank=mix(float(1),smoothstep(-.21,.46,dist),contact)
  }
  const drift=x.mul(.81).add(z.mul(.49)).add(pulse.mul(.035)).sin()
  const ruffle=shallow.mul(.43).add(wake.mul(.21)).add(.78)
    .mul(sample?drift.mul(.29).add(.69):1)
  const cross=stripe(8,33,2.1,1,wake.mul(1.9)).add(stripe(-6,71,-2.5,.51,pulse))
    .add(stripe(22,123,7.8,.26,pulse.mul(1.34).add(wake)))
  const along=stripe(22,-12,5.3,.84,wake).add(stripe(63,19,10.4,.51,pulse))
    .add(stripe(121,-43,18.1,.28,wake.mul(2.71)))
  const nx=along.mul(.059).mul(ruffle),nz=cross.mul(.091).mul(ruffle)
  const normal=vec3(nx,1,nz).normalize()
  const eye=cameraPosition.sub(at).normalize()
  const cosine=eye.dot(normal).clamp(0,1)
  const fresnel=cosine.oneMinus().pow(5).mul(.98).add(.02)
  const path=depth.div(cosine.mul(.31).add(.68))
  const absorb=path.mul(-1.51).exp().oneMinus()
  const sun=vec3(.681,.58,.449)
  const glitter=eye.add(sun).normalize().dot(normal).clamp(0,1).pow(440).mul(1.92)
  const offset=vec2(nx.mul(.115),nz.mul(.139))
  reflection.uvNode=reflection.uvNode.add(bank?offset.mul(smoothstep(.04,.64,depth)).mul(bank):offset)
  reflection.target.rotation.x=-Math.PI/2
  reflection.target.position.y=level
  const tint=coast?mix(vec3(.135,.199,.176),vec3(.036,.105,.126),smoothstep(.025,.52,depth)):
    mix(vec3(.081,.128,.097),vec3(.021,.071,.061),smoothstep(.015,.19,depth))
  const bounce=fresnel.mul(sample?.72:.805).add(sample?.14:.182)
  const opacity=bounce.add(bounce.oneMinus().mul(absorb)).clamp(.04,1)
  // Near a vertical face the camera can sample beyond the clipped mirror.
  // Fade that narrow band to water in shade instead of leaking the sky.
  const reflected=bank?mix(tint.mul(vec3(.79,.65,.56)),reflection.rgb.mul(1.28),bank):reflection.rgb.mul(1.34)
  mat.colorNode=mix(tint,reflected,bounce.div(opacity)).add(vec3(1,.907,.74).mul(glitter))
  mat.opacityNode=opacity
  mat.addEventListener('dispose',()=>reflection.dispose())
  const water=new T.Mesh(geometry,mat)
  water.name='Creek'
  water.add(reflection.target)
  water.userData.phase=phase
  if(camera) {
    camera.layers.enable(1)
    const mirror=reflection.reflector.getVirtualCamera(camera)
    mirror.layers.set(0)
    mirror.layers.enable(2)
  }
  return water
}

// Project the bank into the small, rippled reflection in one extra draw.
// Weld only in this throwaway view. No change to source topology, contacts,
// materials or physics. Grain smaller than a reflection texel stays in soil.
export function reflectedBank(cell,game=false) {
  const {indices:i,positions:p,normals:n,colors:rgb,visibility:ao,exposure}=cell
  const elbe=cell.material==='gohrisch'
  const xyz=[],color=[],tri=[],m=new Map(),vertex=new Int32Array(p.length/3).fill(-1)
  for(const part of cell.ranges) {
    if(part.id.startsWith('path/')||part.id.startsWith('shore/')||part.id.startsWith('flakes/'))continue
    const cliff=part.id==='cliff'
    if(game&&part.vertices<40)continue
    const step=game?(cliff?.31:.127):cliff?.168:part.vertices>128?.066:.044
    m.clear()
    const end=part.start+part.count
    for(let k=part.start;k<end;k+=3) {
      const a=i[k],b=i[k+1],c=i[k+2]
      if(Math.max(p[3*a+1],p[3*b+1],p[3*c+1])<-.116)continue
      function index(v) {
        if(vertex[v]!==-1)return vertex[v]
        const t=v*3
        const key=Math.floor(p[t]/step)+2048*(Math.floor(p[t+1]/step)+2048*Math.floor(p[t+2]/step))
        let id=m.get(key)
        if(id===undefined){
          id=xyz.length/3
          m.set(key,id)
          xyz.push(p[t],p[t+1],p[t+2])
          const sun=(elbe?-.585:.598)*n[t]+.632*n[t+1]+.489*n[t+2]
          const light=(.46+.87*Math.max(0,sun))*(.33+.67*(ao?.[v]??1))
          // Project the same subdued crust into the water. Bright green
          // on every upward facet reads as foliage in the low banks.
          const moss=exposure?.[v]>122&&n[t+1]>.51
          if(elbe)color.push(rgb[t]*light*(moss?.63:.741),rgb[t+1]*light*.736,rgb[t+2]*light*(moss?.549:.781))
          else color.push(rgb[t]*light*(moss?.36:.85),rgb[t+1]*light*(moss?.84:.88),rgb[t+2]*light*(moss?.29:.84))
        }
        vertex[v]=id
        return id
      }
      const A=index(a),B=index(b)
      if(A===B)continue
      const C=index(c)
      if(A!==C&&B!==C)tri.push(A,B,C)
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(color,3))
  geo.setIndex(tri)
  const mesh=new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
  mesh.name='Reflected bank'
  mesh.layers.set(2)
  return mesh
}
