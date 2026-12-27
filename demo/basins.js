// Clip the actual upper surface of a single closed bench. Exterior faces
// below the spill level connect to the buried foot and cannot retain water.
// The result is a display mesh only. The original rock stays untouched.
export function basins({positions:p,indices:i},range,level) {
  const {start,count,vertex,vertices}=range,end=start+count
  const parent=Int32Array.from({length:vertices},(_,k)=>k)
  const head=k=>p[3*k+1]-level
  let base=vertex
  for(let k=vertex+1;k<vertex+vertices;k++)if(head(k)<head(base))base=k
  function root(k){
    let n=k-vertex
    while(parent[n]!==n){
      parent[n]=parent[parent[n]]
      n=parent[n]
    }
    return n
  }
  for(let j=start;j<end;j+=3){
    let first
    for(let k=j;k<j+3;k++){
      const v=i[k]
      if(head(v)>=0)continue
      if(first===undefined)first=v
      else parent[root(v)]=root(first)
    }
  }
  const outside=root(base),pools=new Set(),positions=[],flow=[],indices=[],points=new Map()
  // Cache cut points by undirected edge, including the case where a cut
  // passes exactly through a vertex. Adjacent triangles share the result.
  function point(a,b=a) {
    if(!head(a))b=a
    else if(!head(b))a=b
    if(a>b)[a,b]=[b,a]
    const key=(a-vertex)*vertices+(b-vertex)
    if(points.has(key))return points.get(key)
    const index=positions.length/3,t=a===b?0:head(a)/(head(a)-head(b))
    const at=k=>p[3*a+k]+t*(p[3*b+k]-p[3*a+k])
    positions.push(at(0),level,at(2))
    flow.push(0,a===b?-head(a):0)
    points.set(key,index)
    return index
  }
  const distances=new Float32Array(p.length/3).fill(1)
  for(let j=start;j<end;j+=3){
    const a=i[j],b=i[j+1],c=i[j+2]
    const wet=head(a)<0?a:head(b)<0?b:head(c)<0?c:-1
    if(wet<0||root(wet)===outside)continue
    pools.add(root(wet))
    const face=[]
    for(let k=0;k<3;k++){
      const u=i[j+k],v=i[j+(k+1)%3]
      distances[u]=head(u)
      if(head(u)<0)face.push(point(u))
      if((head(u)<0)!==(head(v)<0))face.push(point(u,v))
    }
    for(let k=2;k<face.length;k++){
      const u=face[0],v=face[k-1],w=face[k]
      if(u!==v&&v!==w&&u!==w)indices.push(u,v,w)
    }
  }
  return {positions,flow,indices,distances,count:pools.size}
}
