import {fractureData} from '../src/fracture-data.js'
import {weatherData} from '../src/weather.js'
import {laminaData} from '../src/laminae.js'
import {sandstonePores} from '../src/sandstone-pores.js'

// Use the same functions, resolutions and default seeds as the Three.js adapter.
// Each tile moves to the renderer exactly once and is shared across variations.
self.onmessage=({data:{kind,size}})=>{
  try{
    const generate={weather:weatherData,fractures:fractureData,beds:laminaData,pores:sandstonePores}[kind]
    const result=generate(size)
    self.postMessage({result},[result.buffer])
  }catch(error){self.postMessage({error:error.message})}
}
