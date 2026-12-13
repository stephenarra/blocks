import { bakeDoorstepLight } from "./doorsteps";
import * as T from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import {getTileAt, gridToWorldXZ, tileKey, type DerivedVillageFeatures, type VillageWorld} from "@blocks/core";
import {Paint,seeded} from "./crossing/paint";
import { buildSculptedRockGeometry } from "./storybookRock";
import type {VillageField} from "./villageField";

// One mask for paths (red), dappled shade (green), and ink stipples (blue).
// Rasterize on edits only. The paths follow the same adjacency as the walkers.
export function meadowMarks(world:VillageWorld) {
 const paper=document.createElement("canvas");
 paper.width=paper.height=1024;
 const ctx=paper.getContext("2d")!;
 ctx.fillRect(0,0,1024,1024);
 ctx.scale(1024/world.width,1024/world.height);
 ctx.translate(.5,.5);
 ctx.globalCompositeOperation="lighter";
 const buildings=new Set(Object.values(world.buildings).map(b=>tileKey(b.gx,b.gz)));
 const junction=(x:number,z:number)=>{
 const adjacent=[[1,0],[-1,0],[0,1],[0,-1]] as const;
 return adjacent.map(([dx,dz])=>({x:x+dx,z:z+dz})).filter(n=>{
 const key=tileKey(n.x,n.z);
 return world.tiles[key]?.hasPath||buildings.has(key);
 });
 };
 const bend=(x:number,z:number)=>{
 if(buildings.has(tileKey(x,z)))return {x,z};
 const edges=junction(x,z);
 if(edges.length!==2)return {x,z};
 const [a,b]=edges;
 return {x:x*.38+(a!.x+b!.x)*.31,z:z*.38+(a!.z+b!.z)*.31};
 };

 const mark=(x:number,z:number,w:number,d:number,color:string)=>{
 ctx.fillStyle=color;
 ctx.beginPath();ctx.ellipse(x,z,w,d,0,0,Math.PI*2);ctx.fill();
 };
 for (let z=0;z<world.height;z++)for(let x=0;x<world.width;x++){
 const random=seeded(world.seed+x*7919+z*2311);
 const tile=getTileAt(world,x,z);
 const house=buildings.has(tileKey(x,z));
 if(tile.hasPath){
 const neighbors=junction(x,z);
 const mid=bend(x,z);
 const ends=neighbors.map(n=>{
 const target=bend(n.x,n.z);
 return buildings.has(tileKey(n.x,n.z))?target:{x:(mid.x+target.x)/2,z:(mid.z+target.z)/2};
 });
 ctx.strokeStyle="#ff0000";ctx.lineCap="round";ctx.lineWidth=.48;
 ctx.beginPath();
 if(ends.length===2){
 ctx.moveTo(ends[0]!.x,ends[0]!.z);
 ctx.quadraticCurveTo(mid.x,mid.z,ends[1]!.x,ends[1]!.z);
 }else{
 mark(x,z,.24,.24,"#ff0000");
 for(const edge of ends){ctx.moveTo(x,z);ctx.lineTo(edge.x,edge.z);}
 }
 ctx.stroke();
 }
 if(house){
 // Grounded contact shadow hugging the building foundation + soft cast shadow to the left-front
 mark(x,z,.72,.52,"#00ff0092");
 mark(x-.36,z+.22,.76,.46,"#00ff0048");
 for(let j=0;j<24;j++){
 const a=random()*Math.PI*2,r=.35+random()*.58;
 mark(x-.22+Math.cos(a)*r*.9,z+.12+Math.sin(a)*r*.58,.08+random()*.11,.05+random()*.08,"#00ff0038");
 }
 }else if(tile.foliage==="trees"){
 // Crisp grounded trunk contact shadow + lacy, branch-shaped dappled shadow fan
 const span=treeWidth(world,x,z)*.62;
 mark(x,z,.24,.15,"#00ff0088");
 const limbs=span>2?9:6;
 const cx=x-span*.44,cz=z+.18;
 for(let b=0;b<limbs;b++){
 const a=(b/limbs)*Math.PI*2+(random()-.5)*.35;
 const reach=span*(.42+random()*.58);
 for(let s=1;s<=7;s++){
 const t=s/7;
 const px=cx+Math.cos(a)*reach*t+(random()-.5)*.16;
 const pz=cz+Math.sin(a)*reach*t*.56+(random()-.5)*.1;
 mark(px,pz,span*(.03+random()*.075),span*(.022+random()*.052),"#00ff0052");
 }
 }
 }
 if(tile.terrain!=="water"){
 for(let j=0;j<10;j++)mark(x+random()-.5,z+random()-.5,.008+random()*.031,.012+random()*.017,"#0000ff99");
 }
 }
 const map=new T.CanvasTexture(paper);
 map.flipY=false;map.anisotropy=4;
 return map;
}

export function treeWidth(world:VillageWorld,gx:number,gz:number){
 // Let a mature willow grow alongside a cottage close to water.
 const cottage=Object.values(world.buildings).some(b=>b.kind==="cottage"&&b.gx===gx-1&&b.gz===gz+1);
 return cottage?4.95:1.06+((gx*17+gz*7)%9)*.118;
}

export function watercourse(world:VillageWorld){
 // A narrow channel needs a continuous centerline. Interpolate between
 // neighboring rows only when both have two intact banks. Ponds, junctions
 // and widened reaches fall back to the filtered tile coverage.
 const channels=Array.from({length:world.height},(_,row)=>{
 const centers:number[]=[];
 for(let k=1;k<world.width-1;k++){
 if(getTileAt(world,k,row).terrain==="water"&&getTileAt(world,k-1,row).terrain!=="water"&&getTileAt(world,k+1,row).terrain!=="water")centers.push(k);
 }
 return centers;
 });
 const centerAt=(row:number,x:number)=>channels[row]?.find(c=>Math.abs(x-c)<=1);
 return (x:number,z:number,cover:number)=>{
 const row=Math.round(z),step=z>row?1:-1;
 for(const c of channels[row]??[]){
 if(Math.abs(x-c)>1.45)continue;
 const next=centerAt(row+step,c);
 const prev=centerAt(row-step,c);
 if(next===undefined&&prev===undefined)continue;
 const far=centerAt(row+2*step,next??c);
 const t=Math.abs(z-row);
 const a=c*.62+.19*((prev??c)+(next??c));
 const b=next===undefined?c:next*.62+.19*(c+(far??next));
 const m0=((next??c)-(prev??c))*.38;
 const m1=((far??next??c)-c)*.38;
 const curve=a+(b-a)*t*t*(3-2*t)+t*(1-t)*(m0*(1-t)-m1*t)+.042*Math.sin(z*2.6);
 const half=.64+.068*Math.cos(z*1.38)+.045*Math.sin(z*3.6);
 const channel=T.MathUtils.clamp(.5+(Math.abs(x-curve)-half)*.92,0,1);
 const mix=next===undefined?1-T.MathUtils.smoothstep(t,0,.5):1;
 return T.MathUtils.lerp(cover,channel,mix);
 }
 return cover;
 };
}

// Stamp the shadow of each deck once on layout changes. Limit work to a
// small grid patch per crossing, and overlap shadows without doubling them.
export function bridgeShade(surface: T.PlaneGeometry, bridges: DerivedVillageFeatures["bridges"]) {
  const {width, height, widthSegments: w, heightSegments: h} = surface.parameters;
  const position = surface.getAttribute("position");
  const shade = new Uint8Array(position.count);
  for (const bridge of bridges) {
    const [x,z] = gridToWorldXZ(bridge.gx,bridge.gz,width,height);
    const cx = (x / width + 0.5) * w, cz = (z / height + 0.5) * h;
    const rx = 1.6 * w / width, rz = 1.6 * h / height;
    for (let j=Math.max(0,Math.ceil(cz-rz)); j<=Math.min(h,cz+rz); j++) {
      for (let i=Math.max(0,Math.ceil(cx-rx)); i<=Math.min(w,cx+rx); i++) {
        const k = j*(w+1)+i;
        const dx = position.getX(k)-x, dz = position.getZ(k)-z;
        const across = bridge.orientation === "ew" ? dz : dx;
        const weight = Math.exp(-1.95*(dx*dx+dz*dz)-1.7*across*across);
        shade[k] = Math.max(shade[k]!, Math.round(255*weight));
      }
    }
  }
  return new T.BufferAttribute(shade,1,true);
}

// Filter the tile edges before tinting the banks. Diagonal water cells join
// without making a stair step. A painted outer edge can expand with new land.
export function meadowSurface(world:VillageWorld,field:VillageField,bridges:DerivedVillageFeatures["bridges"]){
 const surface=new T.PlaneGeometry(world.width,world.height,192,192).rotateX(-Math.PI/2);
 const pos=surface.getAttribute("position");
 const masks=new T.BufferAttribute(new Float32Array(pos.count*3),3);
 const land=new Uint8Array(world.width*world.height);
 for(let z=0;z<world.height;z++)for(let x=0;x<world.width;x++){
 const t=getTileAt(world,x,z);
 land[z*world.width+x]=t.terrain==="water"?(t.hasPath?2:0):1;
 }
 const river=watercourse(world);
 const [ox,oz]=gridToWorldXZ(0,0,world.width,world.height);
 for(let i=0;i<pos.count;i++){
 const x=pos.getX(i),z=pos.getZ(i);
 const u=x-ox,v=z-oz;
 let weight=0,total=0,rim=8.93-Math.hypot(x,z)+.034*Math.sin(z*8+x*9)+.042*Math.sin(z*4-x*5);
 for(let j=Math.floor(v)-1;j<=Math.floor(v)+2;j++)for(let k=Math.floor(u)-1;k<=Math.floor(u)+2;k++){
 const rr=(k-u)**2+(j-v)**2;
 const w=Math.max(0,1-rr/3)**4;
 total+=w;
 if(k<0||j<0||k>=world.width||j>=world.height)continue;
 const occupied=land[j*world.width+k];
 if(occupied===1)weight+=w;
 if(occupied&&Math.hypot(k+ox,j+oz)>8.93)rim=Math.max(rim,.55-Math.sqrt(rr));
 }
 const sample=weight/total;
 const edge=T.MathUtils.smoothstep(Math.hypot(x,z),8.15,8.9);
 const cover=river(u,v,sample+edge*Math.min(.36,sample*.86));
 const height=field.sampleHeight(x,z);
 const y=T.MathUtils.lerp(-.035,Math.max(.236,height),T.MathUtils.smoothstep(cover,.41,.77));
 pos.setY(i,y);
 masks.setXYZ(i,cover,rim,height);
 }
 surface.computeVertexNormals();
 surface.setAttribute("pigment",masks);
 surface.setAttribute("bridgeShade",bridgeShade(surface,bridges));
 bakeDoorstepLight(surface, Object.values(world.buildings));
 return surface;
}

export const groundVertex=`
attribute vec3 pigment;
attribute float doorLight;
attribute float bridgeShade;
varying vec3 patchColor;
varying float vDoorLight;
varying float vBridgeShade;
varying vec3 point;
varying vec3 slope;
void main(){
 vBridgeShade=bridgeShade;
 point=position;vDoorLight=doorLight;patchColor=pigment;slope=normal;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

export const groundFragment=`
varying vec3 patchColor;
varying float vDoorLight;
varying float vBridgeShade;
varying vec3 point;
varying vec3 slope;
uniform sampler2D paper;
uniform sampler2D marks;
uniform sampler2D current;
uniform float seconds;
uniform float dusk;

float hash21(vec2 p){
 p=fract(p*vec2(127.1,311.7));
 p+=dot(p,p+34.5);
 return fract(p.x*p.y);
}
float vnoise(vec2 p){
 vec2 i=floor(p),f=fract(p);
 vec2 u=f*f*(3.-2.*f);
 return mix(
  mix(hash21(i),hash21(i+vec2(1.,0.)),u.x),
  mix(hash21(i+vec2(0.,1.)),hash21(i+vec2(1.,1.)),u.x),
  u.y
 );
}
float fbm(vec2 p){
 float s=0.,a=.5;
 mat2 rot=mat2(.8,-.6,.6,.8);
 for(int i=0;i<4;i++){
  s+=a*vnoise(p);
  p=rot*p*2.04+vec2(13.7,7.3);
  a*=.5;
 }
 return s;
}

void main(){
 vec2 p=point.xz;
 vec2 uv=p*.05+.5;

 // Unified cold-press cotton paper tooth (matches 3D watercolor models & sky paper!)
 vec2 paperPx=gl_FragCoord.xy*.24;
 float paperGrain=vnoise(paperPx)*.65+vnoise(paperPx*2.7+vec2(5.1,8.3))*.35;
 float paperTooth=(paperGrain-.5)*.11;

 // Multi-scale organic wet-on-wet watercolor blooms (zero horizontal banding)
 float bloom=fbm(p*.34)-.5;
 float bloom2=fbm(p*.82+vec2(5.4,-3.8))-.5;
 float wash=fbm(p*1.45+vec2(4.2,-2.7))-.5;
 float backrun=exp(-pow((bloom2+.03)*7.5,2.))*.055;
 float grain=bloom*.14+wash*.085+paperTooth*.65;

 vec3 stamp=texture2D(marks,uv+vec2(wash,bloom)*.02).rgb;
 float rim=patchColor.y+bloom*.44+wash*.26+paperTooth*.9;
 if(rim<0.)discard;

 float shore=patchColor.x+bloom*.055+wash*.042;
 float grass=smoothstep(.476,.508,shore);
 float bank=smoothstep(.47,.64,shore);

 // Transparent wet-on-wet watercolor meadow glazes: sunlit butter-ochre, spring sage & warm cream paper lift
 vec3 meadowWarm=vec3(.922,.892,.678);
 vec3 meadowCool=vec3(.742,.806,.584);
 vec3 meadowOchre=vec3(.905,.832,.622);
 vec3 color=mix(meadowCool,meadowWarm,smoothstep(-.26,.30,bloom+patchColor.z*.16));
 color=mix(color,meadowOchre,smoothstep(.04,.34,bloom2)*.46);
 // Subtle watercolor backrun pigment ring & granulation into cold-press paper valleys
 color*=1.0+grain*.36-backrun-(0.5-paperGrain)*.10;
 color+=dot(slope.xz,vec2(.13,.09))-.036*(1.-slope.y);

 // Tiny painted grass-blade stipples & buttercup/daisy flecks scattered softly in the meadow
 float bladeNoise=vnoise(p*11.5+vec2(bloom*2.2,wash*2.2));
 float bladeTick=smoothstep(.76,.90,bladeNoise)*grass*smoothstep(.12,.48,rim)*(1.-smoothstep(.05,.4,stamp.r));
 color=mix(color,vec3(.56,.63,.40),bladeTick*.24);
 float dab=vnoise(p*5.6+vec2(2.3,7.1));
 float dabSpot=smoothstep(.84,.94,dab)*grass*smoothstep(.15,.5,rim)*(1.-smoothstep(.05,.4,stamp.r));
 color=mix(color,vec3(.99,.96,.82),dabSpot*.46);

 // Lush mossy riverbank watercolor glaze hugging the water's edge
 color=mix(color,vec3(.595,.662,.455)*(1.+grain*.32),(1.-bank)*.78);

 // Warm sandstone-cream winding dirt path with organic wet-edge sepia bleed
 float pathMask=smoothstep(.07,.86,stamp.r);
 float pathRim=smoothstep(.03,.26,stamp.r)*(1.-smoothstep(.26,.65,stamp.r));
 color=mix(color,vec3(.968,.888,.742)*(1.+grain*.26-(0.5-paperGrain)*.07),pathMask);
 color=mix(color,vec3(.70,.58,.44),pathRim*.38);

 // Soft Beatrix Potter periwinkle-lavender dappled tree & cottage watercolor shadow glazes
 color=mix(color,vec3(.548,.598,.742)*(1.+grain*.20),clamp(stamp.g*.66,0.,1.));
 color-=stamp.b*.11;

 // Flowing watercolor brook: 5-tap smoothed flow field (eliminates tile-boundary seams!)
 // with world-space dual-phase advection. Quiet slate-cerulean wash.
 vec2 fC=texture2D(current,uv).gb*2.-1.;
 vec2 fR=texture2D(current,uv+vec2(.018,0.)).gb*2.-1.;
 vec2 fL=texture2D(current,uv-vec2(.018,0.)).gb*2.-1.;
 vec2 fU=texture2D(current,uv+vec2(0.,.018)).gb*2.-1.;
 vec2 fD=texture2D(current,uv-vec2(0.,.018)).gb*2.-1.;
 vec2 flowRaw=(fC*2.+fR+fL+fU+fD)/6.+vec2(-.16,.34);
 vec2 flow=normalize(flowRaw+vec2(.0001));

 // Smooth world-space dual-phase advection (zero basis-rotation phase jumps!)
 float ph0=fract(seconds*.24);
 float ph1=fract(seconds*.24+.5);
 float blendPh=abs(ph0*2.-1.);
 vec2 uv0=p*1.05-flow*(ph0*2.1);
 vec2 uv1=p*1.05-flow*(ph1*2.1)+vec2(4.7,-3.1);
 float n0=fbm(uv0+vec2(bloom*.65,wash*.65));
 float n1=fbm(uv1+vec2(bloom*.65,wash*.65));
 // Fade each phase to zero at its own wrap point.
 float streakA=mix(n0,n1,blendPh);
 float f0=fbm(uv0*2.15+vec2(streakA*1.35,-streakA*.9));
 float f1=fbm(uv1*2.15+vec2(streakA*1.35,-streakA*.9));
 float streakB=mix(f0,f1,blendPh);

 // Quiet transparent slate / cerulean. Wide ramps so the shallows ease into the bank.
 vec3 streamDeep=vec3(.44,.55,.65);
 vec3 streamMid=vec3(.58,.69,.77);
 vec3 streamShallow=vec3(.75,.83,.83);
 vec3 stream=mix(streamDeep,streamMid,smoothstep(.0,.42,shore));
 stream=mix(stream,streamShallow,smoothstep(.06,.50,shore));
 stream=mix(stream,vec3(.70,.78,.74),smoothstep(.38,.505,shore)*.82);
 // Paper lifts through the glaze, more in the shallows than in the channel.
 stream+=(paperGrain-.5)*mix(.03,.09,smoothstep(.05,.46,shore));
 stream*=1.+grain*.09-(.5-paperGrain)*.04;
 stream+=(streakA-.5)*.028;
 // Soft turf undercut: a value shift, not a hard stripe.
 float undercut=smoothstep(.36,.46,shore)*(1.-smoothstep(.472,.505,shore));
 stream=mix(stream,vec3(.40,.48,.54),undercut*.18);

 // Sparse paper glints on advected crests. They follow the flow and pause with seconds.
 float channel=1.-smoothstep(.14,.36,shore);
 // Short broken highlights on the sides of moving crests. Keep the
 // narrow marks legible when the camera pulls back.
 float crest=streakB+.08*(streakA-.46);
 float feather=max(.009,fwidth(crest));
 float lift=1.-smoothstep(.006,.011+feather,abs(crest-.56));
 float paperGlint=channel*lift*smoothstep(.45,.57,streakA)*smoothstep(.44,.64,bladeNoise);
 float reach=vBridgeShade;
 float bridgeGlint=channel*smoothstep(.56,.78,streakB)*smoothstep(.50,.74,streakA);
 stream=mix(stream,vec3(.32,.39,.46),reach*(.24+.42*smoothstep(.28,.66,streakA)));
 float glint=mix(max(paperGlint,bridgeGlint*reach),bridgeGlint*reach,dusk);
 stream=mix(stream,vec3(.97,.96,.94),glint*mix(.44,.58,dusk));

 color=mix(stream,color,grass);

 // Broken sepia nib on the damp bank. World-space chips, darker where the span meets the water.
 float damp=smoothstep(.40,.458,shore)*(1.-smoothstep(.472,.504,shore));
 float along=vnoise(p*1.6+flow*1.8);
 float fray=vnoise(p*6.4+vec2(2.2,-4.4));
 float dash=smoothstep(.42,.66,along)*smoothstep(.24,.52,fray);
 float pen=damp*dash*mix(.42,1.,smoothstep(.41,.49,shore));
 pen=min(1.,pen*(1.+reach*.75));
 color=mix(color,mix(vec3(.30,.27,.24),vec3(.22,.25,.30),reach),pen*.64);

 // Warm scalloped watercolor parchment wash rim around the floating island
 float rimEdge=smoothstep(0.,.17,rim);
 float rimPool=exp(-pow((rim-.09)*14.,2.))*.07;
 color=mix(vec3(.86,.77,.61)*(1.+grain*.28),color,rimEdge);
 color*=1.0-rimPool;
 color*=mix(vec3(1.),vec3(.54,.57,.76),dusk);
 color+=vec3(.52,.295,.082)*vDoorLight*dusk*grass;
 gl_FragColor=vec4(color,1.);
}`;


// Small grouped pen strokes on the bank and the grass. One merged draw.
export function meadowInk(world:VillageWorld,field:VillageField){
 const scatter=seeded(world.seed+113);
 const river=watercourse(world);
 const p=new Paint();
 const grass:number[]=[];
 const [ox,oz]=gridToWorldXZ(0,0,world.width,world.height);
 for(let n=0;n<1150;n++){
 const random=seeded(world.seed+n*151);
 const x=scatter()*world.width-world.width/2,z=scatter()*world.height-world.height/2;
 const u=x-ox,v=z-oz;
 const tile=getTileAt(world,Math.round(u),Math.round(v));
 const cover=river(u,v,tile.terrain==="water"?0:1);
 const radius=Math.hypot(x,z);
 if(tile.hasPath||cover<.69||radius>8.85)continue;
 const bank=cover<.95||radius>8.43;
 if(!bank&&random()<.79)continue;
 for(let k=0;k<7;k++){
 const px=x+random()*.18-.09,pz=z+random()*.14-.07;
 const y=Math.max(.235,field.sampleHeight(px,pz));
 const h=(bank?.122:.076)*(.35+random());
 grass.push(px-.009,y-.005,pz,px+.009,y,pz,px+(k-3)*h*.23,y+h,pz-.015);
 }
 }
 const blades=new T.BufferGeometry();
 blades.setAttribute("position",new T.Float32BufferAttribute(grass,3));
 p.add(blades,"#aaa46a");

 for(const b of Object.values(world.buildings)){
 if(b.kind!=="cottage")continue;
 const random=seeded(world.seed+b.gx*79+b.gz);
 // A short fence runs down the empty side of a doorstep, giving way
 // to any path, building, planting or wall the player draws there.
 const side=b.rotation>=2?1:-1;
 const clear=[1,2,3].every(i=>{
 const gx=b.gx+side*i,gz=b.gz+i+1;
 const t=getTileAt(world,gx,gz);
 return t.terrain==="meadow"&&!t.hasPath&&!t.hasWall&&t.foliage==="none"&&!Object.values(world.buildings).some(o=>o.gx===gx&&o.gz===gz);
 });
 if(!clear)continue;
 const [x,z]=gridToWorldXZ(b.gx,b.gz,world.width,world.height);
 let last:T.Vector3|undefined;
 for(let i=0;i<6;i++){
 const d=.91+.4*i;
 const a=new T.Vector3(x+side*d,0,z+d+1);
 a.y=field.sampleHeight(a.x,a.z);
 p.rod("#87664c",a.toArray(),[a.x+.012,a.y+.32+random()*.06,a.z],.036,.028,6);
 p.rod("#d8b886",[a.x+.024,a.y,a.z+.015],[a.x+.03,a.y+.32,a.z+.015],.011);
 if(last)for(const h of [.085,.246]){
 p.rod("#89664e",[a.x,a.y+h,a.z],[last.x,last.y+h,last.z],.021);
  p.rod("#e3c59b",[a.x,a.y+h+.014,a.z],[last.x,last.y+h+.014,last.z],.012);
 }
 last=a;
 }
 }
 return p.finish();
}

export interface RimWaterfallSpec {
  key: string;
  x: number;
  y: number;
  z: number;
  outX: number;
  outZ: number;
  width: number;
}

/**
 * Finds the exact organic rim radius of the floating island at angle `theta`,
 * matching `meadowSurface`'s 8.93 base radius plus any reclaimed outer land tiles.
 */
function sampleIslandRimRadius(
  world: VillageWorld,
  theta: number,
  outerLand: Array<{ x: number; z: number; r: number }>
): number {
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const bx = cos * 8.93;
  const bz = sin * 8.93;
  let r =
    8.91 +
    0.04 * Math.sin(bz * 8 + bx * 9) +
    0.05 * Math.sin(bz * 4 - bx * 5) +
    0.09 * Math.sin(theta * 5 + 0.6) +
    0.05 * Math.cos(theta * 9 - 1.2);
  for (const tile of outerLand) {
    const proj = tile.x * cos + tile.z * sin;
    if (proj <= 0) continue;
    const perp = Math.abs(-tile.x * sin + tile.z * cos);
    if (perp < 0.72) {
      const bump = proj + Math.sqrt(Math.max(0, 0.52 - perp * perp * 0.9));
      if (bump > r) r = bump;
    }
  }
  return r;
}

/**
 * Extracts an ordered world-space centerline `[x, z]` along the interior brook
 * from its upstream spring (`min gz`) down to its downstream rim mouth (`max gz`).
 * Ignores open ocean tiles outside the island.
 */
export function collectBrookCenterline(
  world: VillageWorld
): Array<[number, number]> {
  const rows: Array<{ gz: number; wx: number; wz: number }> = [];
  for (let gz = 1; gz < world.height - 1; gz++) {
    let sumX = 0;
    let sumZ = 0;
    let count = 0;
    for (let gx = 1; gx < world.width - 1; gx++) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain !== "water") continue;
      const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
      if (Math.hypot(wx, wz) > 8.65) continue;
      // Must be an interior brook channel (land on opposite sides or >= 3 surrounding land cells)
      const ewBanks =
        getTileAt(world, gx - 1, gz).terrain !== "water" &&
        getTileAt(world, gx + 1, gz).terrain !== "water";
      const nsBanks =
        getTileAt(world, gx, gz - 1).terrain !== "water" &&
        getTileAt(world, gx, gz + 1).terrain !== "water";
      let landNeighbors = 0;
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dz === 0) continue;
          if (getTileAt(world, gx + dx, gz + dz).terrain !== "water") {
            landNeighbors += 1;
          }
        }
      }
      if (!ewBanks && !nsBanks && landNeighbors < 3) continue;
      sumX += wx;
      sumZ += wz;
      count += 1;
    }
    if (count > 0) {
      rows.push({ gz, wx: sumX / count, wz: sumZ / count });
    }
  }
  return rows.map((r) => [r.wx, r.wz]);
}

/**
 * Hand-sculpted Beatrix Potter watercolor floating island underside:
 * - Smooth recessed warm-umber rock core (deep crevice shadow, zero sky gaps)
 * - Two staggered tiers of chunky, rounded Lake District limestone cliff slabs
 *   with crisp sepia ink seams and warm cream-buff sunlit faces
 * - Soft overhanging mossy turf cushions along the top lip
 * - Delicate cascading leafy ivy garlands and tiny crooked crevice rootlets
 * - Cleanly notched where the downstream brook waterfall pours over the rim.
 */
export function floatingIslandUnderside(
  world: VillageWorld,
  field: VillageField
): T.BufferGeometry {
  const p = new Paint();
  const random = seeded(world.seed + 4099);
  const waterfalls = collectRimWaterfalls(world, field);

  const outerLand: Array<{ x: number; z: number; r: number }> = [];
  for (let gz = 0; gz < world.height; gz++) {
    for (let gx = 0; gx < world.width; gx++) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water" && !tile.hasPath) continue;
      const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
      const r = Math.hypot(wx, wz);
      if (r > 8.6) outerLand.push({ x: wx, z: wz, r });
    }
  }

  // Helper: distance from a world `(x, z)` rim point to any brook waterfall mouth
  const nearWaterfall = (x: number, z: number, pad: number): boolean =>
    waterfalls.some((wf) => Math.hypot(x - wf.x, z - wf.z) < pad);

  // 1. Smooth recessed warm-umber inner rock core (forms dark crevices between slabs, zero zigzags)
  const coreSegs = 64;
  const coreTiers = [
    { rScale: 0.945, y: 0.14, col: "#9e8e79" },
    { rScale: 0.905, y: -0.68, col: "#8d7e6f" },
    { rScale: 0.78, y: -1.58, col: "#7e7168" },
    { rScale: 0.52, y: -2.45, col: "#746a68" },
    { rScale: 0.24, y: -3.08, col: "#6e6870" },
  ];
  const corePts: Array<Array<[number, number, number]>> = [];
  const coreCols: Array<T.Color> = coreTiers.map((t) => new T.Color(t.col));

  for (let tIdx = 0; tIdx < coreTiers.length; tIdx++) {
    const tier = coreTiers[tIdx]!;
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i < coreSegs; i++) {
      const a = (i / coreSegs) * Math.PI * 2;
      const rimR = sampleIslandRimRadius(world, a, outerLand);
      // Gentle broad organic lobes (frequency 2 & 3 only — never sawtooth!)
      const gentle =
        1 + 0.04 * Math.sin(a * 2 + 0.4) + 0.03 * Math.cos(a * 3 - 0.8);
      const r = rimR * tier.rScale * gentle;
      const drift = (tIdx / coreTiers.length) * (tIdx / coreTiers.length);
      pts.push([
        Math.cos(a) * r + drift * 0.45,
        tier.y + Math.sin(a * 3 + 0.7) * 0.12 * (tIdx / coreTiers.length),
        Math.sin(a) * r + drift * 0.22,
      ]);
    }
    corePts.push(pts);
  }

  const positions: number[] = [];
  const colors: number[] = [];
  const pushTri = (
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    ca: T.Color,
    cb: T.Color,
    cc: T.Color
  ) => {
    positions.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    colors.push(ca.r, ca.g, ca.b, cb.r, cb.g, cb.b, cc.r, cc.g, cc.b);
  };

  for (let tIdx = 0; tIdx < coreTiers.length - 1; tIdx++) {
    const top = corePts[tIdx]!;
    const bot = corePts[tIdx + 1]!;
    const cTop = coreCols[tIdx]!;
    const cBot = coreCols[tIdx + 1]!;
    for (let i = 0; i < coreSegs; i++) {
      const next = (i + 1) % coreSegs;
      pushTri(top[i]!, bot[i]!, bot[next]!, cTop, cBot, cBot);
      pushTri(top[i]!, bot[next]!, top[next]!, cTop, cBot, cTop);
    }
  }
  const keelApex: [number, number, number] = [0.55, -3.42, 0.28];
  const keelCol = new T.Color("#6c6773");
  const lastCore = corePts[corePts.length - 1]!;
  const lastCol = coreCols[coreCols.length - 1]!;
  for (let i = 0; i < coreSegs; i++) {
    const next = (i + 1) % coreSegs;
    pushTri(lastCore[i]!, keelApex, lastCore[next]!, lastCol, keelCol, lastCol);
  }

  const coreGeo = new T.BufferGeometry();
  coreGeo.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  coreGeo.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  coreGeo.computeVertexNormals();

  // 2. Upper Tier: 30 craggy, stratified Lake District limestone cliff crags right under the turf
  const upperCliffPalette = {
    top: "#ecdcb9",
    mid: "#d9bc8e",
    side: "#b3845a",
    shade: "#887e75",
    moss: "#aec070",
  };
  const upperCount = 30;
  for (let i = 0; i < upperCount; i++) {
    const a = (i / upperCount) * Math.PI * 2 + (random() - 0.5) * 0.04;
    const rimR = sampleIslandRimRadius(world, a, outerLand);
    const rx = Math.cos(a) * (rimR - 0.48);
    const rz = Math.sin(a) * (rimR - 0.48);
    if (nearWaterfall(rx, rz, 0.95)) continue;

    const topY = Math.max(0.18, field.sampleHeight(rx, rz));
    const slabW = (1.65 + random() * 0.65) * 0.56;
    const slabH = (1.25 + random() * 0.55) * 0.58;
    const slabD = (1.15 + random() * 0.45) * 0.55;
    const tiltIn = 0.12 + random() * 0.14;
    const roll = (random() - 0.5) * 0.14;

    const crag = buildSculptedRockGeometry(slabW, slabH, slabD, 500 + i * 17, {
      detail: 1,
      mossTop: i % 3 === 0,
      flatBottom: false,
      palette: upperCliffPalette,
    });
    crag.rotateZ(roll);
    crag.rotateX(tiltIn);
    crag.rotateY(-a + Math.PI / 2);
    crag.translate(rx, topY - slabH * 0.88 - 0.08, rz);
    p.raw(crag);

    // Secondary stepped limestone shoulder ledge on alternating crags
    if (i % 2 === 0) {
      const subR = rimR - 0.34;
      const ledge = buildSculptedRockGeometry(
        slabW * 0.6,
        slabH * 0.54,
        slabD * 0.64,
        900 + i * 23,
        {
          detail: 1,
          mossTop: false,
          flatBottom: false,
          palette: upperCliffPalette,
        }
      );
      ledge.rotateZ(-roll);
      ledge.rotateX(tiltIn + 0.08);
      ledge.rotateY(-a + Math.PI / 2 + 0.12);
      ledge.translate(
        Math.cos(a + 0.05) * subR,
        topY - 0.52 - random() * 0.25,
        Math.sin(a + 0.05) * subR
      );
      p.raw(ledge);
    }
  }

  // 3. Lower Tier: 20 tapering weathered sandstone & slate-umber cliff crags toward the keel
  const lowerCliffPalette = {
    top: "#d6c09d",
    mid: "#bda383",
    side: "#9b7b60",
    shade: "#7c7470",
  };
  const lowerCount = 20;
  for (let i = 0; i < lowerCount; i++) {
    const a = ((i + 0.5) / lowerCount) * Math.PI * 2 + (random() - 0.5) * 0.08;
    const rimR = sampleIslandRimRadius(world, a, outerLand);
    const rad = rimR * (0.68 + random() * 0.11);
    const rx = Math.cos(a) * rad + 0.18;
    const rz = Math.sin(a) * rad + 0.1;
    if (nearWaterfall(rx, rz, 0.85)) continue;

    const slabW = (1.45 + random() * 0.6) * 0.54;
    const slabH = (1.05 + random() * 0.52) * 0.56;
    const slabD = (1.15 + random() * 0.45) * 0.54;
    const lowerCrag = buildSculptedRockGeometry(slabW, slabH, slabD, 1400 + i * 29, {
      detail: 1,
      flatBottom: false,
      palette: lowerCliffPalette,
    });
    lowerCrag.rotateZ((random() - 0.5) * 0.18);
    lowerCrag.rotateX(0.34 + random() * 0.16);
    lowerCrag.rotateY(-a + Math.PI / 2);
    lowerCrag.translate(rx, -1.65 - random() * 0.48, rz);
    p.raw(lowerCrag);
  }

  // 4. Deep Keel Stones: 6 chunky weathered slate-umber underside boulders forming an asymmetric keel
  const keelPalette = {
    top: "#b6a48e",
    mid: "#9e8e7e",
    side: "#86776c",
    shade: "#6f6a70",
  };
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    const rad = 2.1 + random() * 1.1;
    const keelStone = buildSculptedRockGeometry(
      (1.6 + random() * 0.5) * 0.52,
      (1.05 + random() * 0.4) * 0.54,
      (1.4 + random() * 0.5) * 0.52,
      1900 + i * 31,
      {
        detail: 1,
        flatBottom: false,
        palette: keelPalette,
      }
    );
    keelStone.rotateZ((random() - 0.5) * 0.25);
    keelStone.rotateX(0.42);
    keelStone.rotateY(-a);
    keelStone.translate(
      Math.cos(a) * rad + 0.45,
      -2.55 - random() * 0.45,
      Math.sin(a) * rad + 0.2
    );
    p.raw(keelStone);
  }

  // 5. Lush Overhanging Mossy Turf Cushions along the cliff crest (soft organic lip!)
  const turfCols = ["#b8c582", "#a9ba75", "#c3cc8b", "#9eb16d"];
  const turfCount = 46;
  for (let i = 0; i < turfCount; i++) {
    const a = (i / turfCount) * Math.PI * 2 + (random() - 0.5) * 0.04;
    const rimR = sampleIslandRimRadius(world, a, outerLand);
    const tx = Math.cos(a) * (rimR - 0.16);
    const tz = Math.sin(a) * (rimR - 0.16);
    if (nearWaterfall(tx, tz, 1.05)) continue;
    const ty = Math.max(0.2, field.sampleHeight(tx, tz));
    p.oval(
      turfCols[i % turfCols.length]!,
      [tx, ty - 0.12 - random() * 0.04, tz],
      [0.52 + random() * 0.28, 0.16 + random() * 0.07, 0.36 + random() * 0.16],
      [0.12, -a + Math.PI / 2, (random() - 0.5) * 0.12],
      7
    );
  }

  // 6. 4 Trailing Leafy Ivy Garlands draping gracefully down the front/side limestone crevices
  const ivyCols = ["#8ea361", "#7c9455", "#a3b572", "#6e864b"];
  const ivyAngles = [0.35, 0.92, 1.85, 2.75];
  for (let g = 0; g < ivyAngles.length; g++) {
    const a = ivyAngles[g]! + (random() - 0.5) * 0.18;
    const rimR = sampleIslandRimRadius(world, a, outerLand);
    const ix = Math.cos(a) * (rimR - 0.12);
    const iz = Math.sin(a) * (rimR - 0.12);
    if (nearWaterfall(ix, iz, 1.25)) continue;
    const topY = Math.max(0.2, field.sampleHeight(ix, iz)) - 0.1;

    // 2–3 graceful curved vine strands per garland with clustered watercolor leaves
    for (let strand = 0; strand < 2; strand++) {
      const sa = a + (strand - 0.5) * 0.07;
      const sx = Math.cos(sa) * (rimR - 0.08);
      const sz = Math.sin(sa) * (rimR - 0.08);
      const len = 0.85 + random() * 0.85;
      const pts: Array<[number, number, number]> = [];
      const steps = 6;
      for (let k = 0; k <= steps; k++) {
        const u = k / steps;
        const tuck = u * u * 0.42;
        const wiggle = Math.sin(u * Math.PI * 2 + strand * 1.8) * 0.14;
        const px = sx - Math.cos(sa) * tuck - Math.sin(sa) * wiggle;
        const py = topY - u * len;
        const pz = sz - Math.sin(sa) * tuck + Math.cos(sa) * wiggle;
        pts.push([px, py, pz]);
        if (k >= 1) {
          p.oval(
            ivyCols[(g + k + strand) % ivyCols.length]!,
            [px + (random() - 0.5) * 0.06, py, pz + (random() - 0.5) * 0.06],
            [0.095, 0.055, 0.075],
            [0.3, sa, (random() - 0.5) * 0.6],
            6
          );
        }
      }
      p.line("#6c7d4a", pts, 0.018, 6);
    }
  }

  // 7. Tiny Crooked Forked Sepia Rootlets tucked naturally into lower rock crevices (never straight poles!)
  const rootCol = "#6f5844";
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.25 + (random() - 0.5) * 0.2;
    const rimR = sampleIslandRimRadius(world, a, outerLand);
    const rad = rimR * (0.76 + random() * 0.12);
    const rx = Math.cos(a) * rad;
    const rz = Math.sin(a) * rad;
    if (nearWaterfall(rx, rz, 1.1)) continue;
    const y0 = -1.25 - random() * 0.65;
    const mid: [number, number, number] = [
      rx + Math.cos(a) * 0.06 + (random() - 0.5) * 0.12,
      y0 - 0.22 - random() * 0.14,
      rz + Math.sin(a) * 0.06 + (random() - 0.5) * 0.12,
    ];
    const tipA: [number, number, number] = [
      mid[0] - Math.cos(a) * 0.08 + (random() - 0.5) * 0.16,
      mid[1] - 0.18 - random() * 0.14,
      mid[2] - Math.sin(a) * 0.08 + (random() - 0.5) * 0.16,
    ];
    const tipB: [number, number, number] = [
      mid[0] + (random() - 0.5) * 0.2,
      mid[1] - 0.14 - random() * 0.12,
      mid[2] + (random() - 0.5) * 0.2,
    ];
    p.line(rootCol, [[rx, y0, rz], mid, tipA], 0.017, 4);
    p.line(rootCol, [mid, tipB], 0.012, 3);
  }

  const slabsGeo = p.finish();
  const merged = mergeGeometries([coreGeo, slabsGeo], false);
  coreGeo.dispose();
  slabsGeo.dispose();
  return merged;
}

/**
 * Finds the single downstream brook exit mouth on the floating island's rim
 * (using the actual interior brook centerline, never outer ocean tiles)
 * so one hero watercolor waterfall pours gracefully into the clouds below.
 */
export function collectRimWaterfalls(
  world: VillageWorld,
  field: VillageField
): RimWaterfallSpec[] {
  const centerline = collectBrookCenterline(world);
  if (centerline.length < 2) return [];

  // Downstream exit is the highest-Z (front-facing) end of the interior brook
  const last = centerline[centerline.length - 1]!;
  const prev = centerline[centerline.length - 2]!;
  // Blend radial outward direction with the brook's downstream tangent for a natural spill angle
  const radLen = Math.max(0.001, Math.hypot(last[0], last[1]));
  const tanLen = Math.max(0.001, Math.hypot(last[0] - prev[0], last[1] - prev[1]));
  let outX = (last[0] / radLen) * 0.72 + ((last[0] - prev[0]) / tanLen) * 0.28;
  let outZ = (last[1] / radLen) * 0.72 + ((last[1] - prev[1]) / tanLen) * 0.28;
  const outLen = Math.max(0.001, Math.hypot(outX, outZ));
  outX /= outLen;
  outZ /= outLen;

  // Position cleanly at the outer rim along the brook's exit bearing
  const rimR = 8.76;
  const x = (last[0] / radLen) * rimR;
  const z = (last[1] / radLen) * rimR;
  const y = Math.min(-0.02, field.sampleHeight(x, z));

  return [
    {
      key: `waterfall-mouth-${Math.round(x * 10)}-${Math.round(z * 10)}`,
      x,
      y,
      z,
      outX,
      outZ,
      width: 1.38,
    },
  ];
}
