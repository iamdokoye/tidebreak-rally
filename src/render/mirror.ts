import { HalfFloatType, LinearFilter, Matrix4, type Object3D, PerspectiveCamera, Plane, Vector3, Vector4, WebGLRenderTarget, type MeshStandardMaterial, type Scene, type WebGLRenderer } from 'three';

/** What reflecting surfaces read. `power` is 0 while reflections are off, so nothing has to be rebuilt to switch them. */
export const mirrored = {
  mirror: { value: null as WebGLRenderTarget['texture'] | null },
  mirrorMatrix: { value: new Matrix4() },
  mirrorLevel: { value: 0 },
  mirrorPower: { value: 0 },
};
/** `mirrorAt(world, bend)`: the reflection seen at a point, and in alpha how far to trust it. */
export const MIRROR_GLSL = /* glsl */ `
  uniform sampler2D mirror; uniform mat4 mirrorMatrix; uniform float mirrorLevel, mirrorPower;
  vec4 mirrorAt(vec3 world, vec2 bend, float reach) {
    vec4 p = mirrorMatrix * vec4(world.x, mirrorLevel, world.z, 1.0);
    vec2 uv = clamp(p.xy / p.w + bend, 0.002, 0.998);
    return vec4(min(texture2D(mirror, uv).rgb, vec3(6.0)), mirrorPower * (1.0 - smoothstep(reach * 0.4, reach, abs(world.y - mirrorLevel))));
  }`;

const BIAS = new Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);

/** The scene once more, upside down, as seen in a level sheet of water: the sea, or a wet street around the player. */
export class Mirror {
  /** Never drawn in the reflection: the water itself, and small things nobody would miss. */
  hidden: Object3D[] = [];
  /** 0 when nothing on screen reflects, and then the whole picture is not painted; fades up to 1. */
  strength = 1;
  private target: WebGLRenderTarget | null = null;
  private eye = new PerspectiveCamera();
  private forward = new Vector3();
  private plane = new Plane();
  private clip = new Vector4();
  private q = new Vector4();

  /** `share` of the screen's resolution, 0 for off. */
  setSize(width: number, height: number, share: number) {
    this.target?.dispose();
    this.target = share > 0 ? new WebGLRenderTarget(Math.round(width * share), Math.round(height * share), { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter }) : null;
    mirrored.mirror.value = this.target?.texture ?? null;
    mirrored.mirrorPower.value = 0;
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    const level = mirrored.mirrorLevel.value;
    const above = camera.position.y - level;
    mirrored.mirrorPower.value = 0;
    if (!this.target || above <= 0.05 || this.strength <= 0) return;
    const { eye, plane, clip, q } = this;
    camera.updateMatrixWorld();
    camera.getWorldDirection(this.forward);
    eye.position.set(camera.position.x, level - above, camera.position.z);
    eye.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    eye.up.y *= -1;
    // Reflected twice over, so faces keep their winding.
    eye.up.negate();
    this.forward.y *= -1;
    eye.lookAt(this.forward.add(eye.position));
    eye.far = camera.far;
    eye.updateMatrixWorld();
    eye.projectionMatrix.copy(camera.projectionMatrix);
    mirrored.mirrorMatrix.value.copy(BIAS).multiply(eye.projectionMatrix).multiply(eye.matrixWorldInverse);

    // Cut away everything below the surface by laying the near plane along it.
    plane.setFromNormalAndCoplanarPoint(new Vector3(0, 1, 0), new Vector3(0, level + 0.02, 0)).applyMatrix4(eye.matrixWorldInverse);
    clip.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    const e = eye.projectionMatrix.elements;
    q.set((Math.sign(clip.x) + e[8]) / e[0], (Math.sign(clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    clip.multiplyScalar(2 / clip.dot(q));
    [e[2], e[6], e[10], e[14]] = [clip.x, clip.y, clip.z + 1, clip.w];

    const shown = this.hidden.filter((o) => o.visible);
    for (const o of shown) o.visible = false;
    const { shadowMap } = renderer;
    const auto = shadowMap.autoUpdate;
    shadowMap.autoUpdate = false;
    // Nothing may read the picture while it is being painted.
    mirrored.mirror.value = null;
    mirrored.mirrorPower.value = 0;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(scene, eye);
    renderer.setRenderTarget(null);
    mirrored.mirror.value = this.target.texture;
    mirrored.mirrorPower.value = this.strength;
    shadowMap.autoUpdate = auto;
    for (const o of shown) o.visible = true;
  }
}

/** Rain left on a street: puddles in the hollows that mirror what stands over them. `soaked` is how wet it is between them. */
export function rained<M extends MeshStandardMaterial>(material: M, soaked: number): M {
  const before = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.onBeforeCompile = (shader, renderer) => {
    before.call(material, shader, renderer);
    Object.assign(shader.uniforms, mirrored);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vStreet;').replace('#include <project_vertex>', '#include <project_vertex>\nvStreet = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vStreet;\n${MIRROR_GLSL}`)
      .replace('float dusty = 0.0;', `float dusty = 0.0;
        vec2 rain = vStreet.xz;
        float pool = sin(rain.x * 0.23 + sin(rain.y * 0.31) * 1.7) * sin(rain.y * 0.19 + sin(rain.x * 0.27) * 1.9) + 0.3 * sin(rain.x * 0.9 + rain.y * 0.7) * sin(rain.y * 1.1 - rain.x * 0.4);
        float puddle = smoothstep(0.52, 0.64, pool);
        float wetness = max(puddle, ${soaked.toFixed(2)});
        diffuseColor.rgb *= 1.0 - 0.42 * wetness;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor * (1.0 - 0.4 * wetness), 0.05, puddle);')
      // Standing water is flat, whatever is under it.
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, puddle * 0.95));')
      .replace('#include <opaque_fragment>', `{
          float facing = max(dot(normalize(vViewPosition), normal), 0.0);
          float shine = (0.04 + 0.96 * pow(1.0 - facing, 5.0)) * wetness;
          vec4 seen = mirrorAt(vStreet, (normal - nonPerturbedNormal).xy * 0.16, 1.4);
          outgoingLight = mix(outgoingLight, seen.rgb, clamp(shine * 1.5, 0.0, 0.85) * seen.a);
        }
        #include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `${key}/rain${soaked}`;
  return material;
}
