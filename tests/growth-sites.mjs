import assert from 'node:assert/strict'
import {test} from 'node:test'
import {growthSites} from '../src/growth-sites.js'

const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`)
const plane=(indices=[0,2,1,0,3,2])=>({
  positions:new Float64Array([0,0,0, 2,.4,0, 2,.6,2, 0,.2,2]),
  indices:new Uint16Array(indices),
  masks:new Uint8Array([0,0,255,255, 255,0,255,255, 255,0,255,255, 0,0,255,255])
})

test('sites lie on the surface with normalized geometric normals and interpolated masks',()=>{
  const sites=growthSites(plane(),{spacing:.25})
  assert.ok(sites.length>30)
  assert.equal(new Set(sites.map(s=>s.key)).size,sites.length)
  for(const s of sites) {
    near(s.y,.2*s.x+.1*s.z)
    near(Math.hypot(...s.normal),1)
    near(s.normal[1],1/Math.sqrt(1.05))
    near(s.soil,s.x/2)
    near(s.wet,0);near(s.fracture,1);near(s.cover,1)
  }
})

test('placement is deterministic and independent of planar triangulation',()=>{
  const options={seed:731,spacing:.23}
  const a=growthSites(plane(),options),b=growthSites(plane([0,3,1,1,3,2]),options)
  assert.deepEqual(a,growthSites(plane(),options))
  assert.notDeepEqual(a,growthSites(plane(),{...options,seed:732}))
  assert.equal(a.length,b.length)
  for(let i=0;i<a.length;i++) {
    assert.equal(a[i].key,b[i].key)
    near(a[i].x,b[i].x);near(a[i].y,b[i].y);near(a[i].z,b[i].z)
    near(a[i].soil,b[i].soil)
  }
})

test('highest eligible face wins and triangle selection is respected',()=>{
  const lower=plane(),positions=[...lower.positions,...lower.positions]
  for(let i=13;i<positions.length;i+=3)positions[i]+=2
  const shape={positions,indices:[...lower.indices,...Array.from(lower.indices,v=>v+4)]}
  const all=growthSites(shape,{spacing:.3}),bottom=growthSites(shape,{spacing:.3,triangles:[0,1]})
  assert.equal(all.length,bottom.length)
  for(let i=0;i<all.length;i++) {near(all[i].y,bottom[i].y+2);near(all[i].soil,0)}
  assert.deepEqual(growthSites(shape,{triangles:[]}),[])
  assert.deepEqual(growthSites(shape,{spacing:.3,triangles:new Uint32Array([1,0])}),bottom)
  assert.notDeepEqual(growthSites(shape,{spacing:.3,seed:42+2**32}),all)
})

test('water, height, slope and winding filter the real surface',()=>{
  const shape=plane(),all=growthSites(shape,{spacing:.2})
  const dry=growthSites(shape,{spacing:.2,waterLevel:.3})
  assert.ok(dry.length>0&&dry.length<all.length)
  assert.ok(dry.every(s=>s.y>=.3))
  assert.deepEqual(dry,all.filter(s=>s.y>=.3))
  assert.deepEqual(growthSites(shape,{minUp:1}),[])
  assert.deepEqual(growthSites(shape,{maxY:-1}),[])
  assert.deepEqual(growthSites(plane([1,2,0,2,3,0])),[])
})

test('invalid inputs and excessive sampling are rejected',()=>{
  for(const options of [{spacing:0},{spacing:Infinity},{spacing:1e-8},{minUp:2},{minY:3,maxY:1},
    {waterLevel:NaN},{triangles:new DataView(new ArrayBuffer(8))},{triangles:[99]},{triangles:[.5]},{seed:NaN}])
    assert.throws(()=>growthSites(plane(),options),RangeError)
  assert.throws(()=>growthSites({positions:[0,0,0],indices:[0,1,0]}),RangeError)
  assert.throws(()=>growthSites({...plane(),masks:new Uint8Array(2)}),RangeError)
  assert.throws(()=>growthSites({...plane(),positions:[NaN,...plane().positions.slice(1)]}),RangeError)
})
