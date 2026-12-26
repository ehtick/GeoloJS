import assert from 'node:assert/strict'
import {test} from 'node:test'
import {auditMesh,cliffLine} from '../src/index.js'

const stations=(zs=[0,0,.4,1])=>zs.map((z,i)=>({
  id:'s'+i,toe:[1.2*i,.03*i,z],crest:[1.2*i,2+.03*i,z-.7]
}))
const make=options=>({id:'bank',axis:[1,0],stations:stations(),lod:'far',...options})
const near=(a,b,tolerance=2e-6)=>assert.ok(Math.abs(a-b)<=tolerance,`${a} != ${b}`)

function closed(line) {
  const {positions:p,indices:i,normals,colors,masks}=line
  assert.equal(p.length%3,0)
  assert.equal(normals.length,p.length)
  assert.equal(colors.length,p.length)
  assert.equal(masks.length,p.length/3*4)
  assert.equal(i.length,line.triangles*3)
  for(const a of [p,normals,colors])assert.ok(a.every(Number.isFinite))
  assert.ok(i.every(v=>v<p.length/3))
  for(let j=0;j<normals.length;j+=3)near(Math.hypot(...normals.subarray(j,j+3)),1)
  const audit=auditMesh(p,i)
  assert.equal(audit.boundaryEdges,0)
  assert.equal(audit.degenerateTriangles,0)
  assert.equal(audit.windingConflicts,0)
  assert.ok(audit.signedVolume>0,`signed volume ${audit.signedVolume}`)
}

function columnCount(line) {
  const last=line.sections.at(-1)
  return last.first+last.steps+1
}

function anchors(line,points) {
  for(const [i,s] of points.entries()) {
    const column=i===points.length-1?columnCount(line)-1:line.sections[i].first
    for(let k=0;k<3;k++) {
      near(line.toe[3*column+k],s.toe[k])
      near(line.crest[3*column+k],s.crest[k])
      near(line.positions[3*column*(line.rows+1)+k],s.toe[k])
      near(line.positions[3*(column*(line.rows+1)+line.rows)+k],s.crest[k])
    }
  }
}

test('cliff lines are deterministic closed solids with finite attributes',()=>{
  for(const kind of ['loess','chalk','sandstone','slate']) {
    const options=make({kind,waterLevel:.25})
    const line=cliffLine(options)
    assert.deepEqual(line,cliffLine(options))
    assert.notDeepEqual(line.positions,cliffLine({...options,seed:13}).positions)
    closed(line)
    anchors(line,options.stations)
    assert.equal(line.toe.length,3*columnCount(line))
    assert.equal(line.crest.length,line.toe.length)
    assert.equal(line.bend.length,columnCount(line))
  }
})

test('tiers share the same face samples at matching coordinates',()=>{
  const options=make()
  const tiers=['far','mid','near'].map(lod=>cliffLine({...options,lod}))
  for(let t=1;t<tiers.length;t++) {
    const coarse=tiers[t-1],fine=tiers[t],ratio=fine.rows/coarse.rows
    assert.equal(ratio,2)
    assert.ok(fine.triangles>coarse.triangles)
    for(const [i,s] of coarse.sections.entries()) {
      const f=fine.sections[i]
      assert.equal(f.id,s.id)
      assert.equal(f.steps,s.steps*ratio)
      for(let x=0;x<=s.steps;x++)for(let y=0;y<=coarse.rows;y++)for(let k=0;k<3;k++) {
        const a=3*((s.first+x)*(coarse.rows+1)+y)+k
        const b=3*((f.first+x*ratio)*(fine.rows+1)+y*ratio)+k
        near(coarse.positions[a],fine.positions[b])
      }
    }
  }
})

test('material masks encode moisture and cover per vertex',()=>{
  const dry=cliffLine(make()),wet=cliffLine(make({waterLevel:.3}))
  const channel=(line,k)=>Array.from(line.masks).filter((_,i)=>i%4===k)
  assert.ok(channel(dry,1).every(v=>v===0))
  assert.ok(channel(wet,1).some(v=>v>0))
  assert.ok(channel(wet,0).some(v=>v>0))
  assert.ok(channel(wet,2).some(v=>v>0))
  assert.ok(channel(wet,3).some(v=>v>0))
  assert.notDeepEqual(dry.colors,wet.colors)
})

test('bend sign follows curvature toward the exposed side',()=>{
  const positive=cliffLine(make({stations:stations([0,0,.5,1.3])}))
  const negative=cliffLine(make({stations:stations([0,0,-.5,-1.3])}))
  assert.ok(positive.bend.every(v=>v>=-1e-6))
  assert.ok(positive.bend.some(v=>v>1e-4))
  assert.ok(negative.bend.every(v=>v<=1e-6))
  assert.ok(negative.bend.some(v=>v< -1e-4))
})

test('cache updates only affected intervals and removes stale ones',()=>{
  const points=stations([0,0,.1,.3,.4,.5,.5]),cache=new Map()
  const options=make({stations:points})
  const first=cliffLine(options,cache)
  assert.deepEqual(first.changed,['s0','s1','s2','s3','s4','s5'])
  assert.deepEqual(first.removed,[])
  const cached=new Map(cache)
  assert.deepEqual(cliffLine(options,cache).changed,[])
  const edited=structuredClone(points)
  edited[3].toe[2]+=.2;edited[3].crest[2]+=.2
  const update=cliffLine({...options,stations:edited},cache)
  assert.deepEqual(update.changed,['s1','s2','s3','s4'])
  assert.equal(cache.get('s0'),cached.get('s0'))
  assert.equal(cache.get('s5'),cached.get('s5'))
  assert.deepEqual(update.positions,cliffLine({...options,stations:edited}).positions)
  const removed=cliffLine({...options,stations:edited.filter(p=>p.id!=='s3')},cache)
  assert.deepEqual(removed.removed,['s3'])
  assert.deepEqual(removed.changed,['s1','s2','s4'])
  assert.ok(!cache.has('s3'))
  assert.deepEqual(cliffLine({...options,stations:edited.filter(p=>p.id!=='s3')}).positions,removed.positions)
})

test('failed builds leave the existing cache unchanged',()=>{
  const options=make(),cache=new Map()
  cliffLine(options,cache)
  const before=new Map(cache),bad=structuredClone(options.stations)
  bad.at(-1).toe[0]=2000;bad.at(-1).crest[0]=2000
  assert.throws(()=>cliffLine({...options,stations:bad,lod:'near'},cache),RangeError)
  assert.deepEqual([...cache.keys()],[...before.keys()])
  for(const [key,value] of before)assert.equal(cache.get(key),value)
  assert.deepEqual(cliffLine(options,cache).changed,[])
})

test('rotated and translated local lines retain anchors and orientation',()=>{
  for(const angle of [.27,1.7,-2.4]) {
    const c=Math.cos(angle),s=Math.sin(angle)
    const rotate=([x,y,z])=>[12+c*x-s*z,y+3,-8+s*x+c*z]
    const points=stations().map(p=>({...p,toe:rotate(p.toe),crest:rotate(p.crest)}))
    const line=cliffLine(make({axis:[c,s],stations:points}))
    closed(line)
    anchors(line,points)
  }
  const offset=stations([0,.31,.05,1.42])
  const bent=cliffLine({stations:offset,lod:'far'})
  assert.deepEqual(bent,cliffLine({stations:offset,axis:[1,0],lod:'far'}))
  const vertical=offset.map(p=>({...p,crest:[p.toe[0],2,p.toe[2]]}))
  closed(cliffLine({stations:vertical,lod:'far'}))
  const straight=stations([0,0])
  closed(cliffLine({stations:straight,lod:'far'}))
})

test('invalid options and malformed stations fail early',()=>{
  const base=stations()
  assert.throws(()=>cliffLine(null),RangeError)
  assert.throws(()=>cliffLine(make(),{}),RangeError)
  for(const options of [
    {stations:[]},{stations:null},{stations:[base[0]]},{stations:[base[0],base[0]]},
    {stations:[base[1],base[0]]},{stations:[{...base[0],id:''},base[1]]},
    {stations:[{...base[0],toe:[0,NaN,0]},base[1]]},
    {stations:[{...base[0],crest:[.1,2,-.7]},base[1]]},
    {stations:[{...base[0],crest:[0,.1,-.7]},base[1]]},
    {axis:null},{axis:[0,0]},{axis:[NaN,0]},{kind:['loess']},{kind:'granite'},{lod:'ultra'},
    {seed:NaN},{depth:0},{depth:Infinity},{erosion:-1},{erosion:2},{waterLevel:Infinity},{id:''}
  ])assert.throws(()=>cliffLine(make(options)),RangeError,JSON.stringify(options))
})
