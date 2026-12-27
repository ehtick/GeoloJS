import {formations,surfaceTypes} from '../src/index.js'
import {cases} from './cabinet.js'
import {banks} from './banks.js'
import {profiles} from './profiles.js'
import {gorges} from './gorges.js'

// A short opening sequence contrasts scale, material and interaction.
// The catalogue then fills in families without showing a study twice.
const catalogue=[]
function entry(key,group,title,patch) {
  catalogue.push({key,group,title,patch})
}
for(const [kind,family] of Object.entries(cases))for(const [variant,form] of Object.entries(family.forms)){
  entry(variant,kind==='landform'?'Landforms':'Formations',form.title,{view:'cabinet',kind,variant,process:formations[kind].value})
}
for(const [gorge,example] of Object.entries(gorges)){
  // The gallery opens at the photographed bend. Use Reset to walk the
  // whole reach from the inlet, or switch geology to start a fresh walk.
  const walk={saxony:0,alpine:42,slot:37.6}[gorge]
  entry('gorge-'+gorge,'Gorges',example.title,{view:'gorge',gorge,walk,collapse:'fallen'})
}
for(const [bank,example] of Object.entries(banks)){
  entry(bank,'Banks',example.label,{view:'bank',bank,edits:'',water:50,erosion:Math.round(example.erosion*100)})
}
for(const [preset,example] of Object.entries(profiles))entry(preset,'Soil',example.title,{view:'soil',preset})
for(const [key,title,rock,form='wall'] of [
  ['creek','Cliff & creek','sandstone'],['tor','Sandstone pillar','sandstone','pillar'],
  ['shelf','Overhanging shelf','sandstone','shelf'],['elbe','Gohrisch ledges','gohrisch'],
  ['cave','Gohrisch alcove','gohrisch','alcove'],['karst','Limestone joints','limestone'],
  ['granite','Granite outcrop','granite']
])entry(key,'Cliffs',title,{view:'outcrop',rock,form,surface:''})
entry('slab','Field studies','Sliding slab',{view:'cut',rock:'sandstone',form:'wall',pull:74,surface:''})
entry('stones','Field studies','Individual stones',{view:'stones',rock:'sandstone',surface:''})
entry('field','Field studies','Field edge',{view:'field',slope:'real',rock:'sandstone',surface:''})
for(const [surface,{label,rock}] of Object.entries(surfaceTypes)){
  entry('finish-'+surface,'Surfaces',label,{view:'stones',rock,surface})
}

const opening=['organ','loess','slab','gate','gorge-saxony','tafoni','elbe','riverTerrace','spires','gorge-alpine','chalk','creek','bridge','split','gorge-slot','slate','fold','corridor','sandstone','seaArch','talus','stones','field']
export const examples=[
  ...opening.map(id=>catalogue.find(c=>c.key===id)),
  ...catalogue.filter(c=>!opening.includes(c.key))
]

// These are analogues, not surveyed copies. Keep the itinerary independent
// of gallery order, camera timing and the generator's random streams.
export const worldTour=[
  ['gorge-saxony','Saxony, Germany','A fallen block rests across two sandstone ledges.',{walk:18,to:32,pitch:-.054}],
  ['gorge-alpine','Allgäu Alps','Cold water scours the foot of tilted limestone beds.',{walk:37,to:49,pitch:-.143,drop:.29}],
  ['rocheMoutonnee','European Alps','Ice polishes one slope and tears blocks from the other.',{turn:-.32}],
  ['seaArch','Dorset, England','Waves open a passage through a limestone headland.',{turn:.29}],
  ['causeway','Antrim, Northern Ireland','Cooling fractures divide a lava flow into columns.',{turn:.25}],
  ['organ','South Iceland','A tangle of tilted columns crowns the basalt wall.',{turn:-.24}],
  ['potholes','St. Croix River, USA','Swirling gravel drills deep pools into basalt.',{turn:.34}],
  ['spires','Utah, USA','Resistant caps protect the softer beds below.',{turn:-.28}],
  ['gorge-slot','Colorado Plateau, USA','Flash floods carve curved walls across buried dunes.',{walk:31,to:44,pitch:.022}],
  ['bridge','Canyon country, USA','A sandstone fin thins into an arch.',{turn:.24}],
  ['split','Otago, New Zealand','Cracks reveal the mineral veins inside these boulders.',{turn:-.26}],
  ['corridor','Bemaraha, Madagascar','Rain dissolves limestone along intersecting cracks.',{turn:.31}],
  ['chimneys','Cappadocia, Türkiye','A hard cap shelters each cone of volcanic ash.',{turn:-.23}],
  ['gate','Elbe Sandstone Mountains','One resistant bed spans two weathered piers.',{turn:.29}]
].map(([key,region,note,pose])=>({example:examples.find(item=>item.key===key),region,note,...pose}))

export function exampleIndex(state){
  const {view,kind,variant,bank,preset,rock,form,surface}=state
  return examples.findIndex(({patch:p})=>{
    if(view==='cabinet')return p.view===view&&p.kind===kind&&p.variant===variant
    if(view==='gorge')return p.view===view&&p.gorge===state.gorge
    if(view==='bank')return p.view===view&&p.bank===bank
    if(view==='soil')return p.view===view&&p.preset===preset
    if(surface&&view==='stones')return p.surface===surface
    if(p.view!==view)return false
    if(view==='outcrop')return p.rock===rock&&p.form===form
    return !p.surface
  })
}

export function selection(example,state){
  const {patch}=example
  // Preserve the user's seed, quality and any inactive line edits. Entries
  // define only their own subject. A return to the same bank keeps the edit.
  if(patch.view==='bank'&&patch.bank===state.bank&&state.view!=='bank')return {view:'bank'}
  return {...patch}
}

// A shuffled tour without replacement. Give a busy family enough turns
// early on to avoid a tail of nearly identical scenes. The renderer never
// reads the draw function. The chosen preset and seed travel in the URL.
export function randomStudies(draw=Math.random,{raw=false}={}){
  const pool=examples.filter(e=>!raw||!e.patch.surface)
  let remaining=[]
  return state=>{
    const current=examples[exampleIndex(state)]
    if(!remaining.length||remaining.length===1&&remaining[0]===current)remaining=pool.slice()
    const counts=new Map()
    for(const {patch:{view}} of remaining)counts.set(view,(counts.get(view)??0)+1)
    const priority=[...counts].find(([,n])=>n*2>remaining.length)?.[0]
    const other=remaining.filter(e=>e.patch.view!==state.view)
    const choices=other.length?other:remaining.filter(e=>e!==current)
    const due=choices.filter(e=>e.patch.view===priority)
    const options=due.length?due:choices
    const example=options[Math.floor(draw()*options.length)]
    remaining.splice(remaining.indexOf(example),1)
    const seed=1+Math.floor(draw()*999999)
    // Starting a random bank should not restore an unrelated editing session.
    return {...example.patch,seed:seed===state.seed?seed%999999+1:seed}
  }
}
