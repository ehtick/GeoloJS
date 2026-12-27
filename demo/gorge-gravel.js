import * as T from 'three/webgpu'
import {heightAt,stream,piece,lithologies} from '../src/index.js'

// A broken rim leaves pockets above the bank. Choose separated points
// along the underside, using the real bed triangles to size the trapped
// fragments. Reuse part of the existing gravel batch.
function pockets(rock,bed,landing){
  const r=rock.ranges.find(r=>r.id==='fall')
  const {min,max}=landing.collision,p=rock.positions,samples=[],spots=[]
  const x=(min[0]+max[0])*.5,z=(min[2]+max[2])*.5
  for(let i=r.vertex+r.vertices/2;i<r.vertex+r.vertices;i++){
    const u=p[3*i],v=p[3*i+2],h=p[3*i+1]-heightAt(bed,u,v)
    const d=Math.hypot(u-x,v-z)
    if(h>.079&&d>.58)samples.push({x:u,z:v,h,dx:(u-x)/d,dz:(v-z)/d})
  }
  for(const s of samples.sort((a,b)=>b.h-a.h)){
    if(spots.every(t=>Math.hypot(t.x-s.x,t.z-s.z)>.51))spots.push(s)
    if(spots.length===3)break
  }
  return spots
}

// A small top-down contact field shared by deposits and bed shading. Keep
// the millimetre grains in the tile. The scattered chips sit on real facets.
export function bars(sections,{seed,material,lod},grade,mat,roots=[]) {
  const dry=material==='sandstone',limestone=material==='limestone'
  const stamp=document.createElement('canvas'),out=document.createElement('canvas')
  out.width=stamp.width=512;out.height=stamp.height=2048
  const ink=stamp.getContext('2d'),shadow=out.getContext('2d')
  ink.setTransform(512/24,0,0,2048/80,256,2048*56/80)
  const p=[],indices=[],rgb=[],cuts=[0]
  const templates=Array.from({length:12},(_,k)=>piece({seed,id:'bar/'+k,rock:material,lod:'far',
    kind:k<4?'talus':'pebble',size:[1,.62,1],transport:.65}))
  const ground=lithologies[material].color
  const count=({near:11,mid:7,far:3})[lod]
  // Below a hand span, use two broken ridges and a buried, seven-point
  // skirt. Larger pieces retain the same cut templates as the headless kit.
  const cap={positions:[-.45,-.08,-.28,-.05,-.13,-.46,.38,-.11,-.29,.49,-.07,.15,.19,-.12,.47,-.28,-.09,.39,
    -.52,-.088,.08,-.22,.19,-.06,.17,.236,.07],indices:[0,7,1,1,7,8,1,8,2,2,8,3,3,8,4,4,8,5,5,8,7,5,7,6,6,7,0]}
  function footprint(obj){
    ink.beginPath()
    for(const [x,z] of obj.footprint)ink.lineTo(x,z)
    ink.closePath();ink.fill()
  }
  // Red stores the exposed bed, green the exact same bed after impact.
  // Both share the same blur, texture fetch and mip chain during playback.
  ink.fillStyle='#f00'
  ink.globalAlpha=.89
  for(const {placements} of sections)for(const obj of placements)if(obj.id==='fall')footprint(obj)
  ink.fillStyle='#000'
  ink.globalAlpha=.68
  for(const [x,z,r] of roots){
    ink.beginPath();ink.ellipse(x,z,r,.79*r,0,0,2*Math.PI);ink.fill()
  }
  for(const {id,line,bed,rock,placements} of sections){
    // Occlusion beneath the overhang is projected from the actual toe.
    ink.globalAlpha=.83
    for(const range of rock.ranges.slice(0,2))for(let i=range.start;i<range.start+range.front;i+=3){
      const p=rock.positions,j=3*rock.indices[i],k=3*rock.indices[i+1],l=3*rock.indices[i+2]
      if(p[j+1]-grade*(p[j+2]-2)>1.42)continue
      ink.beginPath()
      ink.moveTo(p[j],p[j+2]);ink.lineTo(p[k],p[k+2]);ink.lineTo(p[l],p[l+2])
      ink.fill()
    }
    ink.globalAlpha=1
    for(const obj of placements){
      if(obj.id!=='fall'&&obj.supports.some(v=>v.base===null))footprint(obj)
    }
    const clusters=stream(seed,id,'bars')
    const landing=placements.find(s=>s.id==='fall')
    const traps=landing?pockets(rock,bed,landing):[]
    const catches=placements.filter(p=>p.id.startsWith('scree/')&&(dry||p.top-grade*(p.supports[0].z-2)>-.06))
    for(let i=0;i<8;i++) {
      const row=Math.floor(clusters()*(line.length/4))
      const [x0,,z0,radius]=line.subarray(4*row,4*row+4)
      const side=clusters()>.5?-1:1,fall=i<(dry?2:1)&&landing
      const foot=(fall||i<4&&catches[i])?.supports?.[0]
      const X=foot?foot.x:x0+radius*side*(limestone?.42+.61*clusters():.65+1.1*clusters())
      const Z=foot?foot.z:z0
      const random=stream(seed,id+'/'+i,'gravel')
      for(let j=0;j<count;j++) {
        const angle=random()*Math.PI*2,len=(fall?1.47:foot?.71:.65)*Math.sqrt(random())
        let x=X+len*Math.cos(angle),z=Z+len*Math.sin(angle)-.27*len
        if(fall){
          // Chips scatter from the outer edge, not the buried centre of
          // mass. A graze on the bank leaves a short fan at the impact.
          const f=fall.footprint,at=(j+random()*.83)*f.length/count
          const a=f[Math.floor(at)],b=f[(Math.floor(at)+1)%f.length],t=at%1
          const dx=b[0]-a[0],dz=b[1]-a[1],d=(.029+.239*random()**1.7)/Math.max(.0001,Math.hypot(dx,dz))
          const outside=dz*(a[0]-X)-dx*(a[1]-Z)<0?-d:d
          x=a[0]+t*dx+dz*outside
          z=a[1]+t*dz-dx*outside
        }
        const trap=i===0&&traps[j]
        if(trap){
          const d=.021+.16*trap.h
          x=trap.x+d*trap.dx
          z=trap.z+d*trap.dz
        }else if(i===0&&traps.length&&j<7){
          // Smaller splinters spread off the exposed side of a pocket.
          const rim=traps[j%traps.length]
          const fan=.31+.23*rim.h+.112*len,drift=.31*Math.sin(angle)
          x=rim.x+fan*rim.dx-drift*rim.dz
          z=rim.z+fan*rim.dz+drift*rim.dx
        }
        const y=heightAt(bed,x,z)
        if(!Number.isFinite(y))continue
        const rise=y-grade*(z-2),wet=!dry&&rise<.057
        const scale=Math.min(.38,(.053+.162*random()**2)*(fall?1.67:1.04)*(j===0?2.08:1))
        const length=trap?Math.min(.57,.214+trap.h*1.14+.23*scale):scale
        const width=length*(trap?.62+.27*random():.42+.47*random())
        let height=length*(.38+random()*.53)*(limestone?1.16:1)
        const shape=templates[Math.floor((fall||dry?0:4)+random()*(fall||dry?5:8))]
        const base=length<(fall?.27:.23)?cap:shape
        if(trap){
          let top=.1
          for(let k=1;k<base.positions.length;k+=3)top=Math.max(top,base.positions[k]-.022)
          height=Math.min(length*1.37,.78*trap.h/top)
        }
        const a=random()*6.28,cos=Math.cos(a),sin=Math.sin(a)
        const tint=(.43+random()*.74)*(wet?.91:.94)
        const offset=p.length/3,src=base.positions
        for(let k=0;k<src.length;k+=3) {
          const u=src[k]*length,v=src[k+2]*width
          const X=x+cos*u-sin*v,Z=z+sin*u+cos*v
          const at=heightAt(bed,X,Z),baseY=Number.isFinite(at)?at:y
          const up=src[k+1]
          p.push(X,baseY+(up*(base===cap?1.23:1)-.022)*height,Z)
          // The outward face sees daylight. The buried end catches the
          // shadow of the ledge above, even with cached directional light.
          const exposure=trap?Math.max(.13,.21+1.35*((X-x)*trap.dx+(Z-z)*trap.dz)):fall?.82:1
          const light=tint*Math.max(.21,.71+1.64*up)*exposure
          for(const channel of ground)rgb.push(light*channel)
        }
        for(const v of base.indices)indices.push(offset+v)
        ink.beginPath();ink.ellipse(x+.09*height,z+.134*height,.676*length,.664*width,a,0,2*Math.PI);ink.fill()
      }
    }
    cuts.push(indices.length)
  }
  shadow.fillStyle='#ff0';shadow.fillRect(0,0,512,2048)
  for(const [opacity,radius] of [[.5,6.1],[.85,1.35]]){
    shadow.globalAlpha=opacity;shadow.filter='blur('+radius+'px)'
    shadow.drawImage(stamp,0,0)
  }
  if(!dry)waterline(sections,grade,stamp,ink,shadow)
  const ao=new T.CanvasTexture(out)
  ao.flipY=false
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(p,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  geo.setIndex(indices);geo.computeVertexNormals()
  // Use the host rock's projection even at the water's edge. A gravel bar
  // exposed by an oblique view must not turn into plain grey primitives.
  const countVertices=p.length/3,water=new Float32Array(countVertices)
  for(let i=0;i<countVertices;i++)water[i]=p[3*i+1]-grade*(p[3*i+2]-2)
  geo.setAttribute('waterDistance',new T.BufferAttribute(water,1))
  geo.setAttribute('rockPosition',new T.BufferAttribute(geo.getAttribute('position').array,3))
  geo.setAttribute('gorgeMask',new T.BufferAttribute(new Uint8Array(4*countVertices),4,true))
  geo.setAttribute('rockExposure',new T.BufferAttribute(new Float32Array(countVertices).fill(.77),1))
  geo.setAttribute('visibility',new T.BufferAttribute(new Float32Array(countVertices).fill(.89),1))
  const chips=new T.Mesh(geo,mat)
  chips.userData.shared=true
  chips.userData.cuts=cuts
  chips.name='Gravel bars';chips.layers.set(1);chips.receiveShadow=chips.castShadow=true
  return {ao,chips}
}

// Add only the blue channel to the contact texture. The body of a
// submerged boulder can occlude the bottom without ever breaking the
// surface. Trace the triangle/plane cuts once instead of shading all
// dark areas of the stream as foam.
function waterline(sections,grade,stamp,ink,out) {
  ink.clearRect(-12,-56,24,80)
  ink.lineCap='round'
  ink.strokeStyle='#00f'
  for(const {rock} of sections){
    const {indices:I,positions:p}=rock
    const height=k=>p[k+1]-grade*(p[k+2]-2)
    const cut=(a,b,u,v,first)=>{
      const t=u/(u-v)
      const x=p[a]+t*(p[b]-p[a]),z=p[a+2]+t*(p[b+2]-p[a+2])
      if(first)ink.moveTo(x,z)
      else ink.lineTo(x,z)
    }
    for(const {id,start,front} of rock.ranges){
      const wall=id==='left'||id==='right'
      ink.beginPath()
      for(let j=start;j<start+front;j+=3){
        const a=3*I[j],b=3*I[j+1],c=3*I[j+2]
        const x=height(a),y=height(b),z=height(c)
        const A=x>=0,B=y>=0,C=z>=0
        if(A===B&&B===C)continue
        if(wall){
          // Only the up-current shoulder of a projecting wall makes
          // a standing wave. A smooth bank is allowed to stay still.
          const n=rock.normals
          if(n[a+2]+n[b+2]+n[c+2]<.85)continue
        }
        if(A!==B)cut(a,b,x,y,true)
        if(B!==C)cut(b,c,y,z,A===B)
        if(C!==A)cut(c,a,z,x,false)
      }
      ink.lineWidth=wall?.129:.218
      ink.globalAlpha=wall?.58:1
      ink.stroke()
    }
  }
  out.globalCompositeOperation='lighter'
  for(const [opacity,radius] of [[.62,3.8],[.87,1.02]]){
    out.globalAlpha=opacity;out.filter='blur('+radius+'px)'
    out.drawImage(stamp,0,0)
  }
}
