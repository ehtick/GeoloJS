import assert from 'node:assert/strict'
import {test} from 'node:test'
import {gorge,createGorgeQuery} from '../src/index.js'

function fixture() {
  const positions=[],indices=[]
  const tri=(a,b,c)=>{
    const n=positions.length/3
    positions.push(...a,...b,...c);indices.push(n,n+1,n+2)
  }
  const horizontal=(y,up=true)=>{
    const a=[-1,y,-1],b=[-1,y,1],c=[1,y,-1]
    tri(a,up?b:c,up?c:b)
  }
  // The wall has a hidden cap following its visible overhang.
  horizontal(2,false)
  horizontal(3)
  horizontal(1)
  tri([3,0,-1],[3,2,-1],[3,0,1])
  const rock={positions:Float32Array.from(positions),indices:Uint16Array.from(indices),ranges:[
    {id:'left',start:0,count:6,visible:3},
    {id:'fall',start:6,count:3,visible:3},
    {id:'chock',start:9,count:3,visible:3}
  ]}
  const bed={positions:Float32Array.from([-2,0,-2,-2,0,2,2,0,-2]),indices:Uint16Array.from([0,1,2])}
  return {rock,bed}
}

test('nearest hits use visible surfaces, include undersides and identify full-buffer triangles',()=>{
  const query=createGorgeQuery(fixture())
  const hit=query.raycast([-.25,4,-.25],[0,-7,0])
  assert.deepEqual(hit,{distance:2,point:[-.25,2,-.25],normal:[0,-1,0],part:'left',triangle:0})
  const underside=query.raycast([-.25,1.5,-.25],[0,2,0])
  assert.equal(underside.part,'left')
  assert.equal(underside.distance,.5)
  assert.deepEqual(underside.normal,[0,-1,0])
  const fall=query.raycast([-.25,1.5,-.25],[0,-1,0])
  assert.equal(fall.part,'fall')
  assert.equal(fall.triangle,2)
  const chock=query.raycast([4,.3,-.5],[-10,0,0])
  assert.equal(chock.part,'chock')
  assert.equal(chock.triangle,3)
  assert.equal(chock.distance,1)
  assert.deepEqual(chock.normal,[1,0,0])
  const bed=query.raycast([-.25,.5,-.25],[0,-1,0])
  assert.equal(bed.part,'bed')
  assert.equal(bed.triangle,0)
  assert.equal(bed.distance,.5)
  assert.equal(query.raycast([-.25,4,-.25],[0,-1,0],1.99),null)
  assert.equal(query.raycast([-.25,4,-.25],[0,-1,0],2).distance,2)
  assert.equal(query.raycast([20,4,0],[0,-1,0]),null)
})

test('query validates inputs and ignores degenerate triangles',()=>{
  const section=fixture()
  assert.throws(()=>createGorgeQuery(null),RangeError)
  assert.throws(()=>createGorgeQuery({...section,rock:{...section.rock,ranges:[{id:'bad',start:1,count:3,visible:3}]}}),RangeError)
  assert.throws(()=>createGorgeQuery({...section,rock:{...section.rock,ranges:[{id:'bad',start:0,count:3,visible:6}]}}),RangeError)
  const query=createGorgeQuery(section)
  assert.throws(()=>query.raycast([0,0],[0,-1,0]),RangeError)
  assert.throws(()=>query.raycast([0,0,0],[0,0,0]),RangeError)
  assert.throws(()=>query.raycast([0,0,0],[0,NaN,0]),RangeError)
  assert.throws(()=>query.raycast([0,0,0],[0,-1,0],-1),RangeError)
  assert.throws(()=>query.raycast([0,0,0],[0,-1,0],NaN),RangeError)
  const degenerate={rock:{positions:[0,0,0],indices:[0,0,0],ranges:[{id:'x',start:0,count:3,visible:3}]},
    bed:{positions:[],indices:[]}}
  assert.equal(createGorgeQuery(degenerate).raycast([0,1,0],[0,-1,0]),null)
})

// Independent plane and barycentric calculation for a generated section.
function reference(section,o,d) {
  const norm=Math.hypot(...d),v=d.map(x=>x/norm)
  const sub=(a,b)=>a.map((x,k)=>x-b[k])
  const dot=(a,b)=>a.reduce((s,x,k)=>s+x*b[k],0)
  const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
  let best=Infinity
  for(const [mesh,start,count] of [
    ...section.rock.ranges.map(r=>[section.rock,r.start,r.visible]),[section.bed,0,section.bed.indices.length]
  ]) {
    const {positions:p,indices:i}=mesh
    const at=n=>Array.from(p.slice(3*i[n],3*i[n]+3))
    for(let k=start;k<start+count;k+=3) {
      const a=at(k),b=at(k+1),c=at(k+2),u=sub(b,a),w=sub(c,a),n=cross(u,w)
      const denominator=dot(n,v)
      if(Math.abs(denominator)<1e-14)continue
      const t=dot(n,sub(a,o))/denominator
      if(t<0||t>=best)continue
      const q=sub(o.map((x,j)=>x+t*v[j]),a)
      const uu=dot(u,u),ww=dot(w,w),uw=dot(u,w),qu=dot(q,u),qw=dot(q,w),det=uu*ww-uw*uw
      if(!det)continue
      const s=(ww*qu-uw*qw)/det,r=(uu*qw-uw*qu)/det
      if(s>=-1e-10&&r>=-1e-10&&s+r<=1+1e-10)best=t
    }
  }
  return best
}

test('generated bed, walls and debris agree with brute-force ray intersections',()=>{
  const section=gorge({lod:'far',scree:3,stations:[
    {id:'a',center:[0,0,6],width:6,left:8,right:7,fall:'left',chock:true},
    {id:'b',center:[0,0,0],width:6,left:8,right:7}
  ]}).sections[0]
  const query=createGorgeQuery(section)
  for(const [o,d] of [
    [[0,12,3],[0,-1,0]],[[1,8,2],[-1,-1,0]],[[-1,4,3],[-1,.1,0]],
    [[0,1,3],[0,1,0]],[[0,3,3],[1,.2,0]],[[0,3,3],[-1,.2,0]],
    [[0,4,9],[0,-.3,-1]],[[20,2,0],[0,1,0]]
  ]) {
    const expected=reference(section,o,d),hit=query.raycast(o,d)
    if(expected===Infinity)assert.equal(hit,null)
    else {
      assert.ok(hit)
      assert.ok(Math.abs(hit.distance-expected)<1e-7)
      assert.ok(Math.abs(Math.hypot(...hit.normal)-1)<1e-10)
      const mesh=hit.part==='bed'?section.bed:section.rock
      assert.ok(3*hit.triangle<mesh.indices.length)
    }
  }
})
