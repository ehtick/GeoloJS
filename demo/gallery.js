import {examples,exampleIndex,selection,worldTour,randomStudies} from './examples.js'
import {studyURL} from './study-url.js'

const $=q=>document.querySelector(q)
const pad=i=>String(i).padStart(2,'0')
const wrap=i=>(i+examples.length)%examples.length

export function browseStudies({state,select,stop,present,exhibit}){
  const gallery=$('#gallery'),rail=$('#browse-rail'),toggle=$('#browse')
  const random=$('#random'),params=new URLSearchParams(location.search)
  const roll=randomStudies(Math.random,{raw:params.has('raw')})
  random.hidden=params.has('legacy')
  const prev=$('#previous'),next=$('#next'),catalogue=$('#catalogue')
  const play=$('#play-highlights'),pause=$('#tour-play'),end=$('#tour-end'),count=$('#tour-count')
  const label=$('#tour-stop'),canvas=$('canvas'),reduce=matchMedia('(prefers-reduced-motion: reduce)')
  const legacy=params.has('legacy')
  play.hidden=legacy
  play.title='Visit '+worldTour.length+' geological landscapes. Pause or explore any stop.'
  let current=0,filter='All',cards=[]
  let index=-1,timer,deadline,remaining,playing=false,shown=false,ended=false
  const duration=6000
  const stopAt=offset=>worldTour[(index+offset+worldTour.length)%worldTour.length]
  function mode(touring){
    document.body.classList.toggle('touring',touring)
    rail.setAttribute('aria-label',touring?'Geological world tour':'Browse examples')
    toggle.hidden=touring
    random.hidden=touring||legacy
    pause.hidden=count.hidden=end.hidden=label.hidden=!touring
  }
  function finish(restoreFocus=false){
    if(index<0)return
    clearTimeout(timer)
    stop()
    if(restoreFocus)history.replaceState(null,'',studyURL(location.href,state))
    exhibit(null)
    index=-1
    playing=shown=ended=false
    mode(false)
    sync()
    if(restoreFocus||document.activeElement===pause||document.activeElement===end)toggle.focus({preventScroll:true})
  }
  function showPlayback(){
    const action=ended?'Replay':playing?'Pause':'Resume'
    pause.querySelector('span').textContent=action
    pause.setAttribute('aria-label',action+' world tour')
    pause.dataset.playing=String(playing)
    pause.title=action+' world tour (Space)'
    count.textContent=pad(index+1)+' / '+worldTour.length
    const here=worldTour[index]
    $('#tour-place').textContent=here.region
    $('#tour-note').textContent=here.note
    document.querySelector('header').style.setProperty('--progress',100*(index+1)/worldTour.length+'%')
  }
  function hold(){
    if(index<0||!playing)return
    if(shown)remaining=Math.max(360,deadline-performance.now())
    clearTimeout(timer)
    playing=false
    stop()
    showPlayback()
  }
  function run(){
    if(!shown||!playing)return
    clearTimeout(timer)
    if(!reduce.matches)present(worldTour[index],remaining,remaining/duration)
    deadline=performance.now()+remaining
    timer=setTimeout(()=>{
      if(index+1<worldTour.length)visit(index+1)
      else{
        ended=true
        hold()
        $('#browse-status').textContent='World tour complete. Replay or explore this scene.'
      }
    },remaining)
  }
  // Start the viewing interval on the first fully shaded frame. A cold
  // worker or an in-flight texture never consumes time at a stop.
  function settled(){
    if(index<0||shown)return
    shown=true
    exhibit(worldTour[index])
    run()
  }
  function visit(to,entry='replace'){
    clearTimeout(timer)
    stop()
    shown=ended=false
    remaining=duration
    index=(to+worldTour.length)%worldTour.length
    const {example,walk}=worldTour[index]
    const patch=selection(example,state)
    if(walk!==undefined)patch.walk=walk
    if(entry==='direct')Object.assign(state,patch)
    else select(patch,true)
    sync()
    const url=studyURL(location.href,state)
    url.searchParams.delete('tour')
    if(entry==='push')history.pushState(null,'',url)
    else history.replaceState(null,'',url)
    if(entry!=='direct'&&canvas.dataset.ready)settled()
  }
  function start(direct=false){
    if(!direct){
      gallery.hidePopover()
      history.replaceState(null,'',studyURL(location.href,state))
    }
    mode(true)
    playing=!reduce.matches&&!document.hidden
    visit(0,direct?'direct':'push')
    if(!direct)pause.focus({preventScroll:true})
  }
  function togglePlay(){
    if(playing){hold();return}
    playing=true
    if(ended)visit(0)
    else {showPlayback();run()}
  }
  play.onclick=()=>start()
  pause.onclick=togglePlay
  end.onclick=()=>finish(true)
  // Inspect the current stop without leaving the itinerary. Keep Tab,
  // modifier keys and ordinary pointer motion free of side effects.
  for(const name of ['pointerdown','wheel'])canvas.addEventListener(name,hold,{capture:true,passive:true})
  canvas.addEventListener('keydown',e=>{
    if(!e.altKey&&!e.ctrlKey&&!e.metaKey&&(e.shiftKey&&e.key.startsWith('Arrow')||
        state.view!=='gorge'&&['+','=','-'].includes(e.key)))hold()
  },true)
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hold()})
  reduce.addEventListener('change',()=>{if(reduce.matches)hold()})
  window.addEventListener('popstate',()=>finish())
  function adjacent(step){
    if(current>=0)return wrap(current+step)
    const matching=examples.map((e,i)=>e.patch.view===state.view?i:-1).filter(i=>i>=0)
    return (step>0?matching[0]:matching.at(-1))??(step>0?0:examples.length-1)
  }
  function sync(){
    current=exampleIndex(state)
    const title=examples[current]?.title??'Custom scene'
    $('#ordinal').textContent=current<0?'Custom':pad(current+1)+' / '+examples.length
    toggle.title='Browse all examples · '+title
    const tour=index>=0
    if(tour)showPlayback()
    $('#browse-status').textContent=tour?'Stop '+(index+1)+' of '+worldTour.length+'. '+worldTour[index].region+'. '+title+'. '+worldTour[index].note:
      current<0?title:title+', example '+(current+1)+' of '+examples.length
    for(const [button,step,word] of [[prev,-1,'Previous'],[next,1,'Next']]){
      const subject=tour?stopAt(step).region:examples[adjacent(step)].title
      button.title=word+(tour?' stop':' example')+' · '+subject+(step<0?' (←)':' (→)')
      button.setAttribute('aria-label',word+(tour?' stop, '+subject:' example'))
    }
    for(const [i,card] of cards.entries())card.setAttribute('aria-current',String(i===current))
  }
  function advance(step){
    if(index>=0)visit(index+step)
    else choose(adjacent(step))
  }
  function choose(i){
    const fromGallery=gallery.matches(':popover-open')
    if(fromGallery)gallery.hidePopover()
    stop()
    select(selection(examples[wrap(i)],state))
    if(fromGallery)toggle.focus({preventScroll:true})
  }
  function filterBy(group){
    filter=group
    for(const button of $('#shelves').children)button.setAttribute('aria-pressed',String(button.textContent===group))
    for(const [i,card] of cards.entries())card.hidden=group!=='All'&&examples[i].group!==group
    catalogue.scrollTop=0
  }
  function populate(){
    if(cards.length)return
    for(const group of ['All',...new Set(examples.map(c=>c.group))]){
      const button=document.createElement('button')
      button.textContent=group
      button.onclick=()=>filterBy(group)
      $('#shelves').append(button)
    }
    const columns=7,rows=Math.ceil(examples.length/columns)
    cards=examples.map(({title,group},i)=>{
      const card=document.createElement('button')
      card.className='specimen'
      card.title=group+' · '+title
      const frame=document.createElement('i'),label=document.createElement('span')
      frame.style.backgroundSize=columns*100+'% '+rows*100+'%'
      frame.style.backgroundPosition=(i%columns)*100/(columns-1)+'% '+Math.floor(i/columns)*100/(rows-1)+'%'
      label.textContent=title
      card.append(frame,label)
      card.onclick=()=>choose(i)
      catalogue.append(card)
      return card
    })
    filterBy(filter)
    sync()
  }
  gallery.addEventListener('beforetoggle',e=>{
    if(e.newState==='open'){
      populate()
      if(cards[current]?.hidden)filterBy('All')
    }
  })
  gallery.addEventListener('toggle',e=>{
    if(e.newState==='open')cards[current]?.scrollIntoView({block:'nearest'})
  })
  function shuffle(){
    finish()
    stop()
    // Remember hand-scrolled distance too, so Back returns to this spot.
    history.replaceState(null,'',studyURL(location.href,state))
    select(roll(state))
  }
  random.onclick=shuffle
  prev.onclick=()=>advance(-1)
  next.onclick=()=>advance(1)
  window.addEventListener('keydown',e=>{
    if(!(e.target instanceof Element)||e.defaultPrevented||e.metaKey||e.altKey||e.ctrlKey||e.shiftKey||e.repeat||
       e.target.matches('input,select,textarea,[contenteditable=true],[role=slider]')||
       document.querySelector(':popover-open'))return
    if(index>=0){
      if(e.key==='Escape'){e.preventDefault();finish(true);return}
      if(e.key===' '&&!e.target.closest('button,a')){e.preventDefault();togglePlay();return}
      if(['w','s'].includes(e.key.toLowerCase())&&state.view==='gorge')hold()
    }
    if(!random.hidden&&e.key.toLowerCase()==='r'){
      e.preventDefault()
      shuffle()
    }else if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault()
      advance(e.key==='ArrowRight'?1:-1)
    }
  })
  // One switch per wheel notch. A wheel turn above a menu changes just
  // that setting. OrbitControls keeps the canvas wheel for zooming.
  let last=-Infinity,total=0,source
  function wheel(e){
    if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||random.contains(e.target)||document.querySelector(':popover-open'))return
    const input=e.currentTarget
    e.preventDefault()
    const delta=e.deltaY||e.deltaX
    if(!delta)return
    if(source!==input){total=0;last=-Infinity;source=input}
    if(e.timeStamp-last<168)return
    total=total*delta<0?delta:total+delta
    if(!e.deltaMode&&Math.abs(total)<33)return
    last=e.timeStamp
    total=0
    const step=Math.sign(delta)
    if(input===rail)advance(step)
    else{
      const options=[...input.options].filter(o=>!o.disabled&&!o.hidden)
      const idx=options.findIndex(o=>o.selected)
      if(options.length<2)return
      input.value=options[(idx+step+options.length)%options.length].value
      input.dispatchEvent(new Event('change',{bubbles:true}))
    }
  }
  for(const item of [rail,...document.querySelectorAll('header select')])
    item.addEventListener('wheel',wheel,{passive:false})
  let touch
  rail.addEventListener('touchstart',e=>{touch=e.touches.length===1&&!random.contains(e.target)?e.touches[0]:null},{passive:true})
  rail.addEventListener('touchcancel',()=>{touch=null},{passive:true})
  rail.addEventListener('touchend',e=>{
    if(!touch)return
    const last=e.changedTouches[0],dx=touch.clientX-last.clientX,dy=touch.clientY-last.clientY
    touch=null
    if(Math.abs(dx)>32&&Math.abs(dx)>1.4*Math.abs(dy)){
      if(e.cancelable)e.preventDefault()
      advance(Math.sign(dx))
    }
  },{passive:false})
  if(params.has('tour')&&!legacy)start(true)
  else sync()
  return {sync,settled,finish,get active(){return index>=0}}
}
