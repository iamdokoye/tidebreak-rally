import { BoxGeometry, DynamicDrawUsage, Euler, InstancedMesh, Matrix4, Quaternion, Vector3, type Color } from 'three';
import { paint } from '../render/geometry';
import { toy } from '../render/materials';
import { color, palette } from '../render/palette';
import type { Track } from '../track/track';
import type { Loose, Piece } from './loose';

const COUNT = 120;
const LIFE = 2.2;
/** Real rigid bodies are worth leaving about for others to drive through. */
const LOOSE_LIFE = 7;

/** Toy panels and bolts knocked off by a hard hit. They bounce, settle and shrink away. Rigid bodies once Rapier has loaded, and simple bounces until then. */
export class Debris {
  readonly mesh = new InstancedMesh(paint(new BoxGeometry(1, 1, 1), '#ffffff'), toy({ roughness: 0.4 }), COUNT);
  private bits = Array.from({ length: COUNT }, () => ({ at: new Vector3(), v: new Vector3(), size: new Vector3(), turn: new Vector3(), spin: new Vector3(), floor: 0, age: LIFE, life: LIFE, piece: null as Piece | null }));
  private next = 0;
  private matrix = new Matrix4();
  private rotation = new Quaternion();
  private euler = new Euler();
  private scale = new Vector3();
  private readonly trim = [color(palette.white), color(palette.metal), color(palette.dark)];

  constructor(private track: Track, private loose: Loose) {
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    for (let i = 0; i < COUNT; i++) this.mesh.setColorAt(i, this.trim[0]);
  }

  /** `v` is how fast the buggy they came off is going. */
  scatter(x: number, y: number, z: number, v: Vector3, tint: Color, count: number, trim = this.trim, size = 1) {
    const floor = this.track.heightAt(x, z, y + 1);
    for (let i = 0; i < count; i++) {
      const n = this.next;
      const bit = this.bits[n];
      this.next = (n + 1) % COUNT;
      const angle = Math.random() * 6.28;
      const out = 3 + Math.random() * 7;
      bit.at.set(x, y + 0.4, z);
      bit.v.set(v.x * 0.6 + Math.cos(angle) * out, 5 + Math.random() * 7, v.z * 0.6 + Math.sin(angle) * out);
      const panel = i % 3 === 0;
      bit.size.set(panel ? 0.5 : 0.16, panel ? 0.06 : 0.16, panel ? 0.34 : 0.22).multiplyScalar(size * (0.8 + Math.random() * 0.5));
      bit.turn.set(angle, out, 0);
      bit.spin.set(Math.random() * 16 - 8, Math.random() * 16 - 8, Math.random() * 16 - 8);
      bit.floor = floor;
      bit.age = 0;
      if (bit.piece) this.loose.remove(bit.piece);
      // Apart from each other from the start, over the whole of what broke.
      this.start.set(x + Math.cos(angle) * 0.4 * size, y + 0.4 + Math.random() * 0.5 * size, z + Math.sin(angle) * 0.4 * size);
      bit.piece = this.loose.add({ box: [bit.size.x / 2, bit.size.y / 2, bit.size.z / 2], at: this.start, v: bit.v, spin: bit.spin });
      bit.life = bit.piece ? LOOSE_LIFE + Math.random() * 2 : LIFE;
      this.mesh.setColorAt(n, panel ? tint : trim[i % trim.length]);
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }

  private start = new Vector3();

  /** Give back whatever is still lying about. */
  dispose() {
    for (const bit of this.bits) if (bit.piece) this.loose.remove(bit.piece);
  }

  update(dt: number) {
    let any = false;
    this.bits.forEach((bit, i) => {
      if (bit.age < bit.life) {
        any = true;
        bit.age += dt;
      }
      this.scale.copy(bit.size).multiplyScalar(Math.max(0, Math.min(1, (bit.life - bit.age) * 2.5)));
      if (bit.piece) {
        const { body } = bit.piece;
        this.mesh.setMatrixAt(i, this.matrix.compose(bit.at.copy(body.translation()), this.rotation.copy(body.rotation()), this.scale));
        if (bit.age >= bit.life) {
          this.loose.remove(bit.piece);
          bit.piece = null;
        }
        return;
      }
      if (bit.age < bit.life) {
        bit.v.y -= 24 * dt;
        bit.at.addScaledVector(bit.v, dt);
        bit.turn.addScaledVector(bit.spin, dt);
        if (bit.at.y < bit.floor + 0.08 && bit.v.y < 0) {
          bit.at.y = bit.floor + 0.08;
          bit.v.set(bit.v.x * 0.55, bit.v.y * -0.4, bit.v.z * 0.55);
          bit.spin.multiplyScalar(0.5);
        }
      }
      this.rotation.setFromEuler(this.euler.set(bit.turn.x, bit.turn.y, bit.turn.z));
      this.mesh.setMatrixAt(i, this.matrix.compose(bit.at, this.rotation, this.scale));
    });
    this.mesh.visible = any;
    if (any) this.mesh.instanceMatrix.needsUpdate = true;
  }
}
