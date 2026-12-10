import * as THREE from 'three';

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (1664525 * state + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export interface ProceduralTextureSet {
  woodAlbedo: THREE.CanvasTexture;
  woodBump: THREE.CanvasTexture;
  stoneAlbedo: THREE.CanvasTexture;
  stoneBump: THREE.CanvasTexture;
  paperPage: THREE.CanvasTexture;
  ricePaper: THREE.CanvasTexture;
  grassGround: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  const created: THREE.CanvasTexture[] = [];

  const register = (
    canvas: HTMLCanvasElement,
    colorSpace: THREE.ColorSpace,
    repeatX = 1,
    repeatY = 1
  ): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = colorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));
    tex.needsUpdate = true;
    created.push(tex);
    return tex;
  };

  // 1. Warm Oak Wood Albedo + Bump
  const woodCanvas = document.createElement('canvas');
  woodCanvas.width = 512;
  woodCanvas.height = 512;
  const wCtx = woodCanvas.getContext('2d')!;
  const woodBumpCanvas = document.createElement('canvas');
  woodBumpCanvas.width = 512;
  woodBumpCanvas.height = 512;
  const wbCtx = woodBumpCanvas.getContext('2d')!;

  const randWood = createSeededRandom(104729);
  wCtx.fillStyle = '#8b6343';
  wCtx.fillRect(0, 0, 512, 512);
  wbCtx.fillStyle = '#808080';
  wbCtx.fillRect(0, 0, 512, 512);

  for (let y = 0; y < 512; y += 2) {
    const wave = Math.sin(y * 0.055) * 0.5 + Math.sin(y * 0.19) * 0.25;
    const tone = Math.floor(118 + wave * 24 + (randWood() - 0.5) * 14);
    wCtx.fillStyle = `rgb(${Math.min(185, tone + 28)}, ${tone}, ${Math.max(42, tone - 34)})`;
    wCtx.fillRect(0, y, 512, 2);

    const bTone = Math.floor(128 + wave * 34 + (randWood() - 0.5) * 18);
    wbCtx.fillStyle = `rgb(${bTone}, ${bTone}, ${bTone})`;
    wbCtx.fillRect(0, y, 512, 2);
  }

  for (let i = 0; i < 65; i++) {
    const y = randWood() * 512;
    const len = 90 + randWood() * 240;
    const x = randWood() * 512;
    wCtx.strokeStyle = 'rgba(58, 36, 20, 0.22)';
    wCtx.lineWidth = 1 + randWood() * 1.4;
    wCtx.beginPath();
    wCtx.moveTo(x, y);
    wCtx.bezierCurveTo(x + len * 0.3, y + (randWood() - 0.5) * 8, x + len * 0.7, y + (randWood() - 0.5) * 8, x + len, y);
    wCtx.stroke();
  }

  const woodAlbedo = register(woodCanvas, THREE.SRGBColorSpace, 1, 1);
  const woodBump = register(woodBumpCanvas, THREE.NoColorSpace, 1, 1);

  // 2. Mossy Garden Stone Albedo + Bump
  const stoneCanvas = document.createElement('canvas');
  stoneCanvas.width = 512;
  stoneCanvas.height = 512;
  const sCtx = stoneCanvas.getContext('2d')!;
  const stoneBumpCanvas = document.createElement('canvas');
  stoneBumpCanvas.width = 512;
  stoneBumpCanvas.height = 512;
  const sbCtx = stoneBumpCanvas.getContext('2d')!;

  const randStone = createSeededRandom(38291);
  sCtx.fillStyle = '#757d76';
  sCtx.fillRect(0, 0, 512, 512);
  sbCtx.fillStyle = '#808080';
  sbCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 2400; i++) {
    const x = randStone() * 512;
    const y = randStone() * 512;
    const r = 1.5 + randStone() * 7;
    const isMoss = randStone() < 0.14;
    if (isMoss) {
      sCtx.fillStyle = `rgba(${56 + Math.floor(randStone() * 28)}, ${88 + Math.floor(randStone() * 34)}, ${58 + Math.floor(randStone() * 20)}, 0.35)`;
    } else {
      const v = 92 + Math.floor(randStone() * 52);
      sCtx.fillStyle = `rgba(${v}, ${v + 4}, ${v - 2}, 0.28)`;
    }
    sCtx.beginPath();
    sCtx.arc(x, y, r, 0, Math.PI * 2);
    sCtx.fill();

    const bv = 90 + Math.floor(randStone() * 76);
    sbCtx.fillStyle = `rgba(${bv}, ${bv}, ${bv}, 0.32)`;
    sbCtx.beginPath();
    sbCtx.arc(x, y, r * 0.9, 0, Math.PI * 2);
    sbCtx.fill();
  }

  const stoneAlbedo = register(stoneCanvas, THREE.SRGBColorSpace, 2, 2);
  const stoneBump = register(stoneBumpCanvas, THREE.NoColorSpace, 2, 2);

  // 3. Ruled Journal Paper with Subtle Handwritten Ink Marks
  const pageCanvas = document.createElement('canvas');
  pageCanvas.width = 512;
  pageCanvas.height = 512;
  const pCtx = pageCanvas.getContext('2d')!;
  const randPage = createSeededRandom(9911);
  pCtx.fillStyle = '#f5eedc';
  pCtx.fillRect(0, 0, 512, 512);

  // Subtle paper fiber speckles
  for (let i = 0; i < 700; i++) {
    pCtx.fillStyle = `rgba(165, 146, 114, ${0.04 + randPage() * 0.05})`;
    pCtx.fillRect(randPage() * 512, randPage() * 512, 2, 1.5);
  }

  // Ruled lines
  pCtx.strokeStyle = 'rgba(130, 152, 142, 0.28)';
  pCtx.lineWidth = 1.5;
  for (let y = 58; y < 470; y += 26) {
    pCtx.beginPath();
    pCtx.moveTo(36, y);
    pCtx.lineTo(476, y);
    pCtx.stroke();
  }

  // Margin line
  pCtx.strokeStyle = 'rgba(176, 108, 94, 0.25)';
  pCtx.beginPath();
  pCtx.moveTo(64, 28);
  pCtx.lineTo(64, 484);
  pCtx.stroke();

  // Gentle calligraphic ink squiggles
  pCtx.strokeStyle = 'rgba(42, 58, 52, 0.56)';
  pCtx.lineWidth = 1.8;
  for (let row = 0; row < 10; row++) {
    const baseY = 54 + row * 26;
    const lineWidth = 170 + randPage() * 190;
    pCtx.beginPath();
    pCtx.moveTo(78, baseY);
    for (let x = 78; x < 78 + lineWidth; x += 12) {
      pCtx.lineTo(x + 6, baseY + (randPage() - 0.5) * 4.5);
    }
    pCtx.stroke();
  }

  const paperPage = register(pageCanvas, THREE.SRGBColorSpace, 1, 1);
  paperPage.wrapS = THREE.ClampToEdgeWrapping;
  paperPage.wrapT = THREE.ClampToEdgeWrapping;

  // 4. Rice Paper Lantern Texture
  const riceCanvas = document.createElement('canvas');
  riceCanvas.width = 256;
  riceCanvas.height = 256;
  const rCtx = riceCanvas.getContext('2d')!;
  const randRice = createSeededRandom(5512);
  rCtx.fillStyle = '#f8f0dc';
  rCtx.fillRect(0, 0, 256, 256);

  for (let i = 0; i < 350; i++) {
    const x = randRice() * 256;
    const y = randRice() * 256;
    const ang = randRice() * Math.PI * 2;
    const len = 6 + randRice() * 16;
    rCtx.strokeStyle = `rgba(218, 198, 162, ${0.15 + randRice() * 0.2})`;
    rCtx.lineWidth = 1;
    rCtx.beginPath();
    rCtx.moveTo(x, y);
    rCtx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    rCtx.stroke();
  }
  const ricePaper = register(riceCanvas, THREE.SRGBColorSpace, 1, 1);

  // 5. Lush Botanical Ground Texture (moss + meadow variation)
  const groundCanvas = document.createElement('canvas');
  groundCanvas.width = 512;
  groundCanvas.height = 512;
  const gCtx = groundCanvas.getContext('2d')!;
  const randGround = createSeededRandom(7321);
  gCtx.fillStyle = '#3b5743';
  gCtx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 2800; i++) {
    const x = randGround() * 512;
    const y = randGround() * 512;
    const r = 2 + randGround() * 10;
    const tint = randGround();
    if (tint < 0.35) {
      gCtx.fillStyle = 'rgba(46, 74, 54, 0.24)';
    } else if (tint < 0.72) {
      gCtx.fillStyle = 'rgba(72, 102, 74, 0.22)';
    } else {
      gCtx.fillStyle = 'rgba(94, 118, 78, 0.16)';
    }
    gCtx.beginPath();
    gCtx.arc(x, y, r, 0, Math.PI * 2);
    gCtx.fill();
  }
  const grassGround = register(groundCanvas, THREE.SRGBColorSpace, 14, 14);

  // 6. Soft Radial Contact Shadow Alpha Map
  const shadowCanvas = document.createElement('canvas');
  shadowCanvas.width = 256;
  shadowCanvas.height = 256;
  const shCtx = shadowCanvas.getContext('2d')!;
  const grad = shCtx.createRadialGradient(128, 128, 10, 128, 128, 122);
  grad.addColorStop(0, 'rgba(8, 16, 12, 0.92)');
  grad.addColorStop(0.5, 'rgba(8, 16, 12, 0.42)');
  grad.addColorStop(1, 'rgba(8, 16, 12, 0)');
  shCtx.fillStyle = grad;
  shCtx.fillRect(0, 0, 256, 256);

  const contactShadow = new THREE.CanvasTexture(shadowCanvas);
  contactShadow.colorSpace = THREE.SRGBColorSpace;
  contactShadow.wrapS = THREE.ClampToEdgeWrapping;
  contactShadow.wrapT = THREE.ClampToEdgeWrapping;
  contactShadow.needsUpdate = true;
  created.push(contactShadow);

  return {
    woodAlbedo,
    woodBump,
    stoneAlbedo,
    stoneBump,
    paperPage,
    ricePaper,
    grassGround,
    contactShadow,
    dispose: () => {
      for (const tex of created) {
        tex.dispose();
      }
    },
  };
}
