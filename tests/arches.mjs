import assert from 'node:assert/strict'
import {test} from 'node:test'
import {Vector3} from 'three'
import {cases,archTour,cabinetPlan} from '../demo/cabinet.js'
import {auditMesh,compile,formation,sampleMask} from '../src/index.js'

const forms=['gate','bridge','seaArch'],tiers=['near','mid','far']
const sub=(a,b)=>a.map((v,k)=>v-b[k])
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const dot=(a,b)=>a.reduce((s,v,k)=>s+v*b[k],0)
const point=(p,i)=>Array.from(p.subarray(3*i,3*i+3))

// Test a finite segment against both sides of the actual triangles.
function hits({positions:p,indices:i},start,end) {
  const d=sub(end,start),epsilon=1e-9
  const lo=start.map((v,k)=>Math.min(v,end[k])-epsilon),hi=start.map((v,k)=>Math.max(v,end[k])+epsilon)
  faces:for(let k=0;k<i.length;k+=3) {
    for(let j=0;j<3;j++){
      const x=p[3*i[k]+j],y=p[3*i[k+1]+j],z=p[3*i[k+2]+j]
      if(Math.min(x,y,z)>hi[j]||Math.max(x,y,z)<lo[j])continue faces
    }
    const a=point(p,i[k]),b=point(p,i[k+1]),c=point(p,i[k+2])
    const e1=sub(b,a),e2=sub(c,a),h=cross(d,e2),det=dot(e1,h)
    if(Math.abs(det)<epsilon)continue
    const s=sub(start,a),u=dot(s,h)/det
    if(u< -epsilon||u>1+epsilon)continue
    const q=cross(s,e1),v=dot(d,q)/det,t=dot(e2,q)/det
    if(v>=-epsilon&&u+v<=1+epsilon&&t>=-epsilon&&t<=1+epsilon)return true
  }
  return false
}

function oneSolid(shape) {
  const {positions:p,indices:i}=shape,a=auditMesh(p,i)
  assert.equal(a.boundaryEdges,0)
  assert.equal(a.degenerateTriangles,0)
  assert.equal(a.windingConflicts,0)
  assert.ok(a.signedVolume>0)
  // A single connected mesh, with the topology of a solid arch.
  const parent=Int32Array.from({length:p.length/3},(_,k)=>k)
  function root(k){while(parent[k]!==k){parent[k]=parent[parent[k]];k=parent[k]}return k}
  for(let k=0;k<i.length;k+=3){parent[root(i[k+1])]=root(i[k]);parent[root(i[k+2])]=root(i[k])}
  assert.equal(new Set(Array.from(i,root)).size,1)
}

test('arches have a grounded pair of feet, an overhead span and a clear passage',()=>{
  for(const form of forms)for(const seed of [42,73])for(const lod of tiers) {
    const shape=formation({kind:'arch',form,seed,lod})
    const label=`${form} ${seed} ${lod}`,{min,max}=shape.bounds
    oneSolid(shape)
    assert.ok(max[0]-min[0]>=8&&max[1]>=5,label+' dimensions')
    assert.ok(min[1]<0,label+' buried root')
    const front=min[2]-1,back=max[2]+1
    for(const x of [-.25,0,.25])for(const y of [.1,1,1.95])
      assert.equal(hits(shape,[x,y,front],[x,y,back]),false,label+' passage')
    assert.ok(hits(shape,[0,1.95,0],[0,max[1]+1,0]),label+' soffit')
    for(const sign of [-1,1]) {
      const x=sign*(max[0]-min[0])*.35
      for(const y of [-.05,.15])assert.ok(hits(shape,[x,y,front],[x,y,back]),label+' foot')
    }
  }
})

test('arch controls and tier changes are deterministic',()=>{
  for(const form of forms) {
    const make=options=>formation({kind:'arch',form,seed:937,lod:'far',...options})
    const base=make(),near=make({lod:'near'})
    assert.deepEqual(base.positions,make().positions)
    assert.notDeepEqual(base.positions,make({seed:938}).positions)
    assert.notDeepEqual(make({erosion:0}).positions,make({erosion:1}).positions)
    for(const erosion of [-.01,1.01,NaN])assert.throws(()=>make({erosion}),RangeError)
    assert.deepEqual(near.positions,make({lod:'near'}).positions)
    // Coarser meshes retain a strict subset of the fine samples.
    const vertices=p=>new Set(Array.from({length:p.length/3},(_,k)=>point(p,k).join(',')))
    let fine=vertices(near.positions)
    for(const lod of ['mid','far']) {
      const shape=make({lod})
      const coarse=vertices(shape.positions)
      for(const v of coarse)assert.ok(fine.has(v),form+' '+lod+' moved '+v)
      fine=coarse
      assert.equal(shape.triangles,lod==='far'?1584:6240)
      assert.deepEqual(shape.bounds,near.bounds)
      const peak=shape=>point(shape.positions,(shape.positions.findIndex((v,i)=>i%3===1&&v===shape.bounds.max[1])-1)/3)
      assert.deepEqual(peak(shape),peak(near))
      assert.deepEqual(shape.peak,peak(shape))
    }
  }
})

test('the eye path crosses the opening and clears both buttresses',()=>{
  for(const form of forms) {
    const view=cases.arch.forms[form]
    const path=archTour(form,new Vector3(...view.eye),new Vector3(...view.aim))
    const rock=formation({kind:'arch',form,id:form,lod:'near',erosion:0})
    let last=path.eye.getPoint(0)
    for(let i=1;i<=60;i++){
      const point=path.eye.getPoint(i/60)
      assert.ok(point.y>.7)
      assert.ok(point.distanceTo(path.aim.getPoint(i/60))>1.3)
      assert.ok(!hits(rock,last.toArray(),point.toArray()),form+' obstructed camera')
      last=point
    }
    assert.ok(path.eye.getPoint(.34).z<0)
    assert.ok(path.eye.getPoint(0).distanceTo(last)<1e-6)
  }
})

test('the fallen plates touch both the supporting block and the terrain',()=>{
  for(const variant of forms)for(const lod of tiers){
    const plan=cabinetPlan({kind:'arch',variant,lod,seed:42,process:.55})
    const pieces=plan.pieces.filter(p=>/^(heel|plate)-/.test(p.id))
    const {objects}=compile({pieces,lod,seed:plan.seed,terrain:plan.terrain})
    for(const sign of [-1,1]){
      const slab=objects.find(p=>p.id==='plate-'+sign)
      assert.deepEqual(new Set(slab.supports.map(s=>s.base)),new Set([null,'heel-'+sign]),variant+' '+lod)
    }
  }
})

// Distance from a swept player centreline to a convex collider footprint.
const orient=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])
function pointSegment(p,a,b) {
  const x=b[0]-a[0],z=b[1]-a[1],d=x*x+z*z
  const t=d?Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*z)/d)):0
  return Math.hypot(p[0]-a[0]-t*x,p[1]-a[1]-t*z)
}
function segmentPolygon(a,b,poly) {
  let distance=Infinity,positive=false,negative=false
  for(let k=0;k<poly.length;k++) {
    const p=poly[k],q=poly[(k+1)%poly.length],side=orient(p,q,a)
    positive||=side>1e-9;negative||=side< -1e-9
    if(orient(a,b,p)*orient(a,b,q)<0&&orient(p,q,a)*orient(p,q,b)<0)return 0
    distance=Math.min(distance,pointSegment(a,p,q),pointSegment(b,p,q),pointSegment(p,a,b),pointSegment(q,a,b))
  }
  return positive&&negative?distance:0
}

test('world-space arch colliders preserve a player-sized passage through tier swaps',()=>{
  for(const form of forms)for(const yaw of [0,.83]) {
    const spec={id:'door',kind:'arch',form,x:12,z:-8,yaw,erosion:.8,mask:true}
    const world=([x,z])=>[spec.x+Math.cos(yaw)*x-Math.sin(yaw)*z,spec.z+Math.sin(yaw)*x+Math.cos(yaw)*z]
    let summit
    for(const lod of ['far','mid','near','far']) {
      const {objects:[rock]}=compile({lod,seed:73,formations:[spec]})
      summit??=rock.peak
      assert.deepEqual(rock.peak,summit)
      assert.equal(rock.peak[1],rock.top)
      assert.equal(rock.colliders.length,16)
      assert.equal(rock.contactFootprints.length,2)
      const floor=sampleMask(rock.mask,spec.x,spec.z)
      assert.deepEqual(floor,{depression:0,gravel:0},'the opening should leave the ground alone')
      for(const poly of rock.contactFootprints){
        const [x,z]=poly.reduce(([u,v],[x,z])=>[u+x/poly.length,v+z/poly.length],[0,0])
        assert.ok(sampleMask(rock.mask,x,z).depression>0,form+' missing root depression')
      }
      const shape=formation({kind:'arch',form,seed:73,id:'door',lod,erosion:.8})
      const a=world([0,shape.bounds.min[2]-1]),b=world([0,shape.bounds.max[2]+1])
      for(const c of rock.colliders) {
        assert.ok(c.top>c.bottom&&c.footprint.length>=3,form+' invalid collider')
        if(c.top<=0||c.bottom>=1.95)continue
        assert.ok(segmentPolygon(a,b,c.footprint)>=.3-1e-6,`${form} ${lod} collider blocks player`)
      }
    }
  }
})
