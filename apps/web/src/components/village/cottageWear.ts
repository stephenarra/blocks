// Keep independent streams so adding a new detail never repaints existing homes.
function sample(id: string, feature: string) {
  let hash = 2166136261;
  for (const char of feature + "/" + id) {
    hash = Math.imul(hash ^ char.charCodeAt(0), 16777619);
  }
  hash ^= hash >>> 16;
  hash = Math.imul(hash, 0x7feb352d);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x846ca68b);
  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296;
}

// Door, wool and linen. Each scheme carries one accent across the facade.
const palettes = [
  ["#84905f", "#b45639", "#607988"],
  ["#738e94", "#a44336", "#a66b41"],
  ["#a44f34", "#507974", "#d29a53"],
  ["#456d60", "#526c91", "#ad493c"],
  ["#b08041", "#76455a", "#5a687e"],
] as const;

export function cottageWear(id: string) {
  const roll = (feature: string) => sample(id, feature);
  const age = roll("age");
  const hem = roll("hem");
  const [door, blanket, curtains] =
    palettes[Math.floor(roll("door") * palettes.length)]!;
  const condition =
    hem < 0.25 * age ? "torn" : hem < 0.62 * age ? "mended" : "intact";
  return {
    age,
    soil:roll("soil"),
    phase: 1 + roll("stains") * 59,
    crack: roll("crack") * 2 - 1,
    roof: roll("straw"),
    door,
    blanket,
    curtains,
    condition,
    flowers: ["#c96152", "#b390ba", "#d3934b", "#d47783", "#818cc4"][
      Math.floor(roll("garden") * 5)
    ]!,
    checkSize: roll("weave") < 0.38 ? 0 : 3 + Math.floor(roll("weave") * 4),
    tearAt: 0.21 + 0.58 * roll("snag"),
    tearDepth: condition === "torn" ? 0.105 + 0.095 * age : 0,
  };
}

export type CottageWear = ReturnType<typeof cottageWear>;

// _PATINA is a per-vertex surface tag exported by build_porch.py. All
// coordinates below are mesh or textile coordinates, never screen space.
export const oakPigment = `
  vec3 agedOak(vec3 pigment,vec2 wood,float height,float seed,float age) {
      float knot = vnoise(wood*vec2(31.,9.)+seed);
      float grain = vnoise(wood*vec2(196.,14.)+vec2(knot*2.,seed));
      float cut = smoothstep(.68,.81,grain)*smoothstep(.34,.65,knot);
      pigment *= .84+.31*grain-.61*cut;
      float foot = 1.-smoothstep(.21,.40,height+.065*grain);
      pigment *= 1.-foot*vec3(.38,.31,.42);
      pigment += vec3(.27,.25,.22)*smoothstep(.66,.91,knot)*(.4+age);
      return pigment;
  }
`;

export const cottagePigment = `
  ${oakPigment}
  uniform vec3 uDoorDye, uThrowDye, uCurtainDye;
  uniform vec2 uHem;
  uniform vec4 uExposure;
  uniform float uCrack, uChecks, uPolish;
  uniform bool uMended;
  varying float vRole;

  float fissure(vec2 p, float seed) {
    float distanceDown = -p.y;
    float travel = distanceDown * (0.18 + .32 * abs(uCrack));
    float offset = .044 * (vnoise(vec2(distanceDown*39., seed)) - .5)
                 + .012 * (vnoise(vec2(distanceDown*94., seed)) - .5);
    float line = abs(p.x - travel - offset);
    float fork = abs(p.x + travel*.48 - offset*.6 - .031);
    float width = mix(.0033,.0004,smoothstep(.0,.19,distanceDown));
    float stroke = 1. - smoothstep(width*.3,width+.001,line);
    stroke += (1.-smoothstep(.0003,.0019,fork))*smoothstep(.04,.07,distanceDown);
    return clamp(stroke,0.,1.) * smoothstep(-.004,.006,distanceDown)
      * (1.-smoothstep(.10,.18+.10*uAge,distanceDown));
  }

  float bankDamp(bool side) {
    return side ? (vLocal.x < 0. ? uExposure.x : uExposure.y)
                : (vLocal.z < 0. ? uExposure.z : uExposure.w);
  }

  vec3 weather(vec3 pigment) {
    #ifdef DISTANT_HOUSE
      if (vRole == 2.) return uDoorDye * (pigment.g/.34);
      if (vRole == 3. || vRole == 4.) {
        if (pigment.g < pigment.r*.64)
          return (vRole == 3. ? uCurtainDye : uThrowDye) * (pigment.r/.48);
      }
      return pigment;
    #else
    if (vRole < .5) return pigment;
    if (vRole < 1.5) {
      bool side = abs(vLocal.x) > .895;
      vec2 wall = vec2(side ? vLocal.z : vLocal.x, vLocal.y);
      float seed = uPhase + (side ? 13. : 0.) + (vLocal.z < 0. ? 7. : 0.);
      float damp = vnoise(wall*5. + seed)*.74 + vnoise(wall*18. - seed)*.26;
      float stain = smoothstep(.37,.81,damp) * (.25+.75*uAge);
      pigment *= 1. - stain * vec3(.31,.42,.49);
      // Dappled light beneath the eaves. Keep undisturbed paper between washes.
      float eave = smoothstep(.54,.82,wall.y+.038*sin(11.*wall.x));
      pigment *= 1.-eave*vec3(.41,.4,.33);
      float low = 1.-smoothstep(.19,.26+.21*damp,wall.y);
      pigment *= 1. - low * vec3(.34,.27,.43) * (.42+.58*uAge);
      float tide = 1.-smoothstep(.20,.28+.27*damp,wall.y);
      pigment *= 1.-bankDamp(side)*tide*vec3(.48,.31,.46);
      // Old lime flakes away around the damp plinth and beneath the sill.
      float crumb = vnoise(wall*49.+seed);
      float scuff = damp*.6 + crumb*.23 + .27*low + .1*uAge;
      float flake = smoothstep(.79,.83,scuff);
      pigment *= 1. - flake*vec3(.30,.40,.53);
      pigment *= 1. - .25*flake*(1.-smoothstep(.83,.86,scuff));
      // Narrow rain tracks start at the two corners of the window sill.
      float sill = abs(wall.x-(vLocal.z > 0. ? -.463 : -.396));
      float trail = 1.-smoothstep(.002,.029,abs(sill-.176+.023*(crumb-.5)));
      if (!side) pigment *= 1.-trail*(1.-smoothstep(.27,.30,wall.y))*.48;
      // Exposed undercoat where the lime has lifted beside the porch.
      // Some facades lose plaster at the sash, others at the eave or plinth.
      vec2 loss = vec2(.032+.09*uCrack,.725+.015*uCrack);
      if (uCrack < -.33) loss = vec2((vLocal.z > 0. ? -.463 : -.396)+.18,.643);
      if (uCrack > .56) loss = vec2(-.19+.14*uCrack,.226);
      if (side) loss = vec2(.33*uCrack,.72);
      vec2 exposedLime = (wall-loss)*vec2(10.,8.);
      float edge = length(exposedLime)+.46*(crumb-.5)+.55*(damp-.5);
      float breakAt = .43+.39*uAge;
      float bare = 1.-smoothstep(breakAt-.03,breakAt+.035,edge);
      pigment *= 1.-bare*vec3(.26,.37,.46);
      pigment *= 1.-.42*bare*smoothstep(breakAt-.105,breakAt,edge);
      float direction = uCrack < 0. ? -1. : 1.;
      float origin = side ? uCrack*.28 : (vLocal.z > 0. ? -.463 : -.396) + direction*.183;
      vec2 p = vec2((wall.x-origin)*direction, wall.y-(side ? .77 : .666));
      float mark = fissure(p,seed);
      if (uAge > .45) mark += fissure(vec2(wall.x-.69,wall.y-.57),seed+5.);
      if (loss.y > .3) mark += fissure(vec2(loss.x-wall.x,wall.y-loss.y+.03),seed+2.);
      pigment *= 1. - min(1.,mark) * (.39+.33*uAge);
    } else if (vRole < 2.5) {
      float fade = vnoise(vec2(vLocal.x*55.,vLocal.y*7.)+uPhase);
      pigment = uDoorDye * (pigment.g/.34) * (.89+.26*fade);
      float chip = .54*fade + .46*vnoise(vLocal.xy*vec2(134.,52.)+uPhase);
      pigment = mix(pigment,vec3(.5,.31,.16),uAge*smoothstep(.62,.74,chip)
                    * (1.-smoothstep(.17,.30,vLocal.y)));
      float rub = length((vLocal.xy-vec2(.527,.405))*vec2(21.,14.));
      float exposed = 1.-smoothstep(.48,1.04,rub+.78*(chip-.5));
      pigment = mix(pigment,vec3(.52,.32,.16),exposed*(.48+.45*uAge));
      pigment *= 1.-.35*smoothstep(.58,.74,vLocal.y);
    } else if (vRole < 4.5) {
      bool wool = vRole > 3.5;
      vec2 cloth = (vUv - vec2(.57,.07)) / .36;
      cloth.y = 1.-cloth.y;
      if (wool && uHem.y > 0. && cloth.y > 1.-uHem.y) {
        float t = (cloth.y-1.+uHem.y)/uHem.y;
        float snag = abs(cloth.x-uHem.x-.025*sin(11.*t)-.04*t);
        float gap = .122*t + .014*sin(23.*t);
        if (snag < gap) discard;
        if (snag < gap+.012) return vec3(.83,.65,.42);
      }
      if (wool && uMended) {
        vec2 p = (cloth - vec2(uHem.x,.68))*vec2(5.3,10.);
        p.x += .13*p.y;
        float edge = max(abs(p.x),abs(p.y));
        if (edge < 1.) {
          float stitch = step(.77,edge)*step(.48,fract((p.x+p.y)*3.5));
          return mix(uCurtainDye*.73,vec3(.96,.81,.54),stitch);
        }
      }
      if (pigment.g < pigment.r*.64) {
        pigment = (wool ? uThrowDye : uCurtainDye) * (pigment.r/.48);
        pigment *= .91 + .24*vnoise(cloth*5.+uPhase);
        if (wool && uChecks > .0) {
          vec2 thread = cloth*vec2(1.,3.05)*uChecks;
          vec2 plaid = 1.-smoothstep(vec2(.05),vec2(.17),abs(fract(thread)-.5));
          float fade = 1.-smoothstep(.25,.8,max(fwidth(thread.x),fwidth(thread.y)));
          pigment = mix(pigment,vec3(.92,.78,.58),.23*(plaid.x+plaid.y)*fade);
        }
      }
    } else if (vRole < 5.5) {
      float soot = smoothstep(1.39,1.74,vLocal.y+.11*vnoise(vLocal.xy*23.+uPhase));
      pigment *= 1.-soot*vec3(.58,.52,.42);
      float fire = hash21(vec2(floor(vLocal.y*20.+.25),uPhase));
      pigment *= mix(vec3(.71,.65,.61),vec3(1.16,1.21,1.25),fire);
    } else if (vRole < 7.5) {
      // Long checks run with the grain. Damp travels up the foot of a post.
      vec2 wood = vRole < 6.5 ? vec2(vLocal.x+vLocal.z,vLocal.y)
                              : vec2(vLocal.y+vLocal.z,vLocal.x);
      pigment = agedOak(pigment,wood,vLocal.y,uPhase,uAge);
    } else {
      vec2 stone = vec2(vLocal.x+.73*vLocal.z,vLocal.y+.28*vLocal.z);
      float speck = vnoise(stone*68.+uPhase);
      float damp = .67*vnoise(stone*13.+uPhase)+.33*speck;
      float feet = 1.-smoothstep(.025,.178,abs(vLocal.x-.425+.038*uCrack));
      float path = vRole < 8.5 ? feet : 0.;
      pigment *= .72+.29*speck+(.16+.48*uPolish)*path;
      float moss = smoothstep(.50,.71,damp+.14*uAge+.17*bankDamp(abs(vLocal.x)>.895)-(.21+.32*uPolish)*path);
      pigment = mix(pigment,vec3(.18,.225,.079)*(.6+speck),.83*moss);
    }
    return pigment;
    #endif
  }
`;
