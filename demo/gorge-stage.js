import * as T from 'three/webgpu'
import {attribute,positionWorld,positionWorldDirection,normalWorldGeometry,cameraViewMatrix,texture,vec2,vec3,smoothstep,mix,uniform} from 'three/tsl'
import {GeologyWorker} from '../src/client.js'
import {batch,gorgeMorph} from '../src/index.js'
import {geometry,mesh} from '../src/three.js'
import {gorgePlan} from './gorges.js'
import {release,fragments,contactWeight} from './rockfall.js'
import {bars} from './gorge-gravel.js'
import {gorgeGrowth} from './growth.js'
import {streamSurface,reflectedBank} from './water.js'

export const gorgeWorker=new GeologyWorker(undefined,{reuse:true})
const clamp=(v,min=0,max=1)=>Math.max(min,Math.min(max,v))
const progress=pct=>1.73+6.81*pct/100
const stops=[[4,'Rockfall'],[25,'Narrows'],[60,'Bend'],[83,'Hollows'],[0,'Start']]
const gradeOf=plan=>plan.material==='limestone'?.021:.008

// Elevate only reaches near the camera. The two far bends remain resident
// at low resolution, so a fast scrub always has geometry to draw.
function levels(plan,index){
  const levels={}
  for(let i=0;i<plan.stations.length-1;i++){
    const d=i-index
    const tier=i===0||i===plan.stations.length-2?2:d>=-1&&d<=1?0:d>=-2&&d<=4?1:2
    levels[plan.stations[i].id]=['near','mid','far'][Math.max(tier,plan.lod==='far'?2:plan.lod==='mid'?1:0)]
  }
  return {...plan,levels}
}

export function prepareGorge(state,token) {
  const plan=gorgePlan(state),index=Math.floor(progress(state.walk))
  return gorgeWorker.gorge(levels(plan,index),token).then(raw=>raw&&{raw,plan,index,token})
}

function bedMaterial(weather,aggregate,dry,ao,impact,grade) {
  const mat=new T.MeshStandardNodeMaterial({roughness:.93})
  const base=attribute('color','vec3'),p=positionWorld.xz
  const large=texture(weather,p.mul(.35)),grain=texture(weather,p.mul(2.84))
  const uv=p.div(aggregate.map.userData.metresPerTile*(dry?1.32:1.55)).add(large.rg.sub(.5).mul(.048))
  const pebbles=texture(aggregate.map,uv)
  const slopes=texture(aggregate.normalMap,uv).rg.mul(2).sub(1)
  const textureLight=pebbles.r.mul(dry?3.68:grade>.01?2.91:6.43).add(.063).clamp(.18,1.88)
  const contact=texture(ao,p.div(vec2(24,80)).add(vec2(.5,.7)))
  const shade=mix(contact.r,contact.g,impact)
  const weathering=grain.b.mul(.53).add(large.g.mul(.47))
  const grit=texture(weather,p.mul(7.7).add(large.rg.mul(.43)))
  const height=positionWorld.y.sub(p.y.sub(2).mul(grade))
  const shore=smoothstep(-.075,.129,height.add(grain.g.sub(.5).mul(.138)))
  const pocket=grain.g.mul(.29).add(large.r.mul(.52)).add(grit.b.mul(.19))
  const cover=smoothstep(.356,.626,pocket.add(shade.oneMinus().mul(.19)))
    .add(dry?0:shore.oneMinus().mul(.36)).min(1)
  const wash=mix(vec3(.59,.62,.48),vec3(1.24,1.1,.98),smoothstep(.23,.72,weathering))
  const silt=grain.r.mul(.64).add(grit.g.mul(.64)).add(.37)
  let deposit=base.mul(mix(silt,textureLight,cover.mul(.87).add(.13)))
    .mul(dry?vec3(1.11,1.08,.97):wash)
  if(!dry&&grade<.01){
    // Low damp growth follows shaded patches. A narrow, darker mineral
    // margin is left below the roots instead of a hard brown shoreline.
    const moss=smoothstep(.49,.69,large.g.mul(.55).add(grit.r.mul(.22)).add(grain.g.mul(.23))
      .add(shade.oneMinus().mul(.16))).mul(shore)
    const green=mix(vec3(.029,.039,.014),vec3(.126,.143,.045),weathering)
    deposit=mix(deposit,green.mul(silt),moss.mul(.91))
  }
  if(dry){
    // Wavy fronts of a receding flood leave lenses of lighter dry sand.
    // The drift is in metres and the ridges fade in gravel pockets.
    const washout=p.y.add(large.r.mul(.26)).sub(large.g.mul(.18)).add(grain.g.mul(.033))
    const sorted=washout.mul(31).add(p.x.mul(4.3)).sin().mul(cover.oneMinus())
    deposit=deposit.mul(sorted.mul(.086).add(1))
  }
  mat.colorNode=deposit.mul(shade.mul(.9).add(.1))
  mat.aoNode=shade.mul(.46).add(.54)
  if(!dry)mat.roughnessNode=shore.mul(.49).add(.44)
  mat.addEventListener('dispose',()=>ao.dispose())
  const perturb=vec3(slopes.x,0,slopes.y).mul(cover.mul(.91).add(.2))
    .add(vec3(grit.g.sub(.5),0,grit.r.sub(.5)).mul(.32))
  mat.normalNode=cameraViewMatrix.transformDirection(normalWorldGeometry.add(perturb).normalize())
  return mat
}

function channelMesh(sections,camera,grade,ao,impact){
  const geo=new T.BufferGeometry(),p=[],flow=[],tri=[],cuts=[0]
  // The reflecting plane is linear. Only depth and current vary, so one
  // sample in four is enough even though the submerged bed stays detailed.
  for(const {line,bed} of sections){
    const rows=bed.positions.length*4/(3*line.length)
    const stride=(rows+1)/2
    for(let i=0;i<line.length/4;i+=2)for(let j=0;j<rows;j+=2){
      const k=(i*rows+j)*3,v=p.length/3,src=bed.positions,y=grade*(src[k+2]-2)
      p.push(src[k],y,src[k+2])
      flow.push(line[i*4],y-src[k+1])
      if(i&&j)tri.push(v-stride-1,v-stride,v-1,v-1,v-stride,v)
    }
    cuts.push(tri.length)
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('flow',new T.Float32BufferAttribute(flow,2))
  geo.setIndex(tri)
  const water=streamSurface(geo,camera,-2*grade,false,null,null,null,{grade,alpine:grade>.01,ao,impact})
  water.userData.cuts=cuts
  return water
}

function reach(raw,mat,grade){
  const rock=raw.rock
  // These walls back onto the terrain. Omit only the concealed returns and
  // preserve the full solids alongside the draw mesh for the GLB exporter.
  const length=rock.ranges.reduce((n,r)=>n+r.visible,0)
  const indices=new rock.indices.constructor(length)
  let k=0
  for(const {start,visible} of rock.ranges){
    indices.set(rock.indices.subarray(start,start+visible),k)
    k+=visible
  }
  const waterDistance=new Float32Array(rock.positions.length/3)
  for(let i=0;i<waterDistance.length;i++)waterDistance[i]=rock.positions[3*i+1]-grade*(rock.positions[3*i+2]-2)
  const model=mesh({...rock,indices,waterDistance},mat)
  model.userData.shared=true
  model.userData.full=rock.indices
  model.castShadow=model.receiveShadow=true
  model.layers.set(1)
  return model
}

// Interpolate the detailed topology over a short distance change. Only the
// transitioning mesh is writable. Export and worker buffers stay immutable.
function transition(model,from,to,grade){
  const reversing=to.lod===from.lod
  const entering=reversing||to.rock.positions.length>from.rock.positions.length
  const fine=entering?to:from,low=entering?from:to
  const projected=reversing?from.rock:gorgeMorph(fine,low)
  const draw=reach(fine,model.material,grade).geometry
  const live={...fine.rock},fields=[]
  for(const [name,key] of [['position','positions'],['normal','normals'],['color','colors'],
    ['rockPosition','rockPositions'],['visibility','visibility'],['gorgeMask','masks']]){
    const attr=draw.getAttribute(name)
    attr.array=attr.array.slice()
    live[key]=attr.array
    attr.setUsage(T.DynamicDrawUsage)
    fields.push([attr,projected[key],fine.rock[key]])
  }
  const water=draw.getAttribute('waterDistance')
  const positions=draw.getAttribute('position').array
  const final=model.geometry
  model.userData.stable=final
  model.geometry=draw
  let start
  function tick(time,finish=false){
    if(time!==undefined)start??=time
    const t=finish?1:time===undefined?0:clamp((time-start)/510)
    if(t>=1){
      model.geometry=final
      delete model.userData.stable
      draw.dispose()
      return false
    }
    const f=t*t*(3-2*t),progress=entering?f:1-f
    for(const [attr,a,b] of fields){
      const dst=attr.array
      for(let j=0;j<dst.length;j++)dst[j]=a[j]+(b[j]-a[j])*progress
      attr.needsUpdate=true
    }
    for(let i=0;i<water.array.length;i++)water.array[i]=positions[3*i+1]-grade*(positions[3*i+2]-2)
    water.needsUpdate=true
    return true
  }
  // A fast scrub can reverse or supersede the blend before it settles.
  // Capture the arrays on screen as the next starting surface. Disposing
  // the outgoing GPU buffers will leave these typed arrays intact.
  tick.current={...fine,rock:live}
  tick()
  return tick
}

export function gorgeStage({raw,plan,index,token},{mat,weather,aggregate,camera,invalidate,report,fail,live}){
  const group=new T.Group(),dry=plan.material==='sandstone',grade=gradeOf(plan)
  const segments=new Map(),swaps=new Map()
  const track=new T.CatmullRomCurve3(plan.stations.map(s=>new T.Vector3(...s.center)))
  const data=group.userData
  data.gorge=plan
  const impact=uniform(1),spray=fragments(raw.sections,plan,grade)
  if(spray)group.add(spray)
  let falling=[],mirrors,progression=1
  data.release=t=>{
    progression=t
    spray?.userData.pose(t)
    impact.value=contactWeight(t)
    if(!falling.length&&t<1){
      for(const [id,tick] of swaps){tick(undefined,true);swaps.delete(id)}
      for(const {model,source} of segments.values())if(source.fracture)falling.push(release(model,source,grade,mirrors?.get(source.id)))
    }
    for(const pose of falling)pose(t)
    if(t>=1)falling=[]
  }
  data.animate=time=>{
    if(!swaps.size)return false
    for(const [id,tick] of swaps)if(!tick(time))swaps.delete(id)
    // Keep the previous static shadow during the blend. Refresh it once
    // when the new silhouettes have settled, including the final frame.
    if(!swaps.size)report(data)
    return swaps.size>0
  }
  function install(result) {
    const resume=progression
    if(falling.length)data.release(1)
    for(const s of result.sections) {
      const current=segments.get(s.id)
      if(current?.source===s)continue
      const next=reach(s,mat,grade)
      const model=current?.model??next
      if(current) {
        const pending=swaps.get(s.id)
        const start=pending?.current??current.source
        pending?.(undefined,true)
        swaps.delete(s.id)
        // A refinement replaces buffers on the same reach. Retaining
        // the mesh lets both rendering passes reuse their object uniforms.
        model.geometry.dispose()
        model.geometry=next.geometry
        model.userData=next.userData
        const i=plan.stations.findIndex(st=>st.id===s.id)
        if((pending||start.lod!==s.lod)&&Math.abs(i-index)<=4)swaps.set(s.id,transition(model,start,s,grade))
      }else group.add(model)
      segments.set(s.id,{model,source:s})
    }
    if(resume<1)data.release(resume)
    data.triangles=0
    for(const {model} of segments.values())data.triangles+=(model.userData.stable??model.geometry).index.count/3
    data.draws=segments.size
    data.closed=result.sections.reduce((t,s)=>t+s.rock.indices.length/3,0)
    data.metrics=result.metrics
    data.changed=result.changed
  }
  install(raw)
  camera.layers.enable(1)
  const bed=batch(raw.sections.map(s=>s.bed))
  const roots=[],plants=gorgeGrowth(raw.sections,plan,grade,roots)
  const {ao,chips}=bars(raw.sections,plan,grade,mat,roots)
  group.add(chips)
  const floor=new T.Mesh(geometry(bed),bedMaterial(weather,aggregate,dry,ao,impact,grade))
  floor.name='Channel bed';floor.receiveShadow=true;floor.layers.set(1)
  floor.userData.bed=true
  floor.userData.cuts=[...bed.ranges.map(r=>r.start),bed.indices.length]
  group.add(floor)
  if(plants){plants.layers.set(1);group.add(plants)}
  if(!dry) {
    const water=channelMesh(raw.sections,camera,grade,ao,impact)
    const mirror=batch(raw.sections.map(s=>s.rock))
    // Use individual ranges so tiny fragments drop out of the reflection.
    mirror.ranges=raw.sections.flatMap(({rock},i)=>rock.ranges.map(r=>({...r,
      section:raw.sections[i].id,start:r.start+mirror.ranges[i].start,count:r.visible,vertex:r.vertex+mirror.ranges[i].vertex})))
    mirror.material=plan.material;mirror.gorge=true
    const reflection=reflectedBank(mirror,true)
    mirrors=reflection.userData.mirrors
    group.add(water,reflection)
    data.phase=water.userData.phase
  }
  let wanted=index,busy=false
  const windows=[]
  group.traverse(o=>{if(o.userData.cuts)windows.push(o)})
  function windowAt(i){
    for(const o of windows){
      const cuts=o.userData.cuts
      const start=cuts[Math.max(0,i-5)],end=cuts[Math.min(i+6,cuts.length-1)]
      o.geometry.setDrawRange(start,end-start)
    }
    for(const [j,{id}] of plan.stations.slice(0,-1).entries()){
      segments.get(id).model.visible=Math.abs(i-j)<=5
    }
  }
  windowAt(index)
  async function refine(){
    if(busy||plan.lod==='far')return
    busy=true
    try{
      while(live()&&index!==wanted){
        const next=wanted
        const update=await gorgeWorker.gorge(levels(plan,next),token)
        if(!update||!live())return
        index=next
        if(next===wanted){
          install(update);windowAt(wanted);report(data);invalidate()
        }
      }
    }catch(error){if(live())fail(error)}
    finally{busy=false}
  }
  data.walk=(pct,yaw,pitch,position,aim)=>{
    const u=progress(pct),t=u/(plan.stations.length-1)
    track.getPoint(t,position)
    position.y+=1.58
    track.getPoint(t+.064,aim)
    const ease=(at,width)=>Math.exp(-(((pct-at)/width)**2))
    // Step off the centre of the passage for a clear look back under the
    // bed. Take the normal of the local path so the offset follows its bend.
    const offset=.57*ease(83,6.1)
    const length=Math.hypot(aim.x-position.x,aim.z-position.z)
    const dx=(position.z-aim.z)*offset/length,dz=(aim.x-position.x)*offset/length
    position.x+=dx;position.z+=dz
    aim.x+=dx;aim.z+=dz
    // Held glances trace the first fall, the key stone and the far scar.
    // Portrait screens lose much of the horizontal field of view. Keep
    // the joint and the detached stone together in those two views.
    const portrait=clamp((1.05-camera.aspect)/.58)
    yaw+=portrait*(-.224*ease(2,7.4)+.139*ease(61,5.6))
    const glance=plan.material==='gohrisch'?1.38:plan.material==='limestone'?.73:.51
    yaw+=-.43*ease(6,5.67)+.49*ease(61,7.7)-glance*ease(83,8.2)
    aim.y+=1.97+.54*ease(28,7)-.25*ease(7,8)-.13*ease(62,7.5)-.483*ease(83,8)
    const dir=aim.sub(position)
    const theta=Math.atan2(dir.x,-dir.z)+yaw,phi=Math.atan2(dir.y,Math.hypot(dir.x,dir.z))+pitch
    aim.set(Math.sin(theta)*Math.cos(phi),Math.sin(phi),-Math.cos(theta)*Math.cos(phi)).multiplyScalar(3.2).add(position)
    const step=Math.floor(u)
    if(step!==wanted){
      wanted=step
      windowAt(wanted)
      if(wanted!==index)refine()
    }
  }
  return group
}

export function gorgeLighting({sun,rim,skyLight,scene},plan){
  const alpine=plan.material==='limestone',dry=plan.material==='sandstone'
  const range=32
  Object.assign(sun.shadow.camera,{left:-range,right:range,top:range,bottom:-range,near:.1,far:113})
  sun.shadow.camera.updateProjectionMatrix()
  sun.shadow.normalBias=.83*(2*range/sun.shadow.mapSize.x)
  sun.shadow.needsUpdate=true
  sun.target.position.set(0,2,-14)
  sun.position.set(dry?-13:alpine?-9:-11,alpine?61:dry?41:46,dry?-44:-36)
  sun.intensity=dry?4.05:4.54
  rim.visible=true;rim.position.set(5,8,7);rim.intensity=dry?.39:alpine?.44:.64
  skyLight.intensity=alpine?2.38:dry?1.98:2.23
  skyLight.color.set(alpine?0xd3e4fa:dry?0xe7eeff:0xdce9fb)
  skyLight.groundColor.set(dry?0xffaf7d:alpine?0xb6ccc5:0xbcc5a8)
  const sky=alpine?0xc3d6e0:dry?0xc1def3:0xc2d7d1
  scene.background.set(sky)
  scene.fog=new T.Fog(alpine?0x91abb3:dry?0xdeb08b:0x91a79b,dry?9.8:6.7,alpine?39.7:dry?46.3:37.5)
  // Below the skyline, the last distant bend dissolves into haze. Let
  // a narrow area above the rim return brighter light to the river.
  const air=vec3(...scene.fog.color.toArray())
  const direction=positionWorldDirection.normalize()
  const high=smoothstep(.04,.56,direction.y)
  const facing=direction.dot(vec3(-.27,.79,-.56)).clamp(0,1)
  const light=vec3(...scene.background.toArray()).mul(dry?1.47:1.04)
  const zenith=dry?vec3(.236,.502,.748):vec3(.37,.566,.682)
  const skylight=mix(light,zenith,smoothstep(.37,.984,direction.y))
  const halo=vec3(1,.82,.59).mul(facing.pow(19)).mul(dry?1.42:.59)
  scene.backgroundNode=mix(air,skylight.add(halo),high)
}

// First-person inspection rotates about the eye. Wheel travel, the slider
// and the guided walk all use the same path and never orbit through a wall.
export function walkControls({canvas,camera,controls,state,current,stop,invalidate,remember}){
  const input=document.querySelector('#distance'),next=document.querySelector('#gorge-stop')
  const nextStop=()=>stops.find(([at])=>at>state.walk+.35)??stops.at(-1)
  let yaw=0,pitch=0,drop=0,drag=null
  function place(pct,home=false){
    const data=current()
    if(!data?.walk)return
    if(home){yaw=0;pitch=home.pitch??0;drop=home.drop??0}
    state.walk=clamp(pct,0,100)
    input.value=state.walk
    const name=nextStop()[1]
    if(next.dataset.to!==name){
      next.dataset.to=name
      next.title='Next viewpoint · '+name
      next.setAttribute('aria-label','Go to '+name.toLowerCase()+' viewpoint')
    }
    input.setAttribute('aria-valuetext',Math.round(state.walk*.424)+' metres along the gorge')
    data.walk(state.walk,yaw,pitch,camera.position,controls.target)
    camera.position.y-=drop;controls.target.y-=drop
    camera.lookAt(controls.target)
    invalidate()
  }
  const active=()=>state.view==='gorge'&&current()?.walk
  input.oninput=()=>{stop();place(input.valueAsNumber)}
  input.onchange=remember
  next.onclick=()=>{stop();place(nextStop()[0],true);remember()}
  canvas.addEventListener('keydown',e=>{
    if(!active()||!e.shiftKey||e.altKey||e.ctrlKey||e.metaKey||!e.key.startsWith('Arrow'))return
    e.preventDefault()
    stop()
    if(e.key==='ArrowLeft'||e.key==='ArrowRight')yaw+=e.key==='ArrowLeft'?-.116:.116
    else pitch=clamp(pitch+(e.key==='ArrowUp'?.09:-.09),-1.23,1.13)
    place(state.walk)
  })
  canvas.addEventListener('pointerdown',e=>{
    if(!active()||!e.isPrimary)return
    stop();drag={id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch}
    canvas.setPointerCapture(e.pointerId)
  })
  canvas.addEventListener('pointermove',e=>{
    if(!active()||drag?.id!==e.pointerId)return
    yaw=drag.yaw+(e.clientX-drag.x)*.0043
    pitch=clamp(drag.pitch+(e.clientY-drag.y)*.0039,-1.23,1.13)
    place(state.walk)
  })
  canvas.addEventListener('lostpointercapture',()=>{drag=null})
  canvas.addEventListener('wheel',e=>{
    if(!active()||e.ctrlKey)return
    e.preventDefault();stop()
    place(state.walk+clamp(e.deltaY*(e.deltaMode===1?.37:.019),-5,5))
  },{passive:false})
  window.addEventListener('keydown',e=>{
    if(!active()||e.altKey||e.ctrlKey||e.metaKey||!['w','W','s','S'].includes(e.key)||
      e.target.closest('input,select,textarea,[contenteditable]')||document.querySelector(':popover-open'))return
    e.preventDefault();stop()
    place(state.walk+(e.key.toLowerCase()==='w'?1.1:-1.1))
  })
  return place
}
