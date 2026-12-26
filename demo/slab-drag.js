import {Raycaster} from 'three/webgpu'

// A hit on the moving range gets one translation axis. All other gestures
// pass straight through to OrbitControls, including drags on the wall.
export function bindSlabDrag(canvas,camera,controls,slider,current,stop){
  const ray=new Raycaster()
  let drag
  canvas.addEventListener('pointerdown',event=>{
    const cut=current()
    if(!cut||!controls.enabled||!event.isPrimary||event.button!==0||
      event.shiftKey||event.ctrlKey||event.metaKey||event.altKey)return
    const {left,top,width,height}=canvas.getBoundingClientRect()
    const {clientX:x,clientY:y,pointerId:id}=event
    ray.setFromCamera({x:2*(x-left)/width-1,y:1-2*(y-top)/height},camera)
    const hit=ray.intersectObject(cut.object,false)[0]
    const {vertex,vertices}=cut.range
    if(!hit||hit.face.a<vertex||hit.face.a>=vertex+vertices)return
    stop()
    const start=slider.valueAsNumber
    const fitted=hit.point.clone()
    fitted.z+=start*cut.travel/100
    const out=fitted.clone()
    out.z-=cut.travel
    const axis=out.project(camera).sub(fitted.project(camera))
    axis.set(axis.x*width/2,-axis.y*height/2,0)
    drag={cut,id,x,y,start,axis}
    event.stopPropagation()
    controls.enabled=false
    canvas.setPointerCapture(id)
    canvas.classList.add('sliding')
  },true)
  canvas.addEventListener('pointermove',event=>{
    if(event.pointerId!==drag?.id||drag.cut!==current())return
    const {x,y,start,axis}=drag
    const dx=event.clientX-x,dy=event.clientY-y
    if(Math.hypot(dx,dy)<3&&drag.vertical===undefined)return
    // Near a head-on view, depth projects to barely any pixels. A deliberate
    // vertical pull also works here and from the default three-quarter view.
    drag.vertical??=axis.length()<32||Math.abs(dy)>Math.abs(dx)*1.5
    const delta=drag.vertical?dy/120:(dx*axis.x+dy*axis.y)/axis.lengthSq()
    const value=Math.round(Math.max(0,Math.min(100,start+100*delta)))
    if(value===slider.valueAsNumber)return
    slider.valueAsNumber=value
    slider.dispatchEvent(new Event('input',{bubbles:true}))
  })
  function end(event){
    if(drag?.id!==event.pointerId)return
    const previous=drag
    drag=null
    controls.enabled=true
    canvas.classList.remove('sliding')
    if(canvas.hasPointerCapture(event.pointerId))canvas.releasePointerCapture(event.pointerId)
    if(previous.cut===current()&&slider.valueAsNumber!==previous.start)
      slider.dispatchEvent(new Event('change',{bubbles:true}))
  }
  for(const name of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(name,end)
}
