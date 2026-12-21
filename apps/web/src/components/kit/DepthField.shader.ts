// The sign-in scene's fragment shader, our own work. One pass, no textures.
// Space: P is centred, with y running -0.5 to 0.5 (up positive) and x scaled by
// the height, so the picture keeps its proportions at any aspect ratio.
export const DEPTH_FIELD_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 uResolution;
uniform float uTime;
uniform vec3 uBase;
uniform vec3 uTeal;
uniform vec3 uBlue;
uniform vec2 uLook;
out vec4 fragColour;

// Roughly a third of the way up the frame, a little higher to give the floor room.
const float SKYLINE = -0.12;
const float GLOBE_R = 0.17;
const float GLOBE_LIFT = 0.2;
const float RING_WIDTH = 2.4 * GLOBE_R;
const float RING_HEIGHT = RING_WIDTH / 5.0;
const float ORBIT_SECONDS = 14.0;
const float TWO_PI = 6.2831853;

float scramble(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
float smoothNoise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  float a = scramble(cell);
  float b = scramble(cell + vec2(1.0, 0.0));
  float c = scramble(cell + vec2(0.0, 1.0));
  float d = scramble(cell + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// Each octave is turned a little so the grid of the noise never lines up.
float layeredNoise(vec2 p) {
  const mat2 turn = mat2(1.7, -1.1, 1.1, 1.7);
  float total = 0.0;
  float gain = 0.52;
  for (int octave = 0; octave < 5; octave++) {
    total += gain * smoothNoise(p);
    p = turn * p + 4.3;
    gain *= 0.5;
  }
  return total;
}

// One depth of stars: a jittered grid in which only a few cells hold a point.
float starDepth(vec2 P, float cells, float size, float drift, float parallax) {
  vec2 g = P * cells + vec2(uTime * drift + uLook.x * parallax, uLook.y * parallax * 0.4);
  vec2 cell = floor(g);
  float luck = scramble(cell);
  if (luck > 0.1) return 0.0;
  vec2 nudge = vec2(scramble(cell + 5.3), scramble(cell + 9.1)) * 0.5 - 0.25;
  float away = distance(fract(g), vec2(0.5) + nudge);
  float flicker = 0.67 + 0.33 * sin(uTime * (0.4 + 4.0 * luck) + 60.0 * luck);
  return smoothstep(size, size * 0.2, away) * flicker;
}

vec3 night(vec2 P) {
  vec3 col = uBase;
  float aboveSkyline = smoothstep(SKYLINE, SKYLINE + 0.25, P.y);

  vec2 c = P + uLook * 0.02;
  float flow = layeredNoise(vec2(c.x * 1.4 + uTime * 0.01, c.y * 0.9 - uTime * 0.007));
  float ribbon = 0.5 + 0.5 * sin(6.0 * (c.y * 2.8 + c.x * 0.6 + 2.2 * flow) + uTime * 0.04);
  float reach = aboveSkyline * (1.0 - smoothstep(0.25, 0.5, P.y));
  float strength = pow(ribbon, 1.5) * clamp((flow - 0.32) * 3.5, 0.0, 1.0) * reach;
  vec3 aurora = mix(uTeal, uBlue, smoothstep(-0.5, 0.5, P.x + (flow - 0.5) * 0.5));
  col += aurora * strength * 0.45;

  float points = 0.5 * starDepth(P, 40.0, 0.08, 0.04, 0.3)
               + 0.8 * starDepth(P, 22.0, 0.1, 0.08, 0.7)
               + starDepth(P, 11.0, 0.13, 0.15, 1.2);
  col += mix(uBlue, vec3(1.0), 0.45) * points * aboveSkyline;
  return col;
}

vec3 floorGrid(vec2 P, vec3 behind) {
  float depth = SKYLINE - P.y;
  vec3 col = mix(behind, uBase, 0.4);
  vec2 lanes = vec2((P.x + uLook.x * 0.025) / depth * 0.35, 0.2 / depth + uTime / 3.0);
  vec2 edge = abs(fract(lanes) - 0.5);
  vec2 soft = max(fwidth(lanes), vec2(0.0001));
  // The fract peaks at 0.5 on a lane centre, so the line is where it is near that top.
  vec2 hit = smoothstep(vec2(0.5) - soft * 2.0, vec2(0.5), edge);
  float nearHorizon = 0.25 + 0.75 * exp(-depth * 6.0);
  vec3 lineColour = mix(uTeal, uBlue, clamp(0.5 + P.x * 0.9, 0.0, 1.0));
  return col + lineColour * min(hit.x + hit.y, 1.0) * nearHorizon * smoothstep(0.0, 0.015, depth) * 0.8;
}

void main() {
  vec2 P = (gl_FragCoord.xy - 0.5 * uResolution) / uResolution.y;
  float pixel = 1.5 / uResolution.y;

  vec3 col = night(P);
  vec2 fromCentre = P - vec2(uLook.x * 0.012, SKYLINE + GLOBE_LIFT);
  float radius = length(fromCentre);

  float glow = pow(clamp(1.0 - (radius - GLOBE_R) / (3.0 * GLOBE_R), 0.0, 1.0), 2.5);
  col += uTeal * glow * 0.25;
  if (P.y < SKYLINE) col = floorGrid(P, col);
  col += uTeal * exp(-abs(P.y - SKYLINE) / 0.022) * 1.0;

  // Globe: dark glass, lit from the upper left, with a rim that grows toward the edge.
  float inside = 1.0 - smoothstep(GLOBE_R - pixel, GLOBE_R + pixel, radius);
  float depthInto = sqrt(max(1.0 - pow(radius / GLOBE_R, 2.0), 0.0));
  vec3 facing = vec3(fromCentre / GLOBE_R, depthInto);
  float lit = max(dot(facing, normalize(vec3(-0.45, 0.55, 0.7))), 0.0);
  float stripes = 0.5 + 0.5 * sin(facing.y * 14.0 + layeredNoise(facing.xy * 2.0 + uTime * 0.03) * 3.5);
  vec3 glass = uBase * 0.8 + mix(uTeal, uBlue, 0.3 + 0.4 * (facing.y * 0.5 + 0.5)) * lit * 0.5;
  glass += uTeal * (stripes * 0.07 + pow(1.0 - depthInto, 2.5) * 0.9);
  col = mix(col, glass, inside);

  // Ring: thin at a steady screen width; the far half is hidden by the globe.
  vec2 scaled = fromCentre / vec2(RING_WIDTH, RING_HEIGHT);
  float around = length(scaled);
  float ringHit = 1.0 - smoothstep(0.0, max(fwidth(around), 0.0001) * 1.2, abs(around - 1.0));
  ringHit *= 1.0 - step(0.0, fromCentre.y) * step(radius, GLOBE_R);
  col += mix(uTeal, uBlue, clamp(0.5 + scaled.x * 0.5, 0.0, 1.0)) * ringHit * 0.8;

  float angle = uTime * TWO_PI / ORBIT_SECONDS;
  float awayFromUs = sin(angle) > 0.0 ? 0.25 : 1.0;
  float gap = distance(fromCentre, vec2(cos(angle) * RING_WIDTH, sin(angle) * RING_HEIGHT));
  col += vec3(1.0) * (smoothstep(0.006, 0.0, gap) + 0.3 * exp(-gap * 55.0)) * awayFromUs;

  // Finish: dark corners, and a faint moving grain so the gradients do not band.
  vec2 edge = (gl_FragCoord.xy / uResolution - 0.5) * 2.0;
  col *= mix(0.42, 1.0, 1.0 - smoothstep(0.4, 1.45, length(edge * vec2(0.9, 1.0))));
  col += (scramble(gl_FragCoord.xy + fract(uTime) * 37.0) - 0.5) * 0.02;
  fragColour = vec4(col, 1.0);
}`;
