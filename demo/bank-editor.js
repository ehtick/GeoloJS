import {Vector3} from 'three/webgpu'
import {bankPlan,banks} from './banks.js'

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi))
// Editing lives entirely in the example. The library accepts ordinary metric
// toe/crest pairs. Only edited control points travel in the scene URL.
function encode(plan){
  const original=banks[plan.kind].points
  return plan.stations.flatMap(({toe,crest},i)=>{
    const y=Math.round((crest[1]-original[i][2])*100)
    const z=Math.round((toe[2]-original[i][1])*100)
    return y||z?[i+'.'+y+'.'+z]:[]
  }).join('_')
}
function move(plan,index,upper,value){
  const {toe,crest}=plan.stations[index]
  const [,z,y,setback]=banks[plan.kind].points[index]
  if(upper)crest[1]=y+clamp(value-y,-1.5,1.5)
  else{
    toe[2]=z+clamp(value-z,-1.8,1.8)
    crest[2]=toe[2]-setback
  }
}

// A short interactive deformation previews only the incident spans. The
// exact rock, toe deposits and moisture field are compiled on release.
function localPreview(world,plan,index,upper) {
  const {toe,crest}=plan.stations[index],centre=toe[0]
  const left=plan.stations[index-1].toe[0],right=plan.stations[index+1].toe[0]
  const affected=[]
  const wood=world.getObjectByName('Riparian wood')
  for(const item of wood?[...world.children,...wood.children]:world.children){
    if(item.parent!==wood&&!['Cut bank','Living rim','Gravel bar','Fallen rock'].includes(item.name))continue
    if(upper&&['Gravel bar','Fallen rock'].includes(item.name))continue
    const pos=item.geometry.attributes.position,p=pos.array
    const keys=[],base=[],weights=[]
    for(let i=0;i<p.length;i+=3){
      const x=p[i]
      if(x<=left||x>=right)continue
      const t=x<centre?(x-left)/(centre-left):(right-x)/(right-centre)
      const k=i+(upper?1:2)
      const falloff=upper?clamp((p[i+1]-toe[1])/(crest[1]-toe[1]),0,1):1
      keys.push(k);base.push(p[k]);weights.push(t*t*(3-2*t)*falloff)
    }
    affected.push({pos,keys,base,weights})
  }
  return delta=>{
    for(const {pos,keys,base,weights} of affected){
      for(let j=0;j<keys.length;j++)pos.array[keys[j]]=base[j]+weights[j]*delta
      pos.needsUpdate=true
    }
  }
}

export function lineEditor({camera,canvas,state,current,select,invalidate,stop}){
  const panel=document.querySelector('#bank-line'),toggle=document.querySelector('#shape-line')
  const guide=panel.querySelectorAll('path'),hint=document.querySelector('#line-hint')
  const buttons=[]
  let enabled=false,drag,plan
  const vector=new Vector3()
  let width,height
  function screen(x,y,z){
    const p=vector.set(x,y,z).project(camera)
    return [(1+p.x)*width,(1-p.y)*height,p.z]
  }
  function project(){
    if(!enabled||panel.hidden||!plan)return
    width=canvas.clientWidth/2;height=canvas.clientHeight/2
    const rock=current()?.children.find(m=>m.userData.rails)
    for(const [k,upper] of [true,false].entries()){
      const at=(x,y,z)=>screen(x,upper?y:Math.max(y+.53,(plan.waterLevel??-1)+.09),z)
      const anchors=plan.stations.map(({toe,crest},index)=>{
        const [x,y,z]=upper?crest:toe
        const point=at(x,y,z)
        const button=buttons[k][index]
        if(button){
          button.hidden=point[2]>1||point[2]<-1
          button.style.transform='translate('+point[0]+'px,'+point[1]+'px)'
          const value=(upper?y:z).toFixed(2)
          button.setAttribute('aria-valuenow',value)
          button.setAttribute('aria-valuetext',value+' metres')
        }
        return point
      })
      // Follow the rendered rim, including its local preview while dragging.
      // Skip samples behind the camera when inspecting the wall up close.
      const line=[]
      let cmd='M'
      function add([x,y,z]){
        if(z>1||z< -1){cmd='M';return}
        line.push(cmd+x.toFixed(1)+' '+y.toFixed(1))
        cmd='L'
      }
      if(rock){
        const {columns,rows}=rock.userData.rails
        const p=rock.geometry.attributes.position.array
        for(let i=0;i<columns;i++){
          const a=3*(i*(rows+1)+(upper?rows:0))
          add(at(p[a],p[a+1],p[a+2]))
        }
      }else anchors.forEach(add)
      guide[k].setAttribute('d',line.join(' '))
    }
  }
  function end(save){
    if(!drag)return
    const {button,id,apply}=drag
    drag=null
    if(button.hasPointerCapture(id))button.releasePointerCapture(id)
    button.classList.remove('dragging')
    const edits=encode(plan)
    if(save&&edits!==state.edits)select({edits})
    else{apply(0);plan=bankPlan(state);invalidate()}
  }
  function handle(index,upper){
    const button=document.createElement('button')
    button.className=upper?'crest-handle':'toe-handle'
    button.setAttribute('role','slider')
    button.setAttribute('aria-orientation','vertical')
    const what=upper?'Height':'Bend'
    button.setAttribute('aria-label',what+' at point '+index)
    button.title=upper?'Drag up or down to change height':'Drag to shift the bend'
    button.onpointerdown=e=>{
      if(!e.isPrimary||e.button!==0||drag||!current())return
      e.preventDefault()
      stop()
      const {toe,crest}=plan.stations[index]
      const [x,y,z]=upper?crest:toe
      const a=screen(x,y,z),b=screen(x,y+(upper?1:0),z+(upper?0:1))
      const dx=b[0]-a[0],dy=b[1]-a[1],s=dx*dx+dy*dy
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,button,upper,index,start:upper?y:z,
        dx:s>625?dx/s:0,dy:s>625?dy/s:(upper?-1:1)/68,apply:localPreview(current(),plan,index,upper)}
      button.classList.add('dragging')
      button.setPointerCapture(e.pointerId)
    }
    button.onpointermove=e=>{
      if(!drag||e.pointerId!==drag.id)return
      const v=drag.start+(e.clientX-drag.x)*drag.dx+(e.clientY-drag.y)*drag.dy
      move(plan,index,upper,v)
      const station=plan.stations[index]
      drag.apply((upper?station.crest[1]:station.toe[2])-drag.start)
      invalidate()
    }
    button.onpointerup=e=>{if(e.pointerId===drag?.id)end(true)}
    button.onpointercancel=button.onlostpointercapture=e=>{if(e.pointerId===drag?.id)end(false)}
    button.onkeydown=e=>{
      if(!['ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(e.key))return
      e.preventDefault()
      const {toe,crest}=plan.stations[index]
      move(plan,index,upper,(upper?crest[1]:toe[2])+(e.key==='ArrowRight'||e.key==='ArrowUp'?1:-1)*(e.shiftKey?.25:.05))
      select({edits:encode(plan)})
    }
    panel.append(button)
    return button
  }
  function refresh(){
    end(false)
    if(state.view!=='bank')enabled=false
    toggle.setAttribute('aria-pressed',String(enabled))
    toggle.querySelector('span').textContent=enabled?'Done':'Edit line'
    panel.hidden=hint.hidden=!enabled
    if(!enabled)return
    plan=bankPlan(state)
    if(!buttons.length)for(const upper of [true,false]){
      buttons.push(plan.stations.map((_,i,a)=>i&&i<a.length-1?handle(i,upper):null))
    }
    for(const [i,[,z,y]] of banks[state.bank].points.entries()){
      if(!buttons[0][i])continue
      for(const [button,value,limit] of [[buttons[0][i],y,1.5],[buttons[1][i],z,1.8]]){
        button.setAttribute('aria-valuemin',(value-limit).toFixed(2))
        button.setAttribute('aria-valuemax',(value+limit).toFixed(2))
      }
    }
    project()
  }
  toggle.onclick=()=>{stop();enabled=!enabled;refresh()}
  window.addEventListener('keydown',e=>{
    if(!enabled||e.key!=='Escape'||document.querySelector(':popover-open'))return
    if(drag)end(false)
    else{enabled=false;refresh();toggle.focus({preventScroll:true})}
  })
  return {refresh,project}
}
