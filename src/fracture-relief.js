import {texture,vec3} from 'three/tsl'

// Project in the intact rock's frame. All channels use the same mip level,
// so both the shadow and the two lips disappear into the distant albedo.
export function fractureRelief(map,p,weights,amount,dip=0){
  const u=p.div(4)
  const x=texture(map,u.zy),y=texture(map,u.xz),z=texture(map,u.xy)
  const sum=(a,b,c)=>a.mul(weights.x).add(b.mul(weights.y)).add(c.mul(weights.z))
  const signal=sum(x.rg,y.rg,z.rg).mul(amount)
  const [a,b,c]=[x,y,z].map(v=>v.ba.sub(128/255).mul(2))
  const normal=sum(vec3(0,a.y,a.x),vec3(b.x,0,b.y),vec3(c.x.sub(c.y.mul(dip)),c.y,0))
  const core=signal.r
  const rim=signal.g.mul(core.oneMinus())
  return {core,normal:normal.mul(amount),tint:core.mul(-.91).add(rim.mul(.53)).add(1)}
}
