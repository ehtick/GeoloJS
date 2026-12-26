import {test} from 'node:test'
import assert from 'node:assert/strict'
import {examples,exampleIndex,selection,highlightCount} from '../demo/examples.js'
import {bankPlan} from '../demo/banks.js'
import {readStudy,studyURL} from '../demo/study-url.js'

const base='https://example.org/GeoloJS/?gl&qa&lod=mid#rocks'
const read=query=>readStudy(new URLSearchParams(query))

test('Existing scene links still choose the suggested rock and formation',()=>{
  assert.equal(read('').view,'cabinet')
  assert.equal(read('rock=granite').view,'outcrop')
  assert.equal(read('form=alcove').rock,'gohrisch')
  assert.equal(read('surface=gneiss').rock,'granite')
  assert.equal(read('surface=gneiss&rock=sandstone').rock,'sandstone')
  assert.equal(read('kind=arch').variant,'gate')
  assert.equal(read('kind=concretion').variant,'split')
  assert.equal(read('kind=hoodoo&variant=lump').variant,'spires')
  assert.equal(read('kind=constructor&seed=Infinity').seed,42)
})

test('Sharing restores choices under a project path and preserves unrelated flags',()=>{
  for(const query of [
    'kind=basalt&variant=causeway&process=0&seed=0',
    'kind=arch&variant=seaArch&process=.89&seed=1&lod=mid',
    'bank=chalk&erosion=10&water=90&edits=1.-135.42_5.50.-180&trees=on',
    'preset=riverTerrace&profile=full&lod=mid',
    'view=soil&bank=slate&trees=off&edits=2.0.10',
    'kind=concretion&variant=trovant&process=1&lod=far',
    'view=stones&surface=gneiss&rock=sandstone&seed=885',
    'view=field&rock=limestone&slope=reverse&seed=-2',
    'view=cut&form=wall&pull=0&surface=marble&rock=sandstone',
    'view=outcrop&rock=gohrisch&form=alcove&environment=woodland&profile=full',
    'view=cabinet&surface=gneiss&kind=tufa&variant=pillar&process=0.35'
  ]) {
    const expected=read(query)
    const link=studyURL(base,expected)
    assert.equal(link.pathname,'/GeoloJS/')
    assert.equal(link.hash,'#rocks')
    assert.ok(link.searchParams.has('gl')&&link.searchParams.has('qa'))
    assert.deepEqual(readStudy(link.searchParams),expected)
    assert.equal(studyURL(link.href,expected).href,link.href)
  }
})

test('The gallery cycles every real example once, preserving seed and quality across links',()=>{
  let state=read('seed=874&lod=mid')
  const ids=new Set()
  assert.ok(highlightCount>1&&highlightCount<examples.length)
  for(const [i,example] of examples.entries()){
    assert.ok(example.title&&example.group)
    ids.add(example.key)
    Object.assign(state,selection(example,state))
    state=readStudy(studyURL(base,state).searchParams)
    assert.equal(exampleIndex(state),i,example.key)
    assert.equal(state.seed,874)
    assert.equal(state.lod,'mid')
  }
  assert.equal(ids.size,examples.length)
  assert.equal(exampleIndex({...state,...selection(examples[0],state)}),0)
})

test('Station links use centimetres, preserve untouched anchors and ignore out-of-range edits',()=>{
  const edited=read('bank=loess&edits=2.15.-25_1.151.30_2.40.-50_3.0.0_4.0.-181_0.0.1_8.1.1')
  assert.equal(edited.view,'bank')
  assert.equal(edited.edits,'2.40.-50')
  const a=bankPlan(read('bank=loess')),b=bankPlan(edited)
  for(let i=0;i<a.stations.length;i++){
    const p=a.stations[i],q=b.stations[i]
    if(i!==2){assert.deepEqual(p,q);continue}
    assert.deepEqual(q.toe,[p.toe[0],p.toe[1],p.toe[2]-.5])
    assert.ok(Math.abs((q.crest[1]-p.crest[1])-.4)<1e-6)
    assert.ok(Math.abs((q.crest[2]-p.crest[2])+.5)<1e-6)
  }
  assert.equal(read('preset=forestBrownEarth').view,'soil')
  assert.equal(read('bank=chalk&water=999&erosion=-1').water,100)
  assert.equal(read('bank=slate&erosion=-1').erosion,0)
})
