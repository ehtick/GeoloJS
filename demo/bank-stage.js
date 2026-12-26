import * as T from 'three/webgpu'
import {vec2,vec3,float,uniform,texture,attribute,positionWorld,normalWorldGeometry,cameraViewMatrix,mix,smoothstep} from 'three/tsl'
import {mesh} from '../src/three.js'
import {stream} from '../src/geology.js'
import {contactMap} from './ground.js'
import {streamSurface} from './water.js'
import {woodland} from './forest.js'

// The wall carries the structural colour, soil, capillary front, grooves
// and growing surface. Only the fine relief is sampled by the shader.
function bankMaterial(weather,kind,debug,skin,stage,fallen=false){
  const n=normalWorldGeometry.normalize(),p=positionWorld
  const masks=attribute('bankMask','vec4')
  const channel={soil:'r',wet:'g',fracture:'b',cover:'a'}[debug]
  if(channel){
    const show=new T.MeshBasicNodeMaterial()
    show.colorNode=vec3(masks[channel])
    return show
  }
  const m=new T.MeshStandardNodeMaterial({roughness:.89})
  const base=attribute('color','vec3')
  const st=vec2(p.x.add(p.z.mul(.37)),p.y.add(p.z.mul(.17)))
  const w=n.abs().pow(4),weight=w.div(w.dot(vec3(1)).max(.0001))
  const mineral=scale=>texture(weather,p.zy.mul(scale)).mul(weight.x)
    .add(texture(weather,p.xz.mul(scale)).mul(weight.y))
    .add(texture(weather,p.xy.mul(scale)).mul(weight.z))
  const large=mineral(.34),small=mineral(1.87)
  const fine=texture(weather,st.mul(5.45))
  const scar=large.g.sub(.5).mul(.81).add(small.g.sub(.5).mul(.5))
  const tint=large.r.sub(.5).mul(.22).add(small.r.sub(.5).mul(.19)).add(fine.b.sub(.5).mul(.52))
  const matrix=st.y.add(large.r.mul(.11)).add(small.r.mul(.027))
  const dip=kind==='slate'?.673:kind==='sandstone'?.085:kind==='loess'?.014:-.04
  const beds=texture(weather,vec2(st.x.mul(.071),matrix.sub(p.x.mul(dip)).mul(.106))).a.sub(.5)
  const seam=kind==='loess'?float(.12):kind==='chalk'?float(.31):float(.57)
  const rill=texture(weather,st.mul(vec2(.82,.142)).add(large.r.mul(.046))).r.sub(.5)
  const damp=stage?smoothstep(.0,.21,p.y.sub(stage).add(small.g.sub(.5).mul(.12))).oneMinus():float(0)
  const wet=damp.max(masks.y)
  const dark=masks.z.mul(.46).add(wet.mul(.18)).add(scar.mul(.37)).clamp(0,.64)
  const layer=beds.mul(seam).mul(masks.x.oneMinus())
  const chlorophyll=smoothstep(.57,.72,large.r.add(small.g.mul(.22)).add(masks.w.mul(.64)))
    .mul(smoothstep(.18,.79,n.y.add(masks.x.mul(.28)))).mul(wet.oneMinus())
  const rock=base.mul(tint.add(layer).add(rill.mul(.34)).add(1)).mul(dark.oneMinus())
  const cover=vec3(.101,.123,.039).mul(tint.add(.87)).mul(large.r.mul(.76).add(.53))
  // Match the engraved microstructure to the dip. The same texels supply
  // grain, normals and roughness, with mip filtering at grazing angles.
  // Warp in metres with a low-frequency field. Grain in this offset makes
  // adjacent fragments sample centimetres apart and blurs the actual beds.
  const fold=texture(weather,st.mul(.13)).level(3.5).rg.sub(.5)
  const q=vec3(p.x.add(fold.y.mul(.087)),p.y.sub(p.x.mul(dip)).add(fold.x.mul(.08)),p.z.add(fold.x.mul(.12)))
  const uv=[q.zy,q.xz,q.xy].map(v=>v.div(skin.tile*1.14))
  const mix3=a=>a[0].mul(weight.x).add(a[1].mul(weight.y)).add(a[2].mul(weight.z))
  const raw=mix3(uv.map(v=>texture(skin.map,v)))
  const hue=raw.rgb.div(vec3(...skin.mean)).clamp(.25,1.77)
  const mineralColor=mix(vec3(hue.r),hue,kind==='loess'?.17:kind==='chalk'?.31:.81)
  const packed=uv.map(v=>texture(skin.normalRoughness,v))
  const relief=mix3(packed),pits=smoothstep(.15,.43,relief.a).oneMinus()
  let painted=rock.mul(mineralColor.mul(.82).add(.18)).mul(large.g.mul(.41).add(.765))
    .mul(pits.mul(-.34).add(1))
  if(!fallen&&kind==='chalk'){
    // Flint breaks into intermittent dark nodules on three marker beds.
    const level=p.y.add(p.x.mul(.051)).add(fold.x.mul(.106)).add(large.r.sub(.5).mul(.029))
    const offset=level.sub(1.54).abs().min(level.sub(2.1).abs()).min(level.sub(3.68).abs())
    const lump=small.r.add(large.g.mul(.35)).add(fine.g.mul(.14))
    const flint=smoothstep(.73,1.03,lump.sub(offset.mul(7))).mul(masks.x.oneMinus())
    painted=mix(painted,vec3(.058,.048,.042).mul(tint.add(1)),flint.mul(.89))
  }else if(!fallen&&kind==='loess'){
    // Drainage streaks start under the root layer and fade in the wet toe.
    const channel=texture(weather,vec2(q.x.add(q.z.mul(.22)).mul(.72),q.y.mul(.071))).r
    const wash=smoothstep(.48,.89,channel.add(rill.mul(.49))).mul(masks.x.oneMinus())
    painted=painted.mul(vec3(1).sub(vec3(.24,.34,.45).mul(wash)))
  }
  m.colorNode=mix(painted,cover,chlorophyll.mul(fallen?.14:.57))
    .mul(damp.sub(masks.y).max(0).mul(-.36).add(1))
  m.roughnessNode=mix(relief.b,float(.41),wet)
  const [x,y,z]=packed.map(a=>a.rg.mul(2).sub(1))
  const detail=mix3([vec3(0,x.y,x.x),vec3(y.x,0,y.y),vec3(z.x.sub(z.y.mul(dip)),z.y,0)])
    .mul(kind==='loess'?1.04:kind==='chalk'?1.19:1.41).add(vec3(small.g,small.r,small.b).sub(.5).mul(.36))
    .add(vec3(rill.mul(.49),layer.mul(.64),fine.b.sub(.5).mul(.12)))
  const tangent=detail.sub(n.mul(detail.dot(n)))
  m.normalNode=cameraViewMatrix.transformDirection(n.add(tangent.mul(wet.mul(-.53).add(1))).normalize())
  return m
}

function gravelMaterial(weather,level,aggregate,contacts){
  const mat=new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.95})
  const p=positionWorld,grain=texture(weather,p.xz.mul(.91))
  const fine=texture(weather,p.xz.mul(2.13).add(grain.r.mul(.04)))
  const wet=level==null?float(0):smoothstep(-.02,.25,p.y.sub(level).add(grain.r.sub(.5).mul(.09))).oneMinus()
  const broad=texture(weather,p.xz.mul(.13))
  const uv=p.xz.div(aggregate.map.userData.metresPerTile).add(broad.rg.sub(.5).mul(.041))
  const grit=texture(aggregate.map,uv)
  const slopes=texture(aggregate.normalMap,uv).xy.mul(2).sub(1)
  const shift=grain.r.sub(.5).mul(.18).add(fine.g.sub(.5).mul(.34)).add(fine.b.sub(.5).mul(.44)).add(.97)
  const scatter=smoothstep(.18,.79,grain.g.mul(.31).add(broad.r.mul(.56)).add(fine.g.mul(.19)))
  const grade=mix(float(.92),grit.r.mul(2.94).add(.32),scatter)
  mat.colorNode=vec3(shift.mul(grade).mul(wet.mul(-.24).add(1)))
  if(contacts){
    const stamp=contactMap(contacts,36)
    const shade=texture(stamp,p.xz.div(36).add(.5)).r
    mat.colorNode=mat.colorNode.mul(shade.mul(.76).add(.24))
    mat.aoNode=shade.mul(.65).add(.35)
    mat.addEventListener('dispose',()=>stamp.dispose())
  }
  mat.roughnessNode=mix(float(.91),float(.47),wet)
  const bump=vec3(slopes.x,0,slopes.y).mul(scatter.mul(.86)).add(vec3(fine.r.sub(.5),0,fine.g.sub(.5)).mul(.27))
  mat.normalNode=cameraViewMatrix.transformDirection(normalWorldGeometry.add(bump).normalize())
  return mat
}

// Dense grass blades are restricted to the overhanging edge. The roots
// start at these very same rim samples and split as they descend.
function fringe({crest,seed,kind,lod}){
  const xyz=[],rgb=[],index=[]
  const vertex=(x,y,z,c,t)=>{
    rgb.push(c[0]*t,c[1]*t,c[2]*t)
    return xyz.push(x,y,z)/3-1
  }
  const n=crest.length/3,span=crest.at(-3)-crest[0]
  const scale={near:1,mid:.54,far:.23}[lod],count=Math.floor(span*22)
  for(let k=0;k<count;k++){
    const r=stream(seed,'tuft-'+k,'growth')
    if(r()>scale)continue
    const u=(k+.5*r())/count*(n-1),i=Math.floor(u)*3,t=u%1
    const at=j=>crest[i+j]*(1-t)+crest[i+j+3]*t
    const x=at(0),y=at(1),z=at(2)
    const patch=.54+.22*Math.cos(2.7*x)+.27*Math.sin(1.31*x)+.1*Math.sin(8.81*x)
    const height=(.05+.28*patch)*(.61+r()*.83)
    const grass=r()<.17?[.32,.236,.092]:[.105+.071*r(),.133+.074*r(),.029+.021*r()]
    for(let b=0;b<10;b++){
      const a=b*2.39+r()*.79,f=.43+r()*.81,s=Math.cos(a),c=Math.sin(a)
      const reach=height*f,h=.008+r()*.01
      const ax=x+(r()-.5)*.084,az=z-.21*r()**2
      const q=vertex(ax-h*s,y-.035,az-h*c,grass,.34)
      vertex(ax+h*s,y-.035,az+h*c,grass,.57)
      vertex(ax+c*reach*.73+.055,y+reach*(.32+.57*r()),az-s*reach*.6,grass,.98+r()*.66)
      index.push(q,q+1,q+2)
    }
    if(r()>.36||kind==='slate')continue
    const cortex=[.125,.071,.032],len=.18+.54*r()**2
    let x0=x,y0=y-.011,z0=z
    for(let j=0;j<6;j++){
      const w=.009*(1-j/6)+.0019
      const x1=x0+(r()-.5)*.073,z1=z0+(j===0?.07:.014*(r()-.2)),y1=y0-len/6
      const q=vertex(x0-w,y0,z0,cortex,.69)
      vertex(x0+w,y0,z0,cortex,.9)
      vertex(x1-w*.8,y1,z1,cortex,.79)
      vertex(x1+w*.8,y1,z1,cortex,.98)
      index.push(q,q+1,q+2,q+2,q+1,q+3)
      if(j===1||j===3){
        const twig=vertex(x1+(r()-.5)*.21,y1-r()*.18,z1+.032,cortex,.94)
        index.push(q+2,q+3,twig)
      }
      x0=x1;y0=y1;z0=z1
    }
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.setIndex(index);geo.computeVertexNormals()
  const plant=new T.Mesh(geo,new T.MeshStandardMaterial({vertexColors:true,side:T.DoubleSide,roughness:.93}))
  plant.name='Living rim'
  plant.castShadow=plant.receiveShadow=true
  return plant
}

function bankWood(wall,weather){
  const {crest,seed}=wall,n=crest.length/3,depth=wall.depth
  const rim=(x,k)=>{
    let a=0,b=n-1
    while(b-a>1){
      const m=(a+b)>>1
      if(crest[m*3]>x)b=m
      else a=m
    }
    const f=Math.max(0,Math.min(1,(x-crest[3*a])/(crest[3*b]-crest[3*a])))
    return crest[3*a+k]*(1-f)+crest[3*b+k]*f
  }
  const bank=x=>rim(x,2),height=(x,z)=>{
    const d=Math.max(0,bank(x)-z-depth)
    return rim(x,1)+d*.088+Math.min(1,.62*d)*(.25*Math.sin(x*1.17-z*.87)+.28*Math.cos(.64*z))
  }
  const p=[],i=[],c=[]
  for(let j=0;j<=8;j++)for(let k=0;k<n;k++){
    const x=crest[3*k],z=crest[3*k+2]-depth-j*1.82
    p.push(x,height(x,z),z)
    c.push(.086,.098,.048)
    const a=j*n+k
    if(j&&k)i.push(a-n-1,a-n,a,a-n-1,a,a-1)
  }
  const ground=mesh({positions:new Float32Array(p),indices:new Uint32Array(i),colors:new Float32Array(c)},
    new T.MeshStandardNodeMaterial({vertexColors:true,roughness:.96}))
  ground.geometry.computeVertexNormals()
  ground.material.colorNode=vec3(texture(weather,positionWorld.xz.mul(.39)).r.mul(.82).add(.45))
  ground.receiveShadow=true
  ground.name='Crest continuation'
  const group=woodland(seed,height,null,null,{},bank,wall.lod)
  group.add(ground)
  group.name='Riparian wood'
  return group
}

// A flat surface only needs two triangles. Keep depth and flow direction in
// a small filterable RGBA8 field derived from the exact bed under the stones.
function river({flow,u,v,origin,step},camera,level,coast,lift,toe){
  const packed=new Uint8Array(u*v*4)
  for(let i=0;i<flow.length;i++){
    const a=255*Math.min(1,Math.max(0,.5+flow[i]/(i%2?4:8)))
    packed[2*i]=Math.floor(a)
    packed[2*i+1]=Math.round(255*(a-Math.floor(a)))
  }
  const map=new T.DataTexture(packed,u,v)
  map.minFilter=map.magFilter=T.LinearFilter
  map.needsUpdate=true
  const uv=positionWorld.xz.sub(vec2(...origin)).div(step).add(.5).div(vec2(u,v))
  const texel=texture(map,uv)
  const sample=texel.rb.add(texel.ga.div(255)).sub(.5).mul(vec2(8,4))
  const plane=new T.PlaneGeometry(130,130).rotateX(-Math.PI/2).translate(0,level,0)
  const water=streamSurface(plane,camera,level,coast,lift,sample,[toe[0],toe.at(-3)])
  water.material.addEventListener('dispose',()=>map.dispose())
  return water
}

// The rippled reflection resolves only a fraction of the full mesh. Share
// live vertex buffers with the editor and use a sparse index without extra
// normal maps, grass blades or individual pebbles in the reflected view.
function reflectionGrid(item,columns,stride,step){
  const geometry=new T.BufferGeometry(),indices=[]
  for(const name of ['position','normal','color'])
    geometry.setAttribute(name,item.geometry.getAttribute(name))
  for(let i=0;i<columns-1;i+=step)for(let j=0;j<stride-1;j+=step){
    const a=i*stride+j,b=Math.min(i+step,columns-1)*stride+j
    const d=Math.min(step,stride-1-j)
    indices.push(a,b,a+d,a+d,b,b+d)
  }
  geometry.setIndex(indices)
  const proxy=new T.Mesh(geometry,new T.MeshStandardMaterial({vertexColors:true,roughness:.96,side:T.DoubleSide}))
  proxy.name='Reflection of '+item.name
  proxy.receiveShadow=true
  proxy.layers.set(2)
  return proxy
}

export function bankStage({wall,ground,rubble,contacts},weather,camera,debug,skin,aggregate,trees){
  const group=new T.Group(),level=wall.waterLevel
  const lift=uniform(0),stage=level===null?null:lift.add(level)
  const rock=mesh(wall,bankMaterial(weather,wall.kind,debug,skin,stage))
  rock.name='Cut bank'
  rock.userData.rails={rows:wall.rows,columns:wall.bend.length}
  const floor=mesh(ground,gravelMaterial(weather,stage,aggregate,contacts))
  floor.geometry.computeVertexNormals()
  floor.name='Gravel bar'
  const chips=mesh(rubble,bankMaterial(weather,wall.kind,null,skin,stage,true))
  const chipMasks=new Uint8Array(4*rubble.positions.length/3)
  if(level!==null)for(let k=0;k<rubble.positions.length;k+=3)
    chipMasks[4*k/3+1]=Math.round(255*Math.max(0,Math.min(1,(level+.14-rubble.positions[k+1])/.27)))
  chips.geometry.setAttribute('bankMask',new T.BufferAttribute(chipMasks,4,true))
  chips.name='Fallen rock'
  const roots=fringe(wall)
  for(const item of [rock,floor,chips,roots]){
    item.castShadow=item!==floor
    item.receiveShadow=true
    group.add(item)
  }
  if(trees)group.add(bankWood(wall,weather))
  if(level!==null){
    for(const child of group.children)child.traverse(m=>{if(m.isMesh)m.layers.set(1)})
    const treesGroup=group.getObjectByName('Riparian wood')
    if(treesGroup)for(const name of ['Trunks','Canopy'])treesGroup.getObjectByName(name).layers.enable(2)
    const stride={near:3,mid:2,far:2}[wall.lod]
    group.add(reflectionGrid(rock,wall.bend.length,wall.rows+1,stride),
      reflectionGrid(floor,ground.v,ground.u,stride))
    const water=river(ground,camera,level,wall.kind==='chalk',lift,wall.toe)
    water.name='River surface'
    group.userData.phase=water.userData.phase
    group.userData.setWater=value=>{
      lift.value=water.position.y=(value-50)/100
    }
    group.add(water)
  }
  return group
}
