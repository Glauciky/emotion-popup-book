// Page coordinates span [-1,1]. The camera shears depth into screen space.
export const paperVertex = /* glsl */ `
uniform sampler2D relief;
uniform vec2 viewOffset;
uniform float depth, hasRelief, lift, turn, direction, aspect;
varying vec2 st;
varying float shade;

void main() {
  st = uv;
  float edge = smoothstep(0., .12, min(min(uv.x, 1.-uv.x), min(uv.y, 1.-uv.y)));
  float h = (texture2D(relief, uv).r - .5) * hasRelief * edge;
  vec3 p = position;
  p.z = depth * .28 + .095 * h;
  // Rotate the cutout around its bottom edge, from horizontal to upright.
  float angle = lift * 1.5707963;
  p.z += (p.y + 1.) * cos(angle);
  p.y = -1. + (p.y + 1.) * sin(angle);

  // Mirror the spine for reverse turns. Curl the free edge ahead of the spine.
  float u = .5 + .5 * direction * p.x;
  float wave = sin(turn * 3.14159265);
  float theta = turn * 3.14159265 + wave * (.36 * u - .22 * p.y + .11 * p.y * p.y);
  float radius = 2. * u * aspect;
  p.x = direction * (-1. + radius * cos(theta) / aspect);
  p.xy += viewOffset * p.z * edge;
  p.z += radius * sin(theta);
  p.y *= 1. + .075 * wave * u;
  p.y += .055 * wave * u;
  shade = 1. - wave * (.22 + .25 * sin(5. * u - 4. * turn));
  shade += wave * .38 * smoothstep(.83, 1., u);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;

export const paperFragment = /* glsl */ `
uniform sampler2D artwork;
uniform float ready, base, clockTime, shadow, turn, direction;
uniform vec3 paper;
uniform vec2 va, crop, pan;
varying vec2 st;
varying float shade;
void main() {
  // Overscan covers the maximum camera travel without sampling outside the image.
  vec2 coord = .5 + (st - .5 + pan) * crop * .92;
  vec4 ink = texture2D(artwork, coord) * ready;
  if (base > .5) ink = vec4(mix(paper, ink.rgb, ink.a), 1.);
  if (ink.a < .001) discard;
  float v = va.x, a = va.y;
  vec2 q = st - .5;
  vec3 color = ink.rgb * mix(vec3(.69,.86,1.12), vec3(1.16,.96,.74), v);
  vec2 light = q - vec2(.19 + .05*sin(clockTime*.43), .23);
  float glow = exp(-6.*dot(light,light)) * (.06+.32*v) *
               (1.+.14*sin(clockTime*(.7+2.*a)));
  color += glow * mix(vec3(.54,.77,1.),vec3(1.,.77,.39),v);
  float mist = .09 + .06*sin(10.*st.y + 2.*sin(4.*st.x + clockTime*.26));
  color = mix(color, vec3(.67,.78,.85), (1.-v)*mist);
  color *= 1. - (.12 + .42*(1.-v) + .18*a)*smoothstep(.06,.55,dot(q,q));
  float spine = .5 + direction * (st.x - .5);
  color *= 1. - .12 * exp(-45. * spine) * sin(turn * 3.14159265);
  if (!gl_FrontFacing) color = mix(color, vec3(.94,.89,.77), .76);
  gl_FragColor = vec4(color * shade * (1.-shadow), ink.a);
  #include <colorspace_fragment>
}`;

export const particleVertex = /* glsl */ `
uniform vec2 va;
uniform float clockTime, travel, scale;
varying float seed;
void main() {
  seed = position.z;
  float y = fract(position.y - travel*(.42+seed));
  float x = fract(position.x + .04*sin(clockTime*.65+seed*55.) + .1*y);
  gl_Position = vec4(vec2(x,y)*2.-1.,0.,1.);
  gl_PointSize = scale*(.55+seed)*mix(9.+va.y*15.,19.,va.x);
}`;

export const particleFragment = /* glsl */ `
uniform vec2 va;
uniform float clockTime;
varying float seed;
void main() {
  vec2 q = gl_PointCoord - .5;
  float rain = 1.-smoothstep(.22,.5,length(vec2((q.x+.10*q.y)*10.,q.y)));
  float t = seed*33.+clockTime;
  vec2 p = mat2(cos(t),sin(t),-sin(t),cos(t))*q;
  float petal = 1.-smoothstep(.36,.49,length(vec2(p.x,2.3*p.y+.35*abs(p.x))));
  float warm = seed > .55 ? petal : exp(-14.*dot(q,q));
  float alpha = mix(rain,warm,smoothstep(.25,.75,va.x))*(.27+.53*va.y);
  gl_FragColor = vec4(mix(vec3(.76,.9,1.),vec3(1.,.78,.45),va.x),alpha);
}`;


