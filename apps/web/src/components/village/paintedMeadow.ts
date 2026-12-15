import { surfaceY } from "./waterfront";
import { bakeDoorstepLight } from "./doorsteps";
import * as T from "three";
import {getTileAt, gridToWorldXZ, tileKey, type DerivedVillageFeatures, type VillageWorld} from "@blocks/core";
import {Paint,seeded} from "./crossing/paint";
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
 const isBridge=(x:number,z:number)=>{
 const t=getTileAt(world,x,z);
 return t.terrain==="water"&&t.hasPath;
 };
 const nearBridge=(x:number,z:number)=>
 isBridge(x,z)||isBridge(x+1,z)||isBridge(x-1,z)||isBridge(x,z+1)||isBridge(x,z-1);
 const bend=(x:number,z:number)=>{
 if(buildings.has(tileKey(x,z))||nearBridge(x,z))return {x,z};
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
 // Let a mature willow grow alongside a cottage or founding town hall close to water.
 const cottage=Object.values(world.buildings).some(
  b=>(b.kind==="cottage"||b.kind==="town_center")&&b.gx===gx-1&&b.gz===gz+1
 );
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
 return (x:number,z:number,cover:number,course?:T.Vector2)=>{
 course?.set(0,0);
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
 // Signed distance across the winding brook and confidence in its banks.
 course?.set((x-curve)/half,mix);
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

const BROOK_SURFACE_Y = -0.035;

// Grow shoulders outside the playable circle. Pin the outlet so the
// falling sheet always starts inside the last stretch of brook.
function headland(angle: number, mouth?: RimWaterfallSpec) {
  const distance = mouth
    ? Math.hypot(
        8.93 * Math.cos(angle) - mouth.x,
        8.93 * Math.sin(angle) - mouth.z
      )
    : 4;
  const shoulder =
    0.38 +
    0.3 * Math.sin(3 * angle - 0.7) +
    0.19 * Math.cos(7 * angle + 0.3) +
    0.135 * Math.sin(12 * angle - 0.6) +
    0.07 * Math.sin(18 * angle);
  return (
    8.93 + Math.max(0, shoulder) * T.MathUtils.smoothstep(distance, 0.9, 2.1)
  );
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
 const mouth=collectRimWaterfalls(world)[0];
 const course=new T.Vector2();
 const currents=new T.BufferAttribute(new Float32Array(pos.count*3),3);
 const [ox,oz]=gridToWorldXZ(0,0,world.width,world.height);
 for(let i=0;i<pos.count;i++){
 const x=pos.getX(i),z=pos.getZ(i);
 const u=x-ox,v=z-oz;
 let weight=0,total=0,rim=headland(Math.atan2(z,x),mouth)-Math.hypot(x,z)+.034*Math.sin(z*8+x*9)+.042*Math.sin(z*4-x*5);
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
 const inner=river(u,v,sample+edge*Math.min(.36,sample*.86),course);
 // Shorten the distance in flow space near the outlet. A constant phase
 // speed then carries each ripple faster as it approaches the fall.
 const approach=mouth?Math.max(0,2.1+z-mouth.z):0;
 currents.setXYZ(i,course.x,course.y,z-.12*approach*approach);
 // Outside the original board, continue the grass to the cut edge.
 const apron=T.MathUtils.smoothstep(Math.hypot(x,z),8.58,8.96);
 const clear=mouth?T.MathUtils.smoothstep(Math.hypot(x-mouth.x,z-mouth.z),.66,1.04):1;
 const cover=T.MathUtils.lerp(inner,1,apron*clear);
 const height=field.sampleHeight(x,z);
 const y=T.MathUtils.lerp(BROOK_SURFACE_Y,Math.max(.236,height),T.MathUtils.smoothstep(cover,.41,.77));
 pos.setY(i,y);
 masks.setXYZ(i,cover,rim,height);
 }
 surface.computeVertexNormals();
 surface.setAttribute("pigment",masks);
 surface.setAttribute("course",currents);
 surface.setAttribute("bridgeShade",bridgeShade(surface,bridges));
 bakeDoorstepLight(surface, Object.values(world.buildings));
 return surface;
}

export const groundVertex=`
attribute vec3 pigment;
attribute vec3 course;
attribute float doorLight;
attribute float bridgeShade;
varying vec3 patchColor;
varying vec3 vCourse;
varying float vDoorLight;
varying float vBridgeShade;
varying vec3 point;
varying vec3 slope;
void main(){
 vCourse=course;
 vBridgeShade=bridgeShade;
 point=position;vDoorLight=doorLight;patchColor=pigment;slope=normal;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;

export const groundFragment=`
varying vec3 patchColor;
varying vec3 vCourse;
varying float vDoorLight;
varying float vBridgeShade;
varying vec3 point;
varying vec3 slope;
uniform sampler2D paper;
uniform sampler2D marks;
uniform sampler2D meadow;
uniform float meadowStrength;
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

 // Keep the pen studies anchored to the island. Pool the olive wash
 // near the bank and at the lip, leaving sunlit clearings between.
 vec2 studyUV=vec2(p.x,-p.y)*.145+vec2(wash,bloom2)*.058;
 vec3 study=sqrt(texture2D(meadow,studyUV).rgb);
 float rough=max(1.-smoothstep(.5,2.35,rim),1.-smoothstep(.54,.92,shore));
 float clump=smoothstep(-.13,.16,wash+.52*bloom2);
 color=mix(color,study*vec3(1.09,1.05,1.02),meadowStrength*(.39+.23*clump+.21*rough));
 color+=vec3(.066,.035,-.047)*smoothstep(-.15,.18,bloom);
 color-=vec3(.12,.094,.10)*rough*clump;

 // Tiny painted grass-blade stipples & buttercup/daisy flecks scattered softly in the meadow
 float bladeNoise=vnoise(p*11.5+vec2(bloom*2.2,wash*2.2));
 float bladeTick=smoothstep(.76,.90,bladeNoise)*grass*smoothstep(.12,.48,rim)*(1.-smoothstep(.05,.4,stamp.r));
 color=mix(color,vec3(.56,.63,.40),bladeTick*.24);
 float dab=vnoise(p*5.6+vec2(2.3,7.1));
 float dabSpot=smoothstep(.84,.94,dab)*grass*smoothstep(.15,.5,rim)*(1.-smoothstep(.05,.4,stamp.r));
 color=mix(color,vec3(.99,.96,.82),dabSpot*.46);

 // Lush mossy riverbank watercolor glaze hugging the water's edge
 color=mix(color,vec3(.595,.662,.455)*(1.+grain*.32),(1.-bank)*.78);

 // Warm hand-painted sandstone-gravel path with organic grassy verge bleed & cobble stippling
 float pathJitter=(wash-.5)*.14+(bloom2-.5)*.08;
 float pathField=clamp(stamp.r+pathJitter*smoothstep(.04,.55,stamp.r)*(1.-smoothstep(.55,.95,stamp.r)),0.,1.);
 float pathMask=smoothstep(.12,.84,pathField);
 float pathRim=smoothstep(.04,.28,pathField)*(1.-smoothstep(.28,.68,pathField));
 float pebbleA=vnoise(p*8.2+vec2(1.4,3.7));
 float pebbleB=vnoise(p*17.4+vec2(5.1,2.2));
 float cobbleSpot=smoothstep(.66,.86,pebbleA);
 float inkFleck=smoothstep(.82,.94,pebbleB);
 vec3 pathBase=mix(vec3(.922,.846,.698),vec3(.962,.902,.768),smoothstep(.25,.75,wash));
 pathBase=mix(pathBase,vec3(.845,.762,.628),cobbleSpot*.34);
 pathBase=mix(pathBase,vec3(.64,.53,.41),inkFleck*.24);
 pathBase*=1.+grain*.24-(0.5-paperGrain)*.08;
 color=mix(color,pathBase,pathMask);
 color=mix(color,vec3(.66,.57,.42),pathRim*.34);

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
 float ph0=fract(seconds*.15);
 float ph1=fract(seconds*.15+.5);
 float blendPh=smoothstep(0.,1.,abs(ph0*2.-1.));
 vec2 uv0=p*1.05-flow*(ph0*2.1);
 vec2 uv1=p*1.05-flow*(ph1*2.1)+vec2(4.7,-3.1);
 float n0=fbm(uv0+vec2(bloom*.65,wash*.65));
 float n1=fbm(uv1+vec2(bloom*.65,wash*.65));
 // Fade each phase to zero at its own wrap point.
 float streakA=mix(n0,n1,blendPh);
 float f0=fbm(uv0*2.15+vec2(streakA*1.35,-streakA*.9));
 float f1=fbm(uv1*2.15+vec2(streakA*1.35,-streakA*.9));
 float streakB=mix(f0,f1,blendPh);

 // Narrow reaches have a continuous coordinate from bank to bank.
 // Bend short trails around the slower shallows. Unlike the fallback
 // flow field these strokes travel across tile boundaries without fading.
 float lane=vCourse.x;
 float alongBrook=vCourse.z-.28*seconds+.18*lane*lane;
 float curlNoise=vnoise(vec2(lane*2.,alongBrook*2.4));
 vec2 ripple=vec2(lane*5.+.67*curlNoise,alongBrook*2.9+.29*curlNoise);
 float eddy=vnoise(ripple);
 float brook=smoothstep(.12,.94,vCourse.y);
 streakA=mix(streakA,.29+.4*curlNoise,brook);
 streakB=mix(streakB,.22+.52*eddy,brook);

 // Quiet transparent slate / cerulean. Wide ramps so the shallows ease into the bank.
 vec3 streamDeep=vec3(.38,.51,.59);
 vec3 streamMid=vec3(.59,.71,.76);
 vec3 streamShallow=vec3(.75,.83,.83);
 vec3 stream=mix(streamDeep,streamMid,smoothstep(.0,.42,shore));
 stream=mix(stream,streamShallow,smoothstep(.06,.50,shore));
 stream=mix(stream,vec3(.70,.78,.74),smoothstep(.38,.505,shore)*.82);
 // Paper lifts through the glaze, more in the shallows than in the channel.
 stream+=(paperGrain-.5)*mix(.03,.09,smoothstep(.05,.46,shore));
 stream*=1.+grain*.09-(.5-paperGrain)*.04;
 stream+=(streakA-.5)*.16;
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
 float ribbon=1.-smoothstep(.008,.024+fwidth(shore),abs(shore-.28-.17*(streakB-.5)));
 float brokenEdge=ribbon*smoothstep(.48,.71,streakA)*(1.-reach);
 float glint=mix(max(max(paperGlint,brokenEdge),bridgeGlint*reach),bridgeGlint*reach,dusk);
 stream=mix(stream,vec3(.97,.96,.94),glint*mix(.78,.58,dusk));

 // Broken ribbons of unpainted paper trace the current around each bend.
 float braid=shore+.19*(streakA-.5)+.066*sin(6.*p.y+streakB*5.);
 float nibWidth=clamp(fwidth(braid)*.6,.008,.035);
 float curl=1.-smoothstep(.008,.017+nibWidth,min(abs(braid-.18),abs(braid-.34)));
 float skip=smoothstep(.44,.69,streakB+.34*wash+.19*(bladeNoise-.5));
 stream=mix(stream,vec3(.98,.97,.89),curl*skip*.86*(1.-reach));
 stream-=vec3(.095,.08,.055)*smoothstep(.32,.43,shore);
 // Little broken brushstrokes ride the current. Keep the wavering
 // shadow just upstream of the bright edge so the ripples read in Plan.
 float inkWidth=clamp(fwidth(eddy)*.45,.013,.085);
 float wave=1.-smoothstep(.016,.04+inkWidth,abs(eddy-.61));
 float wake=1.-smoothstep(.02,.066+inkWidth,abs(eddy-.49));
 float visible=brook*(1.-smoothstep(.26,.44,shore))*(1.-.8*reach);
 float gaps=smoothstep(.32,.72,curlNoise);
 stream-=vec3(.075,.061,.042)*wake*visible*gaps;
 stream=mix(stream,vec3(.98,.98,.91),wave*visible*gaps*.83);
 color=mix(stream,color,grass);
 float wetEarth=smoothstep(.46,.51,shore)*(1.-smoothstep(.54,.64,shore+.084*wash));
 color=mix(color,vec3(.56,.45,.30)+vec3(.28,.27,.23)*dab,wetEarth*.78*(1.-pathMask));

 // Broken sepia nib on the damp bank. World-space chips, darker where the span meets the water.
 float damp=smoothstep(.40,.458,shore)*(1.-smoothstep(.472,.504,shore));
 float along=vnoise(p*1.6+flow*1.8);
 float fray=vnoise(p*6.4+vec2(2.2,-4.4));
 float dash=smoothstep(.42,.66,along)*smoothstep(.24,.52,fray);
 float pen=damp*dash*mix(.42,1.,smoothstep(.41,.49,shore));
 pen=min(1.,pen*(1.+reach*.75));
 color=mix(color,mix(vec3(.30,.27,.24),vec3(.22,.25,.30),reach),pen*.64);

 // Darker turf follows the actual cut edge, including newly reclaimed land.
 float verge = (1.-smoothstep(.06,.62,rim + .28*(bladeNoise-.5))) * grass * (1.-pathMask);
 color=mix(color,vec3(.53,.59,.32)+.18*(dab-.5),verge*.68);
 float rimEdge=smoothstep(0.,.17,rim);
 float rimPool=exp(-pow((rim-.09)*14.,2.))*.07;
 color=mix(mix(stream,vec3(.48,.47,.26)*(1.+grain*.28),grass),color,rimEdge);
 color*=1.0-rimPool;
 color*=mix(vec3(1.),vec3(.54,.57,.76),dusk);
 color+=vec3(.52,.295,.082)*vDoorLight*dusk*grass;
 gl_FragColor=vec4(color,1.);
}`;


// Project across the fold in the sod, so the marks continue down its face.
export const meadowInkVertex = `
varying vec3 pigment;
varying vec3 point;
void main() {
  pigment = color;
  point = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

export const meadowInkFragment = `
uniform sampler2D meadow;
uniform float meadowStrength;
uniform float dusk;
varying vec3 pigment;
varying vec3 point;
void main() {
  vec2 uv = (point.xz - point.y * normalize(point.xz + vec2(.001))) * .32;
  vec3 wash = texture2D(meadow, uv).rgb;
  float edge = smoothstep(8., 8.7, length(point.xz));
  vec3 tint = mix(vec3(1.), vec3(.27) + wash * vec3(1.36,1.45,2.2), edge * meadowStrength);
  vec3 light = mix(vec3(1.), vec3(.26,.29,.50), dusk);
  gl_FragColor = vec4(pigment * tint * light, 1.);
  #include <colorspace_fragment>
}`;

// Roll the grass over the cut, then tuck the root layer back into the stone.
// All the blades, flowers and exposed soil share the meadow ink draw.
function addTurf(
  p: Paint,
  world: VillageWorld,
  field: VillageField,
  surface: T.PlaneGeometry
) {
  const rim = collectIslandRimSamples(world, field, 384);
  const rand = seeded(world.seed + 3721);
  const points: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  const vertex = (x: number, y: number, z: number, color: T.Color) => {
    points.push(x, y, z);
    colors.push(color.r, color.g, color.b);
    return points.length / 3 - 1;
  };
  const olive = new T.Color("#707036"),
    straw = new T.Color("#e4ca70");
  const ink = new T.Color("#51412c"),
    moss = new T.Color("#9aa64e");
  const cream = new T.Color("#fff6ce"),
    gold = new T.Color("#ffc94c");
  const rows = rim.map(({ x, z, angle, nearWaterfall }) => {
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    const y = surfaceY(surface, x, z);
    if (nearWaterfall || y < 0.13) return null;
    const patch =
      0.5 + 0.28 * Math.sin(angle * 21) + 0.22 * Math.cos(angle * 9);
    const tuft = rand() * 0.095 + patch * 0.16;
    const drop = 0.025 + rand() * 0.105 + 0.09 * patch;
    const lip = 0.15 + tuft * 0.66;
    const top = olive.clone().lerp(straw, 0.14 + 0.57 * patch + rand() * 0.22);
    const section = [
      vertex(
        x - dx * 0.23,
        surfaceY(surface, x - dx * 0.23, z - dz * 0.23) - 0.04,
        z - dz * 0.23,
        top
      ),
      vertex(x + dx * 0.055, y + tuft * 0.42, z + dz * 0.055, top),
      vertex(
        x + dx * lip,
        y - drop * 0.56,
        z + dz * lip,
        ink.clone().lerp(top, 0.25 + 0.7 * rand())
      ),
      vertex(
        x + dx * (lip - 0.02),
        y - drop - tuft * 0.8,
        z + dz * (lip - 0.02),
        ink
      ),
      vertex(
        x - dx * 0.24,
        y - 0.4 - tuft,
        z - dz * 0.24,
        new T.Color("#916541")
      ),
    ];
    for (let j = 0; j < 8; j++) {
      const t = rand() * 0.18 - 0.09,
        r = rand() * 0.52 - 0.32;
      const bx = x + dx * r - dz * t,
        bz = z + dz * r + dx * t;
      const by = surfaceY(surface, bx, bz) - (r > 0.09 ? drop * 0.62 : 0.015);
      const h = 0.06 + rand() * (0.09 + patch * 0.24);
      const lean = (rand() - 0.5) * h * 1.7;
      const tipX = bx - dz * lean + dx * 0.08,
        tipZ = bz + dx * lean + dz * 0.08;
      const tip = rand() > 0.6 ? straw : moss;
      if (j < 4) {
        const footX = x + dx * lip - dz * t,
          footZ = z + dz * lip + dx * t;
        indices.push(
          vertex(footX - dz * 0.038, y - drop * 0.46, footZ + dx * 0.038, top),
          vertex(
            footX + dz * 0.038,
            y - drop * 0.49,
            footZ - dx * 0.038,
            olive
          ),
          vertex(
            footX + dx * 0.075 - dz * lean,
            y - drop - h * 0.68,
            footZ + dz * 0.075 + dx * lean,
            olive
          )
        );
      }
      indices.push(
        vertex(bx - dz * 0.024, by, bz + dx * 0.024, ink),
        vertex(bx + dz * 0.024, by, bz - dx * 0.024, olive),
        vertex(tipX, by + h, tipZ, tip)
      );
      if (patch > 0.51 && rand() < 0.14) {
        const flower = rand() > 0.3 ? cream : gold;
        const bud = vertex(tipX, by + h + 0.047, tipZ, flower);
        for (let k = 0; k < 4; k++) {
          const a = (k * Math.PI) / 2;
          vertex(
            tipX + Math.cos(a) * 0.046,
            by + h,
            tipZ + Math.sin(a) * 0.046,
            flower
          );
          indices.push(bud, bud + k + 1, bud + ((k + 1) % 4) + 1);
        }
      }
    }
    return section;
  });
  rows.forEach((row, i) => {
    const next = rows[(i + 1) % rows.length];
    if (!row || !next) return;
    for (let j = 1; j < row.length; j++) {
      indices.push(
        row[j - 1]!,
        next[j - 1]!,
        row[j]!,
        row[j]!,
        next[j - 1]!,
        next[j]!
      );
    }
  });
  const turf = new T.BufferGeometry();
  turf.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  turf.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  turf.setIndex(indices);
  p.raw(turf);
}

// Sample the painted bank itself, including diagonal bends and ponds. Use
// its gradient to lean sedges out over the current and tuck stones below.
function addBankDetails(
  p: Paint,
  world: VillageWorld,
  surface: T.PlaneGeometry
) {
  const pos = surface.getAttribute("position");
  const mask = surface.getAttribute("pigment");
  const bridge = surface.getAttribute("bridgeShade");
  const stride = surface.parameters.widthSegments + 1;
  const rand = seeded(world.seed + 4859);
  const [ox, oz] = gridToWorldXZ(0, 0, world.width, world.height);
  const points: number[] = [],
    colors: number[] = [];
  const root = new T.Color("#484329"),
    blade = new T.Color("#828946");
  const lime = new T.Color("#c4c569"),
    straw = new T.Color("#ecd484");
  const point = (x: number, y: number, z: number, c: T.Color) => {
    points.push(x, y, z);
    colors.push(c.r, c.g, c.b);
  };
  for (let i = stride; i < pos.count - stride; i++) {
    if (
      mask.getX(i) < 0.51 ||
      mask.getX(i) > 0.64 ||
      mask.getY(i) < 0.16 ||
      bridge.getX(i) > 0.16
    )
      continue;
    const x = pos.getX(i),
      z = pos.getZ(i);
    const tile = getTileAt(world, Math.round(x - ox), Math.round(z - oz));
    if (tile.hasPath || tile.hasWall) continue;
    const patch =
      0.5 + 0.27 * Math.sin(3 * x - 2 * z) + 0.23 * Math.sin(5 * z + x);
    if (rand() > 0.16 + 0.62 * patch) continue;
    const dx = mask.getX(i - 1) - mask.getX(i + 1);
    const dz = mask.getX(i - stride) - mask.getX(i + stride);
    const length = Math.hypot(dx, dz);
    if (length < 0.06) continue;
    const nx = dx / length,
      nz = dz / length;
    const size = 0.08 + patch * 0.18;
    for (let j = 0; j < 10; j++) {
      const t = rand() - 0.5;
      const bx = x - nz * t * 0.31,
        bz = z + nx * t * 0.31;
      const y = surfaceY(surface, bx, bz) - 0.023;
      const h = size * (0.52 + rand() * 0.79);
      const lean = h * (rand() * 0.86 + 0.23);
      const tx = bx + nx * lean - nz * t * h * 1.9,
        tz = bz + nz * lean + nx * t * h * 1.9;
      const mx = bx + (tx - bx) * 0.32,
        mz = bz + (tz - bz) * 0.32,
        my = y + h * 0.78;
      const tip = rand() < 0.28 ? straw : lime;
      const w = 0.007 + rand() * 0.009;
      point(bx, y, bz, root);
      point(mx - nz * w, my, mz + nx * w, blade);
      point(mx + nz * w, my, mz - nx * w, root);
      point(mx - nz * w, my, mz + nx * w, blade);
      point(tx, y + h, tz, tip);
      point(mx + nz * w, my, mz - nx * w, blade);
    }
    if (rand() < 0.38) {
      for (let j = 0; j < 3; j++) {
        const r = 0.048 + rand() * 0.081;
        const along = (rand() - 0.5) * 0.45,
          across = 0.12 + rand() * 0.18;
        const px = x + nx * across - nz * along,
          pz = z + nz * across + nx * along;
        const y = surfaceY(surface, px, pz);
        const rock = new T.IcosahedronGeometry(r, 0).scale(1, 0.62, 0.82);
        p.add(
          rock,
          ["#a38d70", "#c8b394", "#807760"][j]!,
          [px, y, pz],
          [0.1, rand() * 6, 0.16]
        );
      }
    }
  }
  if (!points.length) return;
  const leaves = new T.BufferGeometry();
  leaves.setAttribute("position", new T.Float32BufferAttribute(points, 3));
  leaves.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  p.raw(leaves);
}

// Small grouped pen strokes on the bank and the grass. One merged draw.
export function meadowInk(world:VillageWorld,field:VillageField,surface:T.PlaneGeometry){
 const scatter=seeded(world.seed+113);
 const river=watercourse(world);
 const p=new Paint();
 addTurf(p,world,field,surface);
 addBankDetails(p,world,surface);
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
 const y=surfaceY(surface,px,pz);
 const h=(bank?.122:.076)*(.35+random());
 grass.push(px-.009,y-.005,pz,px+.009,y,pz,px+(k-3)*h*.23,y+h,pz-.015);
 }
 }
 const blades=new T.BufferGeometry();
 blades.setAttribute("position",new T.Float32BufferAttribute(grass,3));
 p.add(blades,"#aaa46a");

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
  theta: number,
  outerLand: Array<{ x: number; z: number }>,
  mouth?: RimWaterfallSpec
): number {
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  const base = headland(theta, mouth);
  const bx = cos * base;
  const bz = sin * base;
  let r =
    base +
    0.034 * Math.sin(bz * 8 + bx * 9) +
    0.042 * Math.sin(bz * 4 - bx * 5);
  for (const tile of outerLand) {
    const proj = tile.x * cos + tile.z * sin;
    if (proj <= 0) continue;
    const perp = Math.abs(-tile.x * sin + tile.z * cos);
    if (perp < 0.55) {
      const bump = proj + Math.sqrt(Math.max(0, 0.55 ** 2 - perp * perp));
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

// Each column shares its two edges with the next. The beds dip together,
// but fractures stop at bedding planes and restart at different bearings.
export function floatingIslandUnderside(
  world: VillageWorld,
  field: VillageField
) {
  const count = 288;
  const rim = collectIslandRimSamples(world, field, count);
  const random = seeded(world.seed + 4099);
  const phase = random() * Math.PI * 2;
  const positions: number[] = [],
    colors: number[] = [],
    uv: number[] = [];
  const indices: number[] = [];
  // Depth, radius, brightness, bed. Recessed pairs make a dark ink seam
  // and a narrow shelf below it, even without a loaded watercolor map.
  const profile = [
    [0, 0.995, 0.36, 0],
    [0.24, 0.999, 0.55, 0],
    [0.39, 1, 1, 0],
    [1.28, 0.948, 0.93, 0],
    [1.43, 0.916, 0.43, 0],
    [1.49, 0.905, 0.28, 1],
    [1.56, 0.934, 0.94, 1],
    [2.53, 0.883, 0.76, 1],
    [2.72, 0.84, 0.32, 1],
    [2.81, 0.854, 0.68, 2],
    [3.95, 0.736, 0.56, 2],
    [5.01, 0.502, 0.42, 3],
    [5.82, 0.25, 0.34, 3],
  ] as const;
  const stride = count + 1;
  for (const [row, [depth, scale, light, bed]] of profile.entries()) {
    for (let i = 0; i <= count; ++i) {
      const s = rim[i % count]!;
      const a = s.angle;
      const dip =
        0.23 * Math.sin(5 * a + phase) +
        0.13 * Math.cos(9 * a - bed * 0.6) +
        0.065 * Math.sin(17 * a + depth);
      const joint =
        a * (24 - 4 * bed) +
        2.2 * Math.sin(5 * a + phase) +
        0.9 * Math.cos(8 * a) +
        bed * 3.7 +
        depth * 0.58;
      const crack = Math.pow(0.5 + 0.5 * Math.cos(joint), 7);
      const relief = Math.min(1, depth * 0.86);
      const y =
        (s.nearWaterfall ? -0.09 : Math.max(.16, s.y - .06)) -
        depth +
        dip * relief * (1 + depth * 0.18);
      const radius =
        (Math.hypot(s.x, s.z) + 0.058) * scale +
        relief *
          (0.17 * Math.sin(6 * a + phase) +
            0.13 * Math.cos(3 * a) -
            0.32 * crack) -
        (s.nearWaterfall ? 0.36 : 0);
      const drift = (depth / 6) ** 2;
      positions.push(
        radius * Math.cos(a) + drift * 0.78,
        y,
        radius * Math.sin(a) + drift * 0.42
      );
      const wash =
        light * (1 - 0.53 * crack) * (0.94 + 0.06 * Math.cos(11 * a + bed));
      colors.push(wash, wash * 0.86, wash * 0.68);
      // Duplicate the last meridian so no triangle spans a texture wrap.
      uv.push((i / count) * 6, 0.87 + y * 0.164);
      if (row && i) {
        const k = row * stride + i;
        indices.push(k - stride - 1, k - stride, k, k - stride - 1, k, k - 1);
      }
    }
  }
  const end = positions.length / 3;
  for (let i = 0; i < count; ++i) {
    positions.push(0.86, -6.45, 0.5);
    colors.push(0.18, 0.16, 0.17);
    uv.push(((i + 0.5) / count) * 6, -0.18);
    indices.push(end - stride + i, end - stride + i + 1, end + i);
  }
  const shell = new T.BufferGeometry();
  shell.setAttribute("position", new T.Float32BufferAttribute(positions, 3));
  shell.setAttribute("color", new T.Float32BufferAttribute(colors, 3));
  shell.setAttribute("uv", new T.Float32BufferAttribute(uv, 2));
  shell.setIndex(indices);
  shell.computeVertexNormals();
  return shell;
}

export interface IslandRimSample {
  x: number;
  y: number;
  z: number;
  angle: number;
  nearWaterfall: boolean;
}

/** Sample world-space perimeter points along the floating island's cliff crest. */
export function collectIslandRimSamples(
  world: VillageWorld,
  field: VillageField,
  count = 56,
): IslandRimSample[] {
  const waterfalls = collectRimWaterfalls(world);
  const outerLand: Array<{ x: number; z: number }> = [];
  for (let gz = 0; gz < world.height; gz++) {
    for (let gx = 0; gx < world.width; gx++) {
      const tile = getTileAt(world, gx, gz);
      if (tile.terrain === "water" && !tile.hasPath) continue;
      const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
      const r = Math.hypot(wx, wz);
      if (r > 8.93) outerLand.push({ x: wx, z: wz });
    }
  }
  const samples: IslandRimSample[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * Math.PI * 2;
    const rimR = sampleIslandRimRadius(angle, outerLand, waterfalls[0]);
    const x = Math.cos(angle) * (rimR - 0.12);
    const z = Math.sin(angle) * (rimR - 0.12);
    const y = Math.max(0.14, field.sampleHeight(x, z));
    const nearWaterfall = waterfalls.some(
      (wf) => Math.hypot(x - wf.x, z - wf.z) < 1.15,
    );
    samples.push({ x, y, z, angle, nearWaterfall });
  }
  return samples;
}

/**
 * Finds the single downstream brook exit mouth on the floating island's rim
 * (using the actual interior brook centerline, never outer ocean tiles)
 * so one hero watercolor waterfall pours gracefully into the clouds below.
 */
export function collectRimWaterfalls(world: VillageWorld): RimWaterfallSpec[] {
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
  const y = BROOK_SURFACE_Y;

  return [
    {
      key: `waterfall-mouth-${Math.round(x * 10)}-${Math.round(z * 10)}`,
      x,
      y,
      z,
      outX,
      outZ,
      width: 1.52,
    },
  ];
}
