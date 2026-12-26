import {RefinementWorker} from '../src/refinement-worker.js'

// Profile stations are [along, water-side offset, crest height, setback] in m.
// The view looks from +Z. Individual profiles keep their original station IDs.
export const banks={
  loess:{
    label:'River bluff',place:'Loess · Central Europe',
    note:'Rain cuts vertical grooves below the turf. A gravel bar builds up in the slower water inside the bend.',
    eye:[-7.4,4.32,12.41],aim:[-.75,1.83,.47],water:-.095,erosion:.74,
    points:[[-13,.9,2.4,.93],[-9.6,1.37,2.95,.7],[-6.3,.47,3.54,.74],[-3.4,-1.15,4.61,.39],[-.65,-1.37,4.52,.32],[2.5,-.05,3.94,.76],[5.55,1.5,3.08,.96],[8.93,1.35,2.68,.78],[13,-.78,1.83,1.04]]
  },
  chalk:{
    label:'Chalk coast',place:'Chalk · Baltic coast',
    note:'The foot of the chalk is darker where waves cut a notch. Thin flint seams cross the vertical fractures.',
    eye:[8.36,2.98,14.89],aim:[.52,2.78,.36],water:-.095,erosion:.84,
    points:[[-14,-.94,3.22,.39],[-10,-.31,4.51,.64],[-6,1.11,5.14,.28],[-3,.09,5.53,.39],[.12,-.95,5.12,.63],[3.1,-.47,6.12,.22],[4.92,1.23,5.92,.17],[9,1.38,4.95,.35],[14,-.81,3.74,.65]]
  },
  sandstone:{
    label:'Sandstone cutting',place:'Bedded sandstone · Franconia',
    note:'Softer beds retreat between stronger ledges. Angular debris collects where joints reach the foot of the cut.',
    eye:[6.51,3.19,12.12],aim:[0,1.62,.12],water:null,erosion:.68,
    points:[[-12,-1.48,2.53,1.12],[-9,-.72,3.52,.68],[-6,1.18,4.58,.65],[-3,.86,4.29,.49],[.47,-.6,3.8,.33],[3.2,-.92,4.8,.67],[6,.16,4.05,.82],[9,1.25,3.25,.78],[12,.74,2.28,1.1]]
  },
  slate:{
    label:'Slate gorge',place:'Cleaved slate · Rhine massif',
    note:'Uplift tilted the partings. The sharp angle of the beds carries through to the thin slabs below.',
    eye:[-6.84,3.42,12.7],aim:[-.91,2.11,-.19],water:null,erosion:.73,
    points:[[-12,-1.13,3.02,1.33],[-9,1.03,4.15,1.19],[-6.47,1.43,5.29,1.14],[-3,.42,4.65,.91],[-1,-1.28,5.38,.76],[2.78,-.91,5.91,.73],[5.53,.13,4.16,1.34],[9,1.39,3.47,1.13],[13,-.67,1.93,1.41]]
  }
}

export const hasTrees=({trees,bank})=>trees==='auto'?bank==='loess':trees==='on'

export const bankWorker=new RefinementWorker(()=>new Worker(new URL('./bake-bank.js',import.meta.url),{type:'module'}),{reuse:true})

// A short link stores only edited stations, quantised to centimetres.
export function bankPlan({bank,seed,lod,edits='',erosion,water}){
  const example=banks[bank]
  const points=example.points
  const delta=new Map()
  for(const entry of edits.split('_')){
    const [i,dy,dz]=entry.split('.').map(Number)
    if(i>0&&i<points.length-1&&[i,dy,dz].every(Number.isInteger)&&Math.abs(dy)<=150&&Math.abs(dz)<=180)delta.set(i,[dy/100,dz/100])
  }
  const waterLevel=example.water===null?null:example.water+(water-50)/100
  const stations=points.map(([x,z,top,setback],i)=>{
    const [rise,shift]=delta.get(i)??[0,0]
    const y=example.water===null?-.26+.023*x:-.84
    return {id:bank+'-'+i,toe:[x,y,z+shift],crest:[x,top+rise,z+shift-setback]}
  })
  return {id:bank,kind:bank,seed,lod,axis:[1,0],depth:3.18,waterLevel,erosion:erosion/100,stations}
}
