import * as THREE from 'three';
import type { ProceduralTextureSet } from './proceduralTextures';

export interface WaterShaderUniforms {
  uTime: { value: number };
  uRippleStrength: { value: number };
}

export interface SkyShaderUniforms {
  uZenithColor: { value: THREE.Color };
  uHorizonColor: { value: THREE.Color };
  uSunDirection: { value: THREE.Vector3 };
  uSunGlowColor: { value: THREE.Color };
}

export interface SanctuaryMaterials {
  oakWood: THREE.MeshStandardMaterial;
  darkWalnut: THREE.MeshStandardMaterial;
  brass: THREE.MeshStandardMaterial;
  leatherCover: THREE.MeshStandardMaterial;
  journalPage: THREE.MeshStandardMaterial;
  bookmarkRibbon: THREE.MeshStandardMaterial;
  celadonCeramic: THREE.MeshPhysicalMaterial;
  teaLiquid: THREE.MeshStandardMaterial;
  ricePaperShade: THREE.MeshStandardMaterial;
  stoneCarved: THREE.MeshStandardMaterial;
  lanternCoreGlow: THREE.MeshStandardMaterial;
  bark: THREE.MeshStandardMaterial;
  pineFoliage: THREE.MeshStandardMaterial;
  mossGround: THREE.MeshStandardMaterial;
  waterSurface: THREE.MeshStandardMaterial;
  lotusLeaf: THREE.MeshStandardMaterial;
  lotusPetal: THREE.MeshStandardMaterial;
  reedBlade: THREE.MeshStandardMaterial;
  fireflyGlow: THREE.MeshBasicMaterial;
  contactShadow: THREE.MeshBasicMaterial;
  skyDome: THREE.ShaderMaterial;
  waterUniforms: WaterShaderUniforms;
  skyUniforms: SkyShaderUniforms;
  dispose: () => void;
}

export function createSanctuaryMaterials(
  textures: ProceduralTextureSet,
  isSoftwareGl: boolean
): SanctuaryMaterials {
  const created: THREE.Material[] = [];
  const reg = <T extends THREE.Material>(mat: T): T => {
    created.push(mat);
    return mat;
  };

  // Wood surfaces (matte-satin organic roughness 0.66 - 0.78)
  const oakWood = reg(
    new THREE.MeshStandardMaterial({
      map: textures.woodAlbedo,
      bumpMap: textures.woodBump,
      bumpScale: 0.015,
      color: new THREE.Color('#c89c72'),
      roughness: 0.72,
      metalness: 0.04,
    })
  );

  const darkWalnut = reg(
    new THREE.MeshStandardMaterial({
      map: textures.woodAlbedo,
      bumpMap: textures.woodBump,
      bumpScale: 0.014,
      color: new THREE.Color('#5a3d28'),
      roughness: 0.65,
      metalness: 0.05,
    })
  );

  // Polished warm brass accent (low roughness, high metalness -> strong contrast with wood/stone)
  const brass = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#d2a657'),
      roughness: 0.24,
      metalness: 0.88,
    })
  );

  // Deep forest leather journal cover
  const leatherCover = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#1f493b'),
      roughness: 0.62,
      metalness: 0.04,
    })
  );

  // Ruled cream journal paper
  const journalPage = reg(
    new THREE.MeshStandardMaterial({
      map: textures.paperPage,
      color: new THREE.Color('#fcf8ee'),
      roughness: 0.9,
      metalness: 0.0,
    })
  );

  const bookmarkRibbon = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#b64538'),
      roughness: 0.72,
      metalness: 0.02,
    })
  );

  // Glazed celadon ceramic teapot & teacups (glossy sheen contrasting timber tray)
  const celadonCeramic = reg(
    new THREE.MeshPhysicalMaterial({
      color: new THREE.Color('#a7c7b7'),
      roughness: 0.16,
      metalness: 0.02,
      clearcoat: isSoftwareGl ? 0 : 0.72,
      clearcoatRoughness: 0.12,
    })
  );

  const teaLiquid = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#6a451c'),
      roughness: 0.08,
      metalness: 0.05,
    })
  );

  // Translucent warm rice-paper lantern shade
  const ricePaperShade = reg(
    new THREE.MeshStandardMaterial({
      map: textures.ricePaper,
      color: new THREE.Color('#fff5dd'),
      emissive: new THREE.Color('#ffaa4a'),
      emissiveIntensity: 0.65,
      roughness: 0.85,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );

  const stoneCarved = reg(
    new THREE.MeshStandardMaterial({
      map: textures.stoneAlbedo,
      bumpMap: textures.stoneBump,
      bumpScale: 0.025,
      color: new THREE.Color('#979f98'),
      roughness: 0.88,
      metalness: 0.02,
    })
  );

  const lanternCoreGlow = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffdca4'),
      emissive: new THREE.Color('#ff9d3b'),
      emissiveIntensity: 1.8,
      roughness: 0.4,
      metalness: 0.0,
    })
  );

  const bark = reg(
    new THREE.MeshStandardMaterial({
      map: textures.woodAlbedo,
      bumpMap: textures.woodBump,
      bumpScale: 0.025,
      color: new THREE.Color('#4a392d'),
      roughness: 0.9,
      metalness: 0.0,
    })
  );

  // White base color so per-instance setColorAt tint works cleanly without darkening
  const pineFoliage = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.82,
      metalness: 0.02,
    })
  );

  const mossGround = reg(
    new THREE.MeshStandardMaterial({
      map: textures.grassGround,
      color: new THREE.Color('#5a7a5c'),
      roughness: 0.94,
      metalness: 0.0,
    })
  );

  const waterUniforms: WaterShaderUniforms = {
    uTime: { value: 0 },
    uRippleStrength: { value: 1 },
  };

  const waterSurface = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#275252'),
      roughness: 0.14,
      metalness: 0.18,
      transparent: true,
      opacity: 0.92,
    })
  );

  if (!isSoftwareGl) {
    waterSurface.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = waterUniforms.uTime;
      shader.uniforms.uRippleStrength = waterUniforms.uRippleStrength;

      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        uniform float uRippleStrength;
        varying vec3 vWaterWorldPos;`
      );

      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        float w1 = sin(position.x * 1.65 + uTime * 1.15) * cos(position.y * 1.4 - uTime * 0.9);
        float w2 = sin((position.x + position.y) * 2.8 - uTime * 1.65);
        transformed.z += (w1 * 0.024 + w2 * 0.011) * uRippleStrength;`
      );

      shader.vertexShader = shader.vertexShader.replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vWaterWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <common>',
        `#include <common>
        uniform float uTime;
        varying vec3 vWaterWorldPos;`
      );

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <dithering_fragment>',
        `
        float shimmer = sin(vWaterWorldPos.x * 3.1 + uTime * 1.4) * cos(vWaterWorldPos.z * 2.7 - uTime * 1.2);
        gl_FragColor.rgb += vec3(0.035, 0.055, 0.058) * max(0.0, shimmer);
        #include <dithering_fragment>`
      );
    };
  }

  const lotusLeaf = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#3c6f4b'),
      roughness: 0.62,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
  );

  const lotusPetal = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#f2bbc4'),
      emissive: new THREE.Color('#3b1820'),
      emissiveIntensity: 0.12,
      roughness: 0.45,
      metalness: 0.02,
      side: THREE.DoubleSide,
    })
  );

  const reedBlade = reg(
    new THREE.MeshStandardMaterial({
      color: new THREE.Color('#ffffff'),
      roughness: 0.78,
      metalness: 0.0,
      side: THREE.DoubleSide,
    })
  );

  const fireflyGlow = reg(
    new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffe08c'),
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    })
  );

  const contactShadow = reg(
    new THREE.MeshBasicMaterial({
      map: textures.contactShadow,
      transparent: true,
      opacity: 0.44,
      depthWrite: false,
    })
  );

  const skyUniforms: SkyShaderUniforms = {
    uZenithColor: { value: new THREE.Color('#7ca7bd') },
    uHorizonColor: { value: new THREE.Color('#dce7e2') },
    uSunDirection: { value: new THREE.Vector3(0.55, 0.42, -0.7).normalize() },
    uSunGlowColor: { value: new THREE.Color('#ffe8be') },
  };

  const skyDome = reg(
    new THREE.ShaderMaterial({
      uniforms: skyUniforms as unknown as Record<string, THREE.IUniform>,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: `
        uniform vec3 uZenithColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uSunDirection;
        uniform vec3 uSunGlowColor;
        varying vec3 vWorldDir;

        void main() {
          vec3 dir = normalize(vWorldDir);
          float h = clamp(dir.y * 1.15, 0.0, 1.0);
          vec3 sky = mix(uHorizonColor, uZenithColor, pow(h, 0.62));
          float sunAmt = max(0.0, dot(dir, normalize(uSunDirection)));
          sky += uSunGlowColor * pow(sunAmt, 14.0) * 0.48;
          sky += uSunGlowColor * pow(sunAmt, 160.0) * 0.7;
          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    })
  );

  return {
    oakWood,
    darkWalnut,
    brass,
    leatherCover,
    journalPage,
    bookmarkRibbon,
    celadonCeramic,
    teaLiquid,
    ricePaperShade,
    stoneCarved,
    lanternCoreGlow,
    bark,
    pineFoliage,
    mossGround,
    waterSurface,
    lotusLeaf,
    lotusPetal,
    reedBlade,
    fireflyGlow,
    contactShadow,
    skyDome,
    waterUniforms,
    skyUniforms,
    dispose: () => {
      for (const m of created) {
        m.dispose();
      }
    },
  };
}
