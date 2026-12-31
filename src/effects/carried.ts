import { BoxGeometry, ConeGeometry, CylinderGeometry, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Quaternion, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry } from 'three';
import { dimensions } from '../config';
import { ITEMS, type Item } from '../race/items';
import type { Racer } from '../race/race';
import type { BuggyView } from '../render/buggy';
import { merge, paint } from '../render/geometry';
import { glows, lamp } from '../render/materials';
import { palette } from '../render/palette';

const { cyan, coral, white, gold, thrust } = palette;
/** Small and chunky, coral for attack and cyan for defence, so a rival's hand can be read at a glance. */
const TOKENS: Record<Exclude<Item, 'none' | 'scrap' | 'fire'>, () => BufferGeometry[]> = {
  emp: () => [paint(new SphereGeometry(0.1, 10, 8), white), paint(new TorusGeometry(0.21, 0.04, 6, 18).rotateX(Math.PI / 2), cyan), paint(new TorusGeometry(0.33, 0.03, 6, 22).rotateX(Math.PI / 2), cyan)],
  shield: () => [paint(new CylinderGeometry(0.3, 0.3, 0.08, 6).rotateX(Math.PI / 2), cyan), paint(new CylinderGeometry(0.17, 0.17, 0.12, 6).rotateX(Math.PI / 2), white)],
  decoy: () => [paint(new BoxGeometry(0.3, 0.12, 0.5), cyan), paint(new BoxGeometry(0.22, 0.14, 0.2).translate(0, 0.12, 0.03), white)],
  mine: () => [paint(new IcosahedronGeometry(0.2, 2), coral), ...[0, 1, 2, 3].map((i) => paint(new ConeGeometry(0.06, 0.18, 6).translate(0, 0.27, 0).rotateZ((i * Math.PI) / 2), white))],
  drone: () => [paint(new SphereGeometry(0.15, 12, 8), white), ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, z]) => paint(new TorusGeometry(0.1, 0.035, 6, 12).rotateX(Math.PI / 2).translate(x * 0.21, 0.05, z * 0.21), coral))],
  disc: () => [paint(new CylinderGeometry(0.24, 0.28, 0.08, 20), white), paint(new TorusGeometry(0.29, 0.045, 6, 22).rotateX(Math.PI / 2), coral)],
  surge: () => [paint(new IcosahedronGeometry(0.22, 0), gold), paint(new TorusGeometry(0.3, 0.045, 6, 20).rotateX(Math.PI / 2), thrust)],
  frost: () => [paint(new IcosahedronGeometry(0.22, 0), '#8ef4ff'), ...[0, 1, 2].map((i) => paint(new ConeGeometry(0.06, 0.22, 5).translate(0, 0.25, 0).rotateZ((i * Math.PI * 2) / 3), white))],
};

/** The items each racer is holding, circling their buggy. One draw call per kind of item. */
export class CarriedItems {
  readonly group = new Group();
  private meshes = new Map<Item, InstancedMesh>();
  private matrix = new Matrix4();
  private at = new Vector3();
  private turn = new Quaternion();
  private size = new Vector3();
  private readonly up = new Vector3(0, 1, 0);

  constructor(racers: number) {
    for (const item of ITEMS) {
      if (item === 'none' || item === 'scrap' || item === 'fire') continue;
      const mesh = glows(new InstancedMesh(merge(TOKENS[item]()), lamp('#ffffff', 1.15), racers * dimensions.itemSlots));
      mesh.material.vertexColors = true;
      mesh.instanceMatrix.setUsage(DynamicDrawUsage);
      mesh.frustumCulled = false;
      mesh.count = 0;
      this.group.add(mesh);
      this.meshes.set(item, mesh);
    }
  }

  update(racers: Racer[], buggies: BuggyView[], time: number) {
    for (const mesh of this.meshes.values()) mesh.count = 0;
    racers.forEach((racer, n) => {
      const { position, rotation, group } = buggies[n];
      if (!group.visible) return;
      racer.items.forEach((item, i) => {
        const mesh = this.meshes.get(item);
        if (!mesh) return;
        const angle = time * 1.5 + n + (i * Math.PI * 2) / dimensions.itemSlots;
        this.at.set(Math.cos(angle) * 1.75, 0.45 + Math.sin(time * 3 + i * 2) * 0.08, Math.sin(angle) * 2.15).applyQuaternion(rotation).add(position);
        this.turn.setFromAxisAngle(this.up, time * 2.4 + i);
        this.matrix.compose(this.at, this.turn, this.size.setScalar(i === 0 ? 1.15 : 0.8));
        mesh.setMatrixAt(mesh.count++, this.matrix);
      });
    });
    for (const mesh of this.meshes.values()) {
      mesh.visible = mesh.count > 0;
      if (mesh.count) mesh.instanceMatrix.needsUpdate = true;
    }
  }
}
