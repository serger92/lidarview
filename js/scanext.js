// Extension de calque pour le balayage LiDAR : masque les points plus loin que le front et fait briller ceux qui le touchent.
import { LayerExtension } from 'deck.gl';

const scanModule = {
  name: 'scan',
  vs: 'uniform scanUniforms {\n  float on;\n  float radius;\n  float width;\n} scan;\n',
  uniformTypes: { on: 'f32', radius: 'f32', width: 'f32' },
};

export class ScanExtension extends LayerExtension {
  getShaders() {
    return {
      modules: [scanModule],
      inject: {
        'vs:#decl': 'in float scanDist;\n',
        'vs:#main-end': `
  if (scan.on > 0.5) {
    if (scanDist > scan.radius) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }
    else {
      float glow = smoothstep(scan.radius - scan.width, scan.radius, scanDist);
      vColor = vec4(mix(vColor.rgb, vec3(0.55, 0.9, 1.0), glow * 0.9), vColor.a);
    }
  }
`,
      },
    };
  }
  initializeState() {
    this.getAttributeManager().addInstanced({ scanDist: { size: 1, type: 'float32', accessor: 'getScanDist', defaultValue: 0 } });
  }
  draw() {
    const p = this.props;
    this.setShaderModuleProps({ scan: { on: p.scanOn, radius: p.scanRadius, width: p.scanWidth } });
  }
}
ScanExtension.extensionName = 'ScanExtension';
ScanExtension.defaultProps = { getScanDist: { type: 'accessor', value: 0 }, scanOn: 0, scanRadius: 0, scanWidth: 1 };
