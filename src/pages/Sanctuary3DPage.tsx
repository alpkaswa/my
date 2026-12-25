import { useCallback, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Eye,
  Flame,
  Heart,
  Moon,
  PenLine,
  RotateCcw,
  Sun,
  Sunrise,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { fetchMyDiaryEntries } from '../lib/firebaseService';
import { isLikelyTestNoiseEntry } from '../shared/contentFilter';
import { MOOD_MAP, type DiaryEntry, type MoodId } from '../shared/moods';
import { createProceduralTextures } from '../three/proceduralTextures';
import { createSanctuaryMaterials } from '../three/materials';
import {
  buildSanctuarySceneContent,
  INSPECTABLE_INFO,
  type InspectableId,
} from '../three/sanctuaryModels';
import { SanctuaryAmbientAudio } from '../three/ambientAudio';

type AtmosphereId = 'morning' | 'sunset' | 'night';
type CameraPresetId = 'overview' | 'desk' | 'journal' | 'teaset' | 'bonsai' | 'pond';

interface AtmosphereConfig {
  label: string;
  zenith: string;
  horizon: string;
  fog: string;
  fogDensity: number;
  sunDir: [number, number, number];
  sunGlow: string;
  keyColor: string;
  keyIntensity: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  lanternStrength: number;
  fireflyOpacity: number;
  waterColor: string;
  exposure: number;
}

const ATMOSPHERES: Record<AtmosphereId, AtmosphereConfig> = {
  morning: {
    label: 'Bình minh',
    zenith: '#6d9cb7',
    horizon: '#dae7e1',
    fog: '#d7e5df',
    fogDensity: 0.0155,
    sunDir: [0.6, 0.45, -0.66],
    sunGlow: '#ffe8bd',
    keyColor: '#fff1d6',
    keyIntensity: 2.35,
    hemiSky: '#c9e0ee',
    hemiGround: '#4a5f4c',
    hemiIntensity: 0.85,
    lanternStrength: 0.25,
    fireflyOpacity: 0.0,
    waterColor: '#295757',
    exposure: 1.08,
  },
  sunset: {
    label: 'Hoàng hôn',
    zenith: '#425d76',
    horizon: '#e3ac89',
    fog: '#dda888',
    fogDensity: 0.0175,
    sunDir: [-0.72, 0.24, -0.65],
    sunGlow: '#ffb469',
    keyColor: '#ffc280',
    keyIntensity: 2.05,
    hemiSky: '#b7a3af',
    hemiGround: '#443d35',
    hemiIntensity: 0.68,
    lanternStrength: 1.05,
    fireflyOpacity: 0.52,
    waterColor: '#2c484f',
    exposure: 1.04,
  },
  night: {
    label: 'Đêm an yên',
    zenith: '#0a141f',
    horizon: '#172933',
    fog: '#162731',
    fogDensity: 0.02,
    sunDir: [0.45, 0.62, -0.64],
    sunGlow: '#8cb3e8',
    keyColor: '#a6c4f0',
    keyIntensity: 0.88,
    hemiSky: '#2e4764',
    hemiGround: '#1a2821',
    hemiIntensity: 0.45,
    lanternStrength: 1.55,
    fireflyOpacity: 0.92,
    waterColor: '#152e36',
    exposure: 0.96,
  },
};

interface CameraPreset {
  label: string;
  position: [number, number, number];
  target: [number, number, number];
}

const CAMERA_PRESETS: Record<CameraPresetId, CameraPreset> = {
  overview: {
    label: 'Toàn cảnh',
    position: [3.95, 2.55, 4.75],
    target: [-0.2, 0.72, -0.45],
  },
  desk: {
    label: 'Bàn viết',
    position: INSPECTABLE_INFO.desk.cameraPos,
    target: INSPECTABLE_INFO.desk.targetPos,
  },
  journal: {
    label: 'Sổ tay',
    position: INSPECTABLE_INFO.journal.cameraPos,
    target: INSPECTABLE_INFO.journal.targetPos,
  },
  teaset: {
    label: 'Ấm trà',
    position: INSPECTABLE_INFO.teaset.cameraPos,
    target: INSPECTABLE_INFO.teaset.targetPos,
  },
  bonsai: {
    label: 'Cây tùng',
    position: INSPECTABLE_INFO.bonsai.cameraPos,
    target: INSPECTABLE_INFO.bonsai.targetPos,
  },
  pond: {
    label: 'Hồ sen',
    position: INSPECTABLE_INFO.pond.cameraPos,
    target: INSPECTABLE_INFO.pond.targetPos,
  },
};

function probeSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (!dbg) return false;
    const rendererStr = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '');
    const isSoft = /swiftshader|llvmpipe|software|mesa|microsoft basic render|lavapipe/i.test(
      rendererStr
    );
    const loseExt = gl.getExtension('WEBGL_lose_context');
    if (loseExt) loseExt.loseContext();
    return isSoft;
  } catch {
    return false;
  }
}

interface MoodResonance {
  horizonTint: string;
  horizonMix: number;
  fogTint: string;
  fogMix: number;
  sunTint: string;
  sunMix: number;
  waterTint: string;
  waterMix: number;
  fogDelta: number;
  exposureDelta: number;
  lanternBoost: number;
  rippleStrength: number;
  fireflyBoost: number;
}

const MOOD_RESONANCE_PROFILES: Record<'warm' | 'calm' | 'shelter' | 'soothe', MoodResonance> = {
  warm: {
    horizonTint: '#f6d8b4',
    horizonMix: 0.16,
    fogTint: '#ecd9c2',
    fogMix: 0.14,
    sunTint: '#ffe199',
    sunMix: 0.2,
    waterTint: '#2e615c',
    waterMix: 0.15,
    fogDelta: -0.001,
    exposureDelta: 0.04,
    lanternBoost: 0.12,
    rippleStrength: 0.94,
    fireflyBoost: 0.08,
  },
  calm: {
    horizonTint: '#cbe5df',
    horizonMix: 0.14,
    fogTint: '#cce0dc',
    fogMix: 0.14,
    sunTint: '#f7ead1',
    sunMix: 0.12,
    waterTint: '#235e63',
    waterMix: 0.16,
    fogDelta: 0.0005,
    exposureDelta: 0.02,
    lanternBoost: 0.05,
    rippleStrength: 0.72,
    fireflyBoost: 0.04,
  },
  shelter: {
    horizonTint: '#8fa9be',
    horizonMix: 0.18,
    fogTint: '#a5bac9',
    fogMix: 0.16,
    sunTint: '#ffd79b',
    sunMix: 0.16,
    waterTint: '#1d4452',
    waterMix: 0.18,
    fogDelta: 0.002,
    exposureDelta: -0.02,
    lanternBoost: 0.36,
    rippleStrength: 0.64,
    fireflyBoost: 0.16,
  },
  soothe: {
    horizonTint: '#c9d7d1',
    horizonMix: 0.14,
    fogTint: '#cad7d2',
    fogMix: 0.14,
    sunTint: '#ffd194',
    sunMix: 0.18,
    waterTint: '#244e52',
    waterMix: 0.16,
    fogDelta: 0.0012,
    exposureDelta: 0.0,
    lanternBoost: 0.28,
    rippleStrength: 0.52,
    fireflyBoost: 0.1,
  },
};

function getMoodResonance(moodId: MoodId | null): MoodResonance | null {
  if (!moodId) return null;
  if (moodId === 'joyful' || moodId === 'happy' || moodId === 'grateful') {
    return MOOD_RESONANCE_PROFILES.warm;
  }
  if (moodId === 'peaceful' || moodId === 'uncertain') {
    return MOOD_RESONANCE_PROFILES.calm;
  }
  if (moodId === 'sad' || moodId === 'hurt' || moodId === 'lonely' || moodId === 'tired') {
    return MOOD_RESONANCE_PROFILES.shelter;
  }
  return MOOD_RESONANCE_PROFILES.soothe;
}

export function Sanctuary3DPage() {
  const { user, navigate } = useApp();
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const ambientAudioRef = useRef<SanctuaryAmbientAudio | null>(null);

  const [latestEntry, setLatestEntry] = useState<DiaryEntry | null>(null);
  const [latestMoodId, setLatestMoodId] = useState<MoodId | null>(null);
  const [moodSyncOn, setMoodSyncOn] = useState(true);

  const [atmosphere, setAtmosphere] = useState<AtmosphereId>('sunset');
  const [activeCamera, setActiveCamera] = useState<CameraPresetId>('overview');
  const [lanternOn, setLanternOn] = useState(true);
  const [audioOn, setAudioOn] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [inspectedId, setInspectedId] = useState<InspectableId | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Mutable refs read inside the WebGL animation loop without triggering re-renders
  const targetAtmosRef = useRef<AtmosphereId>('sunset');
  const targetLanternRef = useRef<boolean>(true);
  const targetMoodRef = useRef<MoodId | null>(null);
  const cameraGoalRef = useRef<{
    active: boolean;
    pos: THREE.Vector3;
    target: THREE.Vector3;
  }>({
    active: false,
    pos: new THREE.Vector3(...CAMERA_PRESETS.overview.position),
    target: new THREE.Vector3(...CAMERA_PRESETS.overview.target),
  });

  useEffect(() => {
    targetAtmosRef.current = atmosphere;
  }, [atmosphere]);

  useEffect(() => {
    targetLanternRef.current = lanternOn;
  }, [lanternOn]);

  useEffect(() => {
    targetMoodRef.current = moodSyncOn ? latestMoodId : null;
  }, [latestMoodId, moodSyncOn]);

  useEffect(() => {
    if (!user?.id) {
      setLatestEntry(null);
      setLatestMoodId(null);
      return;
    }
    let cancelled = false;
    fetchMyDiaryEntries(user.id, { maxCount: 5 })
      .then((entries) => {
        if (cancelled) return;
        const clean = entries.filter((e) => !isLikelyTestNoiseEntry(e));
        setLatestEntry(clean[0] ?? null);
        const withMood = clean.find((e) => e.moods.length > 0);
        setLatestMoodId(withMood?.moods[0] ?? null);
      })
      .catch(() => {
        // Ignore silent background fetch failures in 3D view
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const applyCameraPreset = useCallback((presetId: CameraPresetId) => {
    const preset = CAMERA_PRESETS[presetId];
    setActiveCamera(presetId);
    cameraGoalRef.current.pos.set(...preset.position);
    cameraGoalRef.current.target.set(...preset.target);
    cameraGoalRef.current.active = true;
  }, []);

  const toggleAmbientAudio = useCallback(() => {
    if (!ambientAudioRef.current) {
      ambientAudioRef.current = new SanctuaryAmbientAudio();
    }
    const audio = ambientAudioRef.current;
    if (audio.isActive()) {
      audio.stop();
      setAudioOn(false);
    } else {
      audio.start();
      setAudioOn(true);
    }
  }, []);

  // Keyboard shortcut 'H' to hide/show control dock for clean Zen mode
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setDockCollapsed((prev) => !prev);
      } else if (e.key === 'Escape') {
        setInspectedId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const isSoftwareGl = probeSoftwareGl();
    const width = mountEl.clientWidth || window.innerWidth;
    const height = mountEl.clientHeight || window.innerHeight;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        alpha: false,
      });
    } catch {
      setWebglError('Thiết bị hiện tại chưa hỗ trợ trình kết xuất 3D WebGL.');
      return;
    }

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = ATMOSPHERES.sunset.exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.shadowMap.enabled = !isSoftwareGl;
    if (!isSoftwareGl) {
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    }

    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const initAtmos = ATMOSPHERES.sunset;
    const sceneFog = new THREE.FogExp2(initAtmos.fog, initAtmos.fogDensity);
    scene.fog = sceneFog;
    scene.background = new THREE.Color(initAtmos.horizon);

    // Procedural IBL via RoomEnvironment on all renderers (including software GL)
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envRT = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.65;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 220);
    camera.position.set(...CAMERA_PRESETS.overview.position);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.overview.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.minDistance = 1.4;
    controls.maxDistance = 14.5;
    controls.minPolarAngle = 0.16;
    controls.maxPolarAngle = Math.PI / 2 - 0.055;
    controls.update();

    // Cancel automatic camera glide immediately when user interacts
    const onControlStart = () => {
      cameraGoalRef.current.active = false;
    };
    controls.addEventListener('start', onControlStart);

    // Key DirectionalLight + HemisphereLight Fill
    const keyLight = new THREE.DirectionalLight(initAtmos.keyColor, initAtmos.keyIntensity);
    keyLight.position.set(
      initAtmos.sunDir[0] * 14,
      Math.max(4, initAtmos.sunDir[1] * 14),
      initAtmos.sunDir[2] * 14
    );
    keyLight.castShadow = !isSoftwareGl;
    if (!isSoftwareGl) {
      keyLight.shadow.mapSize.set(1536, 1536);
      keyLight.shadow.camera.near = 1.5;
      keyLight.shadow.camera.far = 30;
      keyLight.shadow.camera.left = -6.5;
      keyLight.shadow.camera.right = 6.5;
      keyLight.shadow.camera.top = 6.5;
      keyLight.shadow.camera.bottom = -6.5;
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const hemiLight = new THREE.HemisphereLight(
      initAtmos.hemiSky,
      initAtmos.hemiGround,
      initAtmos.hemiIntensity
    );
    scene.add(hemiLight);

    // Procedural Textures, Materials, and Composite Models
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const textures = createProceduralTextures(maxAniso);
    const mats = createSanctuaryMaterials(textures, isSoftwareGl);
    const handles = buildSanctuarySceneContent(scene, mats);

    // Raycasting for object inspection (distinguish click vs orbit drag)
    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    let lastHoverTime = 0;

    const pickInspectable = (clientX: number, clientY: number): InspectableId | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return null;
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);

      const hits = raycaster.intersectObjects(scene.children, true);
      for (const hit of hits) {
        const inspectId = hit.object.userData?.inspectId as InspectableId | undefined;
        if (inspectId && inspectId in INSPECTABLE_INFO) {
          return inspectId;
        }
      }
      return null;
    };

    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };

    const onPointerUp = (e: PointerEvent) => {
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved > 6) return;
      const picked = pickInspectable(e.clientX, e.clientY);
      if (picked) {
        setInspectedId(picked);
        const info = INSPECTABLE_INFO[picked];
        setActiveCamera(picked as CameraPresetId);
        cameraGoalRef.current.pos.set(...info.cameraPos);
        cameraGoalRef.current.target.set(...info.targetPos);
        cameraGoalRef.current.active = true;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastHoverTime < 45) return;
      lastHoverTime = now;
      const picked = pickInspectable(e.clientX, e.clientY);
      renderer.domElement.style.cursor = picked ? 'pointer' : 'grab';
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      const w = mountEl.clientWidth || window.innerWidth;
      const h = mountEl.clientHeight || window.innerHeight;
      if (w <= 0 || h <= 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    // Pre-allocated scratch math objects (zero allocations inside animate)
    const clock = new THREE.Clock();
    const scratchDummy = new THREE.Object3D();
    const scratchZenith = new THREE.Color();
    const scratchHorizon = new THREE.Color();
    const scratchFog = new THREE.Color();
    const scratchSunGlow = new THREE.Color();
    const scratchKeyColor = new THREE.Color();
    const scratchHemiSky = new THREE.Color();
    const scratchHemiGround = new THREE.Color();
    const scratchWaterColor = new THREE.Color();
    const scratchMoodColor = new THREE.Color();
    const scratchSunDir = new THREE.Vector3();
    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const motionScale = prefersReducedMotion ? 0.18 : 1.0;

    const glCtx = isSoftwareGl ? (renderer.getContext() as WebGL2RenderingContext) : null;

    let rafId = 0;
    let softTimerId: number | null = null;
    let disposed = false;

    const stepFrame = () => {
      if (disposed) return;

      const dt = Math.min(clock.getDelta(), 0.08);
      const elapsed = clock.getElapsedTime();
      const k = 1 - Math.exp(-3.4 * dt);
      const camK = 1 - Math.exp(-4.6 * dt);

      // Update animated water shader
      mats.waterUniforms.uTime.value = elapsed * motionScale;

      // Smooth atmosphere interpolation + subtle latest mood resonance
      const cfg = ATMOSPHERES[targetAtmosRef.current];
      const moodRes = getMoodResonance(targetMoodRef.current);

      scratchZenith.set(cfg.zenith);
      scratchHorizon.set(cfg.horizon);
      scratchFog.set(cfg.fog);
      scratchSunGlow.set(cfg.sunGlow);
      scratchKeyColor.set(cfg.keyColor);
      scratchHemiSky.set(cfg.hemiSky);
      scratchHemiGround.set(cfg.hemiGround);
      scratchWaterColor.set(cfg.waterColor);
      scratchSunDir.set(...cfg.sunDir).normalize();

      if (moodRes) {
        scratchHorizon.lerp(scratchMoodColor.set(moodRes.horizonTint), moodRes.horizonMix);
        scratchFog.lerp(scratchMoodColor.set(moodRes.fogTint), moodRes.fogMix);
        scratchSunGlow.lerp(scratchMoodColor.set(moodRes.sunTint), moodRes.sunMix);
        scratchWaterColor.lerp(scratchMoodColor.set(moodRes.waterTint), moodRes.waterMix);
      }

      const targetFogDensity = Math.max(0.008, cfg.fogDensity + (moodRes?.fogDelta ?? 0));
      const targetExposure = cfg.exposure + (moodRes?.exposureDelta ?? 0);
      const targetLanternStrength = cfg.lanternStrength + (moodRes?.lanternBoost ?? 0);
      const targetFireflyOpacity = Math.min(1, cfg.fireflyOpacity + (moodRes?.fireflyBoost ?? 0));
      const targetRipple = prefersReducedMotion ? 0.25 : moodRes?.rippleStrength ?? 1.0;

      mats.waterUniforms.uRippleStrength.value = THREE.MathUtils.lerp(
        mats.waterUniforms.uRippleStrength.value,
        targetRipple,
        k
      );

      mats.skyUniforms.uZenithColor.value.lerp(scratchZenith, k);
      mats.skyUniforms.uHorizonColor.value.lerp(scratchHorizon, k);
      mats.skyUniforms.uSunGlowColor.value.lerp(scratchSunGlow, k);
      mats.skyUniforms.uSunDirection.value.lerp(scratchSunDir, k).normalize();

      sceneFog.color.lerp(scratchFog, k);
      sceneFog.density = THREE.MathUtils.lerp(sceneFog.density, targetFogDensity, k);
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(sceneFog.color);
      }

      keyLight.color.lerp(scratchKeyColor, k);
      keyLight.intensity = THREE.MathUtils.lerp(keyLight.intensity, cfg.keyIntensity, k);
      keyLight.position.set(
        mats.skyUniforms.uSunDirection.value.x * 14,
        Math.max(3.5, mats.skyUniforms.uSunDirection.value.y * 14),
        mats.skyUniforms.uSunDirection.value.z * 14
      );

      hemiLight.color.lerp(scratchHemiSky, k);
      hemiLight.groundColor.lerp(scratchHemiGround, k);
      hemiLight.intensity = THREE.MathUtils.lerp(hemiLight.intensity, cfg.hemiIntensity, k);

      mats.waterSurface.color.lerp(scratchWaterColor, k);
      renderer.toneMappingExposure = THREE.MathUtils.lerp(
        renderer.toneMappingExposure,
        targetExposure,
        k
      );

      // Lantern warm glow
      const desiredLantern = targetLanternRef.current ? targetLanternStrength : 0.0;
      const flicker = prefersReducedMotion
        ? 0.96
        : 0.94 + Math.sin(elapsed * 4.2) * 0.03 + Math.sin(elapsed * 9.7) * 0.02;
      handles.deskLanternLight.intensity = THREE.MathUtils.lerp(
        handles.deskLanternLight.intensity,
        desiredLantern * flicker,
        k
      );
      handles.stoneLanternLight.intensity = THREE.MathUtils.lerp(
        handles.stoneLanternLight.intensity,
        desiredLantern * 0.9 * flicker,
        k
      );
      mats.ricePaperShade.emissiveIntensity = THREE.MathUtils.lerp(
        mats.ricePaperShade.emissiveIntensity,
        targetLanternRef.current ? 0.28 + targetLanternStrength * 0.45 : 0.04,
        k
      );
      mats.lanternCoreGlow.emissiveIntensity = THREE.MathUtils.lerp(
        mats.lanternCoreGlow.emissiveIntensity,
        targetLanternRef.current ? 0.8 + targetLanternStrength * 0.85 : 0.08,
        k
      );

      // Drifting pond fireflies
      mats.fireflyGlow.opacity = THREE.MathUtils.lerp(
        mats.fireflyGlow.opacity,
        targetFireflyOpacity,
        k
      );
      if (mats.fireflyGlow.opacity > 0.02) {
        handles.fireflyInstanced.visible = true;
        for (let i = 0; i < handles.fireflySeeds.length; i++) {
          const seed = handles.fireflySeeds[i];
          const t = elapsed * seed.speed * motionScale + seed.phase;
          scratchDummy.position.set(
            seed.x + Math.sin(t) * 0.32,
            seed.y + Math.sin(t * 1.7) * 0.16,
            seed.z + Math.cos(t * 0.9) * 0.32
          );
          const pulse = prefersReducedMotion ? 0.85 : 0.65 + 0.45 * Math.sin(t * 3.1);
          scratchDummy.scale.setScalar(pulse);
          scratchDummy.rotation.set(0, 0, 0);
          scratchDummy.updateMatrix();
          handles.fireflyInstanced.setMatrixAt(i, scratchDummy.matrix);
        }
        handles.fireflyInstanced.instanceMatrix.needsUpdate = true;
      } else {
        handles.fireflyInstanced.visible = false;
      }

      // Gently swaying shoreline reeds
      for (let i = 0; i < handles.reedSeeds.length; i++) {
        const rs = handles.reedSeeds[i];
        const bend = 0.08 + Math.sin(elapsed * 1.35 * motionScale + rs.phase) * 0.075 * motionScale;
        scratchDummy.position.set(rs.x, 0.02, rs.z);
        scratchDummy.scale.set(1, rs.height, 1);
        scratchDummy.rotation.set(bend, rs.rotY, bend * 0.4);
        scratchDummy.updateMatrix();
        handles.reedInstanced.setMatrixAt(i, scratchDummy.matrix);
      }
      handles.reedInstanced.instanceMatrix.needsUpdate = true;

      // Tea steam wisps rising softly
      for (const wisp of handles.steamWisps) {
        const baseX = (wisp.userData.baseX as number) || 0;
        const baseZ = (wisp.userData.baseZ as number) || 0;
        const phase = (wisp.userData.phase as number) || 0;
        const cycle = (elapsed * 0.35 * motionScale + phase) % 1;
        wisp.position.set(
          baseX + Math.sin(elapsed * 1.4 * motionScale + phase) * 0.015,
          0.078 + cycle * 0.16,
          baseZ + Math.cos(elapsed * 1.1 * motionScale + phase) * 0.012
        );
        const s = 0.55 + cycle * 0.85;
        wisp.scale.setScalar(s);
        if (wisp.material instanceof THREE.MeshBasicMaterial) {
          wisp.material.opacity = Math.sin(cycle * Math.PI) * 0.15;
        }
      }

      // Damped camera preset glide (cancelled immediately on OrbitControls 'start')
      if (cameraGoalRef.current.active) {
        camera.position.lerp(cameraGoalRef.current.pos, camK);
        controls.target.lerp(cameraGoalRef.current.target, camK);
        if (
          camera.position.distanceTo(cameraGoalRef.current.pos) < 0.02 &&
          controls.target.distanceTo(cameraGoalRef.current.target) < 0.02
        ) {
          cameraGoalRef.current.active = false;
        }
      }

      controls.update();
      renderer.render(scene, camera);

      // Software WebGL GPU pacing using fenceSync + 80ms timeout
      if (isSoftwareGl && glCtx && typeof glCtx.fenceSync === 'function') {
        const sync = glCtx.fenceSync(glCtx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        if (sync) glCtx.deleteSync(sync);
        softTimerId = window.setTimeout(() => {
          if (!disposed) rafId = window.requestAnimationFrame(stepFrame);
        }, 80);
      } else {
        rafId = window.requestAnimationFrame(stepFrame);
      }
    };

    rafId = window.requestAnimationFrame(stepFrame);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(rafId);
      if (softTimerId !== null) window.clearTimeout(softTimerId);
      window.removeEventListener('resize', onResize);
      controls.removeEventListener('start', onControlStart);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);

      controls.dispose();
      handles.dispose();
      mats.dispose();
      textures.dispose();
      envRT.dispose();

      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.InstancedMesh) {
          obj.geometry?.dispose();
          if (Array.isArray(obj.material)) {
            obj.material.forEach((m) => m.dispose());
          } else {
            obj.material?.dispose();
          }
        }
      });

      renderer.dispose();
      if (renderer.domElement.parentNode === mountEl) {
        mountEl.removeChild(renderer.domElement);
      }
      ambientAudioRef.current?.stop();
    };
  }, []);

  const inspectedMeta = inspectedId ? INSPECTABLE_INFO[inspectedId] : null;
  const latestMoodDef = latestMoodId ? MOOD_MAP[latestMoodId] : null;

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#162731] select-none">
      {/* Isolated WebGL Mount — strictly zero React children */}
      <div ref={canvasMountRef} className="fixed inset-0" />

      {webglError && (
        <div className="fixed inset-0 z-40 flex items-center justify-center p-6 bg-[#111615]">
          <div className="max-w-sm rounded-2xl bg-[#19201E] border border-[#2B3632] p-6 text-center text-[#EEF3F0]">
            <p className="font-serif-display text-lg font-semibold">Không thể mở không gian 3D</p>
            <p className="mt-2 text-xs text-[#9EB0A8] leading-relaxed">{webglError}</p>
            <button
              type="button"
              onClick={() => navigate('home')}
              className="mt-5 px-4 py-2.5 rounded-xl bg-[#4C7E6D] hover:bg-[#416E5F] text-white text-xs font-medium transition-colors"
            >
              Quay lại trang chủ
            </button>
          </div>
        </div>
      )}

      {/* Minimal Top-Left Navigation & Title Overlay (no backdrop-blur over WebGL) */}
      <div className="fixed top-[max(0.875rem,env(safe-area-inset-top))] left-3.5 sm:top-5 sm:left-5 z-20 flex items-center gap-2.5 pointer-events-none">
        <button
          type="button"
          onClick={() => navigate('home')}
          className="pointer-events-auto inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] rounded-xl bg-[#161E1C]/92 text-[#EEF3F0] border border-[#2D3A36] hover:bg-[#1E2926] text-xs font-medium shadow-md transition-[background-color,transform] duration-150 active:scale-[0.97]"
        >
          <ArrowLeft className="w-3.5 h-3.5 text-[#62B89A]" />
          <span>Quay lại</span>
        </button>

        <div className="px-3.5 py-2 rounded-xl bg-[#161E1C]/88 border border-[#2D3A36] text-[#EEF3F0] shadow-md">
          <h1 className="font-serif-display text-sm sm:text-base font-semibold leading-tight">
            Khu Vườn An Yên
          </h1>
          <p className="hidden sm:block text-[11px] text-[#9EB0A8]">
            {latestMoodDef && moodSyncOn
              ? `Đồng điệu tâm trạng gần nhất: ${latestMoodDef.emoji} ${latestMoodDef.label}`
              : 'Kéo để xoay · Cuộn để thu phóng · Nhấn vào đồ vật để xem gần'}
          </p>
        </div>
      </div>

      {/* Inspected Object Caption Card (top-right on desktop, below header on mobile) */}
      {inspectedMeta && (
        <div className="fixed top-[calc(4.125rem+env(safe-area-inset-top))] left-3.5 right-3.5 sm:top-5 sm:left-auto sm:right-5 sm:w-80 z-20 rounded-2xl bg-[#161E1C]/94 border border-[#2D3A36] p-3.5 text-[#EEF3F0] shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] uppercase tracking-wider text-[#62B89A] font-medium">
                Góc cận cảnh
              </p>
              <h2 className="font-serif-display text-base font-semibold mt-0.5">
                {inspectedMeta.title}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => {
                setInspectedId(null);
                applyCameraPreset('overview');
              }}
              className="p-1.5 rounded-lg text-[#9EB0A8] hover:text-white hover:bg-[#232F2B] transition-colors"
              aria-label="Đóng chú thích"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <p className="mt-1.5 text-xs text-[#C2CFC9] leading-relaxed">
            {inspectedMeta.subtitle}
          </p>
          {inspectedId === 'journal' && latestEntry && (
            <div className="mt-2.5 p-2.5 rounded-xl bg-[#101614] border border-[#25302C] space-y-1">
              <p className="text-[11px] text-[#9EB0A8]">
                Trang viết gần nhất · {latestEntry.entryDate}
              </p>
              <p className="text-xs font-medium text-[#EEF3F0] truncate">
                {latestEntry.title || latestEntry.content.slice(0, 48)}
              </p>
            </div>
          )}
          <div className="mt-2.5 flex items-center justify-between gap-2">
            {inspectedId === 'journal' ? (
              <button
                type="button"
                onClick={() => navigate('diary')}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#4C7E6D] hover:bg-[#416E5F] text-[11px] font-medium text-white transition-colors"
              >
                <PenLine className="w-3 h-3" />
                <span>{latestEntry ? 'Viết tiếp hôm nay' : 'Viết nhật ký'}</span>
              </button>
            ) : (
              <span />
            )}
            <button
              type="button"
              onClick={() => {
                setInspectedId(null);
                applyCameraPreset('overview');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#232F2B] hover:bg-[#2C3A35] text-[11px] font-medium text-[#EEF3F0] transition-colors"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Về toàn cảnh</span>
            </button>
          </div>
        </div>
      )}

      {/* Single Collapsible Bottom-Center Dock (solid/rgba surface, no backdrop-blur, <= 15% height) */}
      <div className="fixed bottom-[max(0.875rem,env(safe-area-inset-bottom))] sm:bottom-5 left-1/2 -translate-x-1/2 z-20 max-w-[calc(100vw-1.5rem)]">
        {dockCollapsed ? (
          <button
            type="button"
            onClick={() => setDockCollapsed(false)}
            className="inline-flex items-center gap-2 px-4 py-2.5 min-h-[40px] rounded-xl bg-[#161E1C]/92 border border-[#2D3A36] text-[#EEF3F0] hover:bg-[#1E2926] text-xs font-medium shadow-lg transition-colors"
          >
            <Eye className="w-3.5 h-3.5 text-[#62B89A]" />
            <span>Hiện bảng điều khiển (H)</span>
            <ChevronUp className="w-3.5 h-3.5 text-[#9EB0A8]" />
          </button>
        ) : (
          <div className="rounded-2xl bg-[#161E1C]/94 border border-[#2D3A36] px-3 py-2.5 sm:px-4 sm:py-2.5 shadow-xl text-[#EEF3F0] flex flex-wrap items-center justify-center gap-2 sm:gap-3">
            {/* Atmosphere Switcher */}
            <div className="flex items-center gap-1 bg-[#0F1513] p-1 rounded-xl border border-[#25302C]">
              {(
                [
                  { id: 'morning', label: 'Bình minh', Icon: Sunrise },
                  { id: 'sunset', label: 'Hoàng hôn', Icon: Sun },
                  { id: 'night', label: 'Đêm', Icon: Moon },
                ] as const
              ).map(({ id, label, Icon }) => {
                const active = atmosphere === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setAtmosphere(id)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#4C7E6D] text-white'
                        : 'text-[#A5B6AE] hover:text-white hover:bg-[#1D2724]'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>

            <span className="hidden lg:block w-px h-5 bg-[#2D3A36]" aria-hidden="true" />

            {/* Camera Viewpoints */}
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar max-w-[calc(100vw-3rem)]">
              {(Object.keys(CAMERA_PRESETS) as CameraPresetId[]).map((presetId) => {
                const active = activeCamera === presetId;
                return (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => {
                      setInspectedId(
                        presetId === 'overview' ? null : (presetId as InspectableId)
                      );
                      applyCameraPreset(presetId);
                    }}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#263631] text-[#73C7A9] border border-[#3B594F]'
                        : 'text-[#B5C4BC] hover:text-white hover:bg-[#1F2A26] border border-transparent'
                    }`}
                  >
                    {CAMERA_PRESETS[presetId].label}
                  </button>
                );
              })}
            </div>

            <span className="hidden lg:block w-px h-5 bg-[#2D3A36]" aria-hidden="true" />

            {/* Mood Resonance, Lantern, Ambient Sound & Collapse */}
            <div className="flex items-center gap-1.5">
              {latestMoodDef && (
                <button
                  type="button"
                  onClick={() => setMoodSyncOn((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    moodSyncOn
                      ? 'bg-[#1F342D] border-[#356354] text-[#73C7A9]'
                      : 'bg-[#1D2623] border-[#2D3A36] text-[#9EB0A8]'
                  }`}
                  title={`Điều chỉnh ánh sáng và mặt hồ theo tâm trạng gần nhất (${latestMoodDef.label})`}
                >
                  <Heart className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Đồng điệu</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setLanternOn((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  lanternOn
                    ? 'bg-[#362819] border-[#785328] text-[#FFD089]'
                    : 'bg-[#1D2623] border-[#2D3A36] text-[#9EB0A8]'
                }`}
                title="Bật/tắt đèn lồng"
              >
                <Flame className="w-3.5 h-3.5" />
                <span>Đèn</span>
              </button>

              <button
                type="button"
                onClick={toggleAmbientAudio}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-colors whitespace-nowrap ${
                  audioOn
                    ? 'bg-[#1F342D] border-[#356354] text-[#73C7A9]'
                    : 'bg-[#1D2623] border-[#2D3A36] text-[#9EB0A8]'
                }`}
                title="Âm thanh gió nhẹ và chuông gió"
              >
                {audioOn ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">Âm thanh</span>
              </button>

              <button
                type="button"
                onClick={() => setDockCollapsed(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-medium bg-[#1D2623] hover:bg-[#27332F] border border-[#2D3A36] text-[#9EB0A8] hover:text-white transition-colors whitespace-nowrap"
                title="Thu gọn bảng điều khiển (H)"
              >
                <ChevronDown className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Ẩn</span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
