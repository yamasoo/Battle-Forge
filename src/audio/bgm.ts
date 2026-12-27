import type { BgmProfileId, DataPack } from '../types';

export type BgmContext = 'menu' | 'deploy' | 'battle' | 'climax' | 'victory' | 'defeat';

export interface BgmProfileInfo {
  id: BgmProfileId;
  title: string;
  subtitle: string;
  recommendedFor: string;
}

export const BGM_PROFILES: BgmProfileInfo[] = [
  {
    id: 'symphonic_space',
    title: '古典交響・星海史詩（馬勒／德弗札克風）',
    subtitle: '莊嚴弦樂合奏＋銅管低音＋定音鼓，最適合銀河英雄傳說與史詩會戰。',
    recommendedFor: '銀英傳・宇宙歌劇',
  },
  {
    id: 'naval_march',
    title: '大艦巨砲・海上軍樂進行曲',
    subtitle: '厚重銅管進行曲＋軍鼓節奏，重現甲午黃海、對馬海戰與日德蘭氣勢。',
    recommendedFor: '大艦巨砲海戰',
  },
  {
    id: 'eastern_war',
    title: '東方戰鼓・五聲古戰場史詩',
    subtitle: '中國五聲音階＋渾厚戰鼓／太鼓低頻轟鳴，適合虎牢關、寧遠與日本戰國。',
    recommendedFor: '東方古戰場・戰國',
  },
  {
    id: 'napoleonic_fife',
    title: '歐陸線列・軍笛與小軍鼓進行曲',
    subtitle: '清亮軍笛（Fife）配緊湊行軍鼓點，適合拿破崙奧斯特利茨與祖魯戰爭。',
    recommendedFor: '拿破崙・近代陸戰',
  },
  {
    id: 'scifi_ambient',
    title: '深空星海・太空脈衝交響',
    subtitle: '寬廣合成弦樂墊音＋低頻脈衝節奏，專為牛頓慣性深空艦隊戰打造。',
    recommendedFor: '原生牛頓宇宙戰',
  },
];

interface OrchestralPattern {
  tempoMs: number;
  bass: number[];
  harmony: number[]; // mid-range chord / strings pad
  melody: number[];
  drums: number[];   // 0=none, 1=timpani/low drum, 2=snare/crisp hit
  leadWave: OscillatorType;
  leadFilterHz: number;
  loop: boolean;
}

const PROFILES: Record<BgmProfileId, Record<BgmContext, OrchestralPattern>> = {
  // 1. Classical Symphonic (D minor / F major / D major — Mahler/Dvorak inspired)
  symphonic_space: {
    menu: {
      tempoMs: 720,
      bass: [146.83, 146.83, 116.54, 116.54, 130.81, 130.81, 110.0, 146.83],
      harmony: [220.0, 220.0, 174.61, 174.61, 196.0, 196.0, 164.81, 220.0],
      melody: [293.66, 349.23, 440.0, 392.0, 349.23, 329.63, 293.66, 0],
      drums: [1, 0, 0, 0, 1, 0, 0, 0],
      leadWave: 'sawtooth',
      leadFilterHz: 1200,
      loop: true,
    },
    deploy: {
      tempoMs: 680,
      bass: [146.83, 146.83, 110.0, 116.54, 130.81, 130.81, 110.0, 146.83],
      harmony: [220.0, 261.63, 220.0, 233.08, 261.63, 220.0, 196.0, 220.0],
      melody: [293.66, 0, 329.63, 349.23, 392.0, 349.23, 329.63, 293.66],
      drums: [1, 0, 1, 0, 1, 0, 1, 0],
      leadWave: 'triangle',
      leadFilterHz: 1100,
      loop: true,
    },
    battle: {
      tempoMs: 390,
      bass: [146.83, 146.83, 220.0, 146.83, 116.54, 116.54, 130.81, 110.0, 146.83, 146.83, 174.61, 164.81, 146.83, 130.81, 110.0, 146.83],
      harmony: [220.0, 220.0, 293.66, 220.0, 233.08, 233.08, 261.63, 220.0, 220.0, 261.63, 293.66, 261.63, 220.0, 196.0, 220.0, 220.0],
      melody: [293.66, 349.23, 440.0, 440.0, 466.16, 440.0, 392.0, 329.63, 349.23, 392.0, 440.0, 523.25, 440.0, 392.0, 349.23, 293.66],
      drums: [1, 0, 2, 0, 1, 0, 2, 1, 1, 0, 2, 0, 1, 2, 1, 2],
      leadWave: 'sawtooth',
      leadFilterHz: 1400,
      loop: true,
    },
    climax: {
      tempoMs: 280,
      bass: [146.83, 220.0, 146.83, 220.0, 116.54, 174.61, 130.81, 196.0, 146.83, 220.0, 174.61, 220.0, 130.81, 164.81, 110.0, 146.83],
      harmony: [293.66, 293.66, 349.23, 349.23, 233.08, 233.08, 261.63, 261.63, 293.66, 349.23, 392.0, 349.23, 261.63, 293.66, 220.0, 293.66],
      melody: [440.0, 466.16, 523.25, 587.33, 523.25, 466.16, 440.0, 392.0, 440.0, 523.25, 587.33, 659.25, 587.33, 523.25, 440.0, 587.33],
      drums: [1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 1, 2, 1],
      leadWave: 'sawtooth',
      leadFilterHz: 1700,
      loop: true,
    },
    victory: {
      tempoMs: 440,
      bass: [146.83, 196.0, 220.0, 146.83, 146.83, 220.0, 293.66, 146.83],
      harmony: [220.0, 293.66, 329.63, 293.66, 293.66, 369.99, 440.0, 293.66],
      melody: [293.66, 369.99, 440.0, 587.33, 523.25, 587.33, 659.25, 587.33],
      drums: [1, 0, 2, 1, 1, 2, 1, 1],
      leadWave: 'sawtooth',
      leadFilterHz: 1650,
      loop: false,
    },
    defeat: {
      tempoMs: 740,
      bass: [146.83, 116.54, 110.0, 73.42],
      harmony: [220.0, 174.61, 164.81, 146.83],
      melody: [349.23, 329.63, 293.66, 220.0],
      drums: [1, 0, 1, 0],
      leadWave: 'triangle',
      leadFilterHz: 800,
      loop: false,
    },
  },

  // 2. Naval Brass March (Bb major / G minor)
  naval_march: {
    menu: {
      tempoMs: 560,
      bass: [116.54, 174.61, 130.81, 174.61, 116.54, 146.83, 130.81, 116.54],
      harmony: [233.08, 293.66, 261.63, 293.66, 233.08, 261.63, 220.0, 233.08],
      melody: [349.23, 392.0, 466.16, 440.0, 392.0, 349.23, 293.66, 349.23],
      drums: [1, 2, 1, 2, 1, 2, 1, 0],
      leadWave: 'sawtooth',
      leadFilterHz: 1500,
      loop: true,
    },
    deploy: {
      tempoMs: 520,
      bass: [116.54, 116.54, 174.61, 174.61, 155.56, 155.56, 174.61, 116.54],
      harmony: [233.08, 233.08, 293.66, 293.66, 311.13, 293.66, 261.63, 233.08],
      melody: [466.16, 0, 440.0, 392.0, 349.23, 392.0, 440.0, 466.16],
      drums: [1, 2, 2, 1, 1, 2, 2, 1],
      leadWave: 'sawtooth',
      leadFilterHz: 1350,
      loop: true,
    },
    battle: {
      tempoMs: 360,
      bass: [116.54, 174.61, 116.54, 174.61, 155.56, 116.54, 130.81, 174.61, 116.54, 174.61, 146.83, 174.61, 130.81, 174.61, 116.54, 116.54],
      harmony: [233.08, 293.66, 233.08, 293.66, 311.13, 293.66, 261.63, 293.66, 233.08, 293.66, 349.23, 293.66, 261.63, 293.66, 233.08, 233.08],
      melody: [349.23, 466.16, 466.16, 523.25, 587.33, 523.25, 466.16, 392.0, 466.16, 587.33, 622.25, 587.33, 523.25, 466.16, 440.0, 466.16],
      drums: [1, 2, 1, 2, 1, 2, 2, 1, 1, 2, 1, 2, 1, 2, 1, 2],
      leadWave: 'sawtooth',
      leadFilterHz: 1650,
      loop: true,
    },
    climax: {
      tempoMs: 280,
      bass: [98.0, 146.83, 98.0, 146.83, 116.54, 174.61, 130.81, 146.83],
      harmony: [196.0, 233.08, 293.66, 233.08, 233.08, 293.66, 261.63, 293.66],
      melody: [392.0, 466.16, 587.33, 622.25, 587.33, 523.25, 466.16, 587.33],
      drums: [1, 2, 1, 2, 1, 2, 1, 2],
      leadWave: 'sawtooth',
      leadFilterHz: 1850,
      loop: true,
    },
    victory: {
      tempoMs: 400,
      bass: [116.54, 174.61, 233.08, 174.61, 233.08, 233.08],
      harmony: [233.08, 293.66, 349.23, 293.66, 349.23, 466.16],
      melody: [466.16, 523.25, 587.33, 698.46, 587.33, 698.46],
      drums: [1, 2, 1, 2, 1, 1],
      leadWave: 'sawtooth',
      leadFilterHz: 1800,
      loop: false,
    },
    defeat: {
      tempoMs: 700,
      bass: [98.0, 87.31, 77.78, 73.42],
      harmony: [196.0, 174.61, 155.56, 146.83],
      melody: [293.66, 261.63, 233.08, 196.0],
      drums: [1, 0, 1, 0],
      leadWave: 'triangle',
      leadFilterHz: 780,
      loop: false,
    },
  },

  // 3. Eastern Pentatonic War Drums (D-E-G-A-B / Taiko & Guzheng inspired)
  eastern_war: {
    menu: {
      tempoMs: 620,
      bass: [146.83, 146.83, 110.0, 110.0, 130.81, 146.83, 110.0, 146.83],
      harmony: [220.0, 293.66, 220.0, 246.94, 293.66, 220.0, 196.0, 220.0],
      melody: [293.66, 329.63, 440.0, 493.88, 440.0, 392.0, 329.63, 293.66],
      drums: [1, 0, 1, 2, 1, 0, 1, 0],
      leadWave: 'triangle',
      leadFilterHz: 1450,
      loop: true,
    },
    deploy: {
      tempoMs: 540,
      bass: [146.83, 110.0, 146.83, 110.0, 196.0, 146.83, 110.0, 146.83],
      harmony: [293.66, 220.0, 293.66, 246.94, 293.66, 220.0, 246.94, 293.66],
      melody: [440.0, 392.0, 329.63, 293.66, 329.63, 440.0, 493.88, 440.0],
      drums: [1, 1, 2, 1, 1, 1, 2, 1],
      leadWave: 'triangle',
      leadFilterHz: 1500,
      loop: true,
    },
    battle: {
      tempoMs: 320,
      bass: [146.83, 146.83, 110.0, 146.83, 196.0, 146.83, 110.0, 110.0, 146.83, 146.83, 196.0, 220.0, 196.0, 146.83, 110.0, 146.83],
      harmony: [293.66, 220.0, 293.66, 329.63, 392.0, 329.63, 293.66, 220.0, 293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 220.0],
      melody: [440.0, 440.0, 493.88, 587.33, 659.25, 587.33, 493.88, 440.0, 587.33, 659.25, 783.99, 659.25, 587.33, 493.88, 440.0, 587.33],
      drums: [1, 1, 2, 1, 1, 2, 1, 2, 1, 1, 2, 1, 1, 1, 2, 1],
      leadWave: 'sawtooth',
      leadFilterHz: 1600,
      loop: true,
    },
    climax: {
      tempoMs: 250,
      bass: [146.83, 110.0, 146.83, 196.0, 146.83, 110.0, 146.83, 220.0],
      harmony: [293.66, 329.63, 392.0, 440.0, 392.0, 329.63, 293.66, 440.0],
      melody: [587.33, 659.25, 783.99, 880.0, 783.99, 659.25, 587.33, 880.0],
      drums: [1, 2, 1, 2, 1, 1, 2, 1],
      leadWave: 'sawtooth',
      leadFilterHz: 1900,
      loop: true,
    },
    victory: {
      tempoMs: 380,
      bass: [146.83, 196.0, 220.0, 293.66, 220.0, 293.66],
      harmony: [293.66, 392.0, 440.0, 587.33, 440.0, 587.33],
      melody: [440.0, 587.33, 659.25, 783.99, 659.25, 880.0],
      drums: [1, 1, 2, 1, 1, 1],
      leadWave: 'sawtooth',
      leadFilterHz: 1750,
      loop: false,
    },
    defeat: {
      tempoMs: 720,
      bass: [146.83, 110.0, 98.0, 73.42],
      harmony: [220.0, 196.0, 164.81, 146.83],
      melody: [329.63, 293.66, 246.94, 220.0],
      drums: [1, 0, 1, 0],
      leadWave: 'triangle',
      leadFilterHz: 900,
      loop: false,
    },
  },

  // 4. Napoleonic Fife & Snare March (G major / E minor)
  napoleonic_fife: {
    menu: {
      tempoMs: 500,
      bass: [196.0, 146.83, 196.0, 146.83, 164.81, 146.83, 196.0, 196.0],
      harmony: [246.94, 293.66, 246.94, 293.66, 261.63, 293.66, 246.94, 246.94],
      melody: [392.0, 493.88, 587.33, 523.25, 493.88, 440.0, 392.0, 493.88],
      drums: [2, 2, 1, 2, 2, 2, 1, 2],
      leadWave: 'sine',
      leadFilterHz: 2400,
      loop: true,
    },
    deploy: {
      tempoMs: 460,
      bass: [196.0, 196.0, 146.83, 146.83, 130.81, 146.83, 196.0, 146.83],
      harmony: [293.66, 293.66, 246.94, 246.94, 261.63, 293.66, 246.94, 293.66],
      melody: [587.33, 523.25, 493.88, 440.0, 392.0, 440.0, 493.88, 587.33],
      drums: [1, 2, 2, 2, 1, 2, 2, 2],
      leadWave: 'sine',
      leadFilterHz: 2600,
      loop: true,
    },
    battle: {
      tempoMs: 320,
      bass: [196.0, 146.83, 196.0, 146.83, 130.81, 196.0, 146.83, 146.83, 196.0, 146.83, 164.81, 146.83, 130.81, 146.83, 196.0, 196.0],
      harmony: [246.94, 293.66, 246.94, 293.66, 261.63, 246.94, 293.66, 293.66, 246.94, 293.66, 329.63, 293.66, 261.63, 293.66, 246.94, 246.94],
      melody: [587.33, 659.25, 783.99, 659.25, 587.33, 523.25, 493.88, 587.33, 659.25, 783.99, 880.0, 783.99, 659.25, 587.33, 523.25, 587.33],
      drums: [1, 2, 2, 1, 2, 2, 1, 2, 1, 2, 2, 1, 2, 1, 2, 2],
      leadWave: 'triangle',
      leadFilterHz: 2400,
      loop: true,
    },
    climax: {
      tempoMs: 260,
      bass: [164.81, 196.0, 164.81, 146.83, 130.81, 146.83, 164.81, 196.0],
      harmony: [246.94, 293.66, 329.63, 293.66, 261.63, 293.66, 329.63, 392.0],
      melody: [659.25, 783.99, 880.0, 783.99, 659.25, 587.33, 659.25, 783.99],
      drums: [1, 2, 2, 1, 2, 2, 1, 2],
      leadWave: 'sawtooth',
      leadFilterHz: 2100,
      loop: true,
    },
    victory: {
      tempoMs: 360,
      bass: [196.0, 146.83, 196.0, 293.66, 196.0, 196.0],
      harmony: [246.94, 293.66, 392.0, 493.88, 392.0, 493.88],
      melody: [587.33, 659.25, 783.99, 987.77, 783.99, 987.77],
      drums: [1, 2, 1, 2, 1, 1],
      leadWave: 'triangle',
      leadFilterHz: 2500,
      loop: false,
    },
    defeat: {
      tempoMs: 680,
      bass: [164.81, 146.83, 130.81, 123.47],
      harmony: [246.94, 220.0, 196.0, 164.81],
      melody: [329.63, 293.66, 261.63, 246.94],
      drums: [1, 0, 2, 0],
      leadWave: 'sine',
      leadFilterHz: 1100,
      loop: false,
    },
  },

  // 5. Sci-Fi Deep Space Pulse (C minor / Eb major)
  scifi_ambient: {
    menu: {
      tempoMs: 640,
      bass: [130.81, 130.81, 155.56, 155.56, 116.54, 116.54, 130.81, 130.81],
      harmony: [261.63, 311.13, 392.0, 311.13, 233.08, 293.66, 311.13, 261.63],
      melody: [523.25, 0, 466.16, 392.0, 311.13, 349.23, 392.0, 0],
      drums: [1, 0, 0, 0, 1, 0, 0, 0],
      leadWave: 'sine',
      leadFilterHz: 1600,
      loop: true,
    },
    deploy: {
      tempoMs: 520,
      bass: [130.81, 130.81, 196.0, 130.81, 155.56, 155.56, 174.61, 130.81],
      harmony: [261.63, 311.13, 392.0, 311.13, 311.13, 392.0, 349.23, 261.63],
      melody: [392.0, 466.16, 523.25, 466.16, 392.0, 349.23, 311.13, 392.0],
      drums: [1, 0, 2, 0, 1, 0, 2, 0],
      leadWave: 'triangle',
      leadFilterHz: 1500,
      loop: true,
    },
    battle: {
      tempoMs: 310,
      bass: [130.81, 130.81, 196.0, 130.81, 155.56, 155.56, 116.54, 130.81, 130.81, 130.81, 174.61, 155.56, 130.81, 116.54, 98.0, 130.81],
      harmony: [261.63, 311.13, 392.0, 311.13, 311.13, 392.0, 293.66, 261.63, 261.63, 349.23, 392.0, 349.23, 311.13, 293.66, 246.94, 261.63],
      melody: [523.25, 587.33, 622.25, 523.25, 466.16, 392.0, 466.16, 523.25, 622.25, 698.46, 783.99, 698.46, 622.25, 587.33, 466.16, 523.25],
      drums: [1, 0, 2, 1, 1, 0, 2, 0, 1, 0, 2, 1, 1, 2, 1, 2],
      leadWave: 'sawtooth',
      leadFilterHz: 1550,
      loop: true,
    },
    climax: {
      tempoMs: 240,
      bass: [130.81, 196.0, 130.81, 196.0, 155.56, 233.08, 174.61, 196.0],
      harmony: [311.13, 392.0, 523.25, 392.0, 349.23, 466.16, 392.0, 523.25],
      melody: [622.25, 698.46, 783.99, 932.33, 783.99, 698.46, 622.25, 783.99],
      drums: [1, 2, 1, 2, 1, 2, 1, 2],
      leadWave: 'sawtooth',
      leadFilterHz: 1900,
      loop: true,
    },
    victory: {
      tempoMs: 420,
      bass: [130.81, 196.0, 261.63, 196.0, 261.63],
      harmony: [261.63, 329.63, 392.0, 493.88, 523.25],
      melody: [523.25, 659.25, 783.99, 987.77, 1046.5],
      drums: [1, 0, 2, 1, 1],
      leadWave: 'triangle',
      leadFilterHz: 2000,
      loop: false,
    },
    defeat: {
      tempoMs: 760,
      bass: [130.81, 116.54, 98.0, 65.41],
      harmony: [261.63, 233.08, 196.0, 130.81],
      melody: [311.13, 293.66, 261.63, 196.0],
      drums: [1, 0, 0, 0],
      leadWave: 'sine',
      leadFilterHz: 850,
      loop: false,
    },
  },
};

export function resolveBgmProfile(pack: DataPack, scenarioId?: string): BgmProfileId {
  if (scenarioId) {
    const scProf = pack.presentation?.scenarioBgmProfiles?.[scenarioId];
    if (scProf && PROFILES[scProf]) return scProf;
  }
  if (pack.presentation?.bgmProfile && PROFILES[pack.presentation.bgmProfile]) {
    return pack.presentation.bgmProfile;
  }
  if (pack.presentation?.skin === 'space-opera') return 'symphonic_space';
  if (pack.rules.domain === 'naval') return 'naval_march';
  if (pack.rules.domain === 'space') return 'scifi_ambient';
  return 'napoleonic_fife';
}

/**
 * Runtime BGM player:
 * 1) Plays bound external/inline audio from per-scenario `pack.presentation.scenarioBgm[scenarioId]`
 *    or pack-level `pack.presentation.bgm` & `pack.assets` when available.
 * 2) Automatically falls back to a multi-voice (Bass + Strings Harmony + Lead + Drums)
 *    5-profile Orchestral/Historical WebAudio synthesizer so standalone offline HTML always has rich BGM.
 */
export class BgmPlayer {
  private audio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private synthTimer: number | null = null;
  private synthStep = 0;
  private currentContext: BgmContext | null = null;
  private currentProfile: BgmProfileId = 'symphonic_space';
  private currentScenarioId: string | undefined = undefined;
  private currentUri = '';
  private volume = 0.45;
  private muted = false;

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.audio) this.audio.volume = this.muted ? 0 : this.volume * 0.6;
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.audio) this.audio.volume = this.muted ? 0 : this.volume * 0.6;
  }

  public getCurrentContext(): BgmContext | null {
    return this.currentContext;
  }

  public resolveUri(pack: DataPack, context: BgmContext, scenarioId?: string): string | null {
    if (scenarioId && context !== 'menu') {
      const scAssetId = pack.presentation?.scenarioBgm?.[scenarioId]?.[context];
      if (scAssetId) {
        const scAsset = pack.assets?.[scAssetId];
        if (scAsset?.uri) return scAsset.uri;
      }
    }
    const assetId = pack.presentation?.bgm?.[context];
    if (!assetId) return null;
    const asset = pack.assets?.[assetId];
    if (!asset?.uri) return null;
    return asset.uri;
  }

  public playForContext(pack: DataPack, context: BgmContext, scenarioId?: string): void {
    const profile = resolveBgmProfile(pack, scenarioId);
    const uri = this.resolveUri(pack, context, scenarioId);
    const sameTrack =
      this.currentContext === context &&
      this.currentProfile === profile &&
      this.currentScenarioId === scenarioId &&
      this.currentUri === (uri ?? '') &&
      (this.audio || this.synthTimer !== null);
    if (sameTrack) {
      return;
    }
    this.currentContext = context;
    this.currentProfile = profile;
    this.currentScenarioId = scenarioId;

    if (uri && typeof Audio !== 'undefined') {
      if (this.currentUri === uri && this.audio) {
        this.audio.volume = this.muted ? 0 : this.volume * 0.6;
        return;
      }
      this.stopTrackOnly();
      try {
        const el = new Audio(uri);
        el.loop = context !== 'victory' && context !== 'defeat';
        el.volume = this.muted ? 0 : this.volume * 0.6;
        this.audio = el;
        this.currentUri = uri;
        void el.play().catch(() => {
          // Clear currentUri so subsequent user-gesture playForContext retries the real MP3
          if (this.audio === el) {
            this.audio = null;
            this.currentUri = '';
          }
          this.startOrchestralSynth(profile, context);
        });
        return;
      } catch {
        this.audio = null;
        this.currentUri = '';
      }
    }

    this.startOrchestralSynth(profile, context);
  }

  private startOrchestralSynth(profile: BgmProfileId, context: BgmContext): void {
    this.stopTrackOnly();
    const Ctor =
      typeof window !== 'undefined'
        ? (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)
        : undefined;
    if (!Ctor || typeof window === 'undefined') return;

    try {
      if (!this.audioCtx) this.audioCtx = new Ctor();
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume().catch(() => undefined);
      }
    } catch {
      return;
    }

    const pattern = PROFILES[profile][context];
    this.synthStep = 0;

    const playBeat = () => {
      if (!this.audioCtx || this.muted || this.volume <= 0.01) {
        this.synthStep++;
        return;
      }
      const idx = this.synthStep;
      if (!pattern.loop && idx >= pattern.melody.length) {
        this.stopTrackOnly();
        return;
      }
      const stepIdx = idx % pattern.melody.length;
      const now = this.audioCtx.currentTime;
      const dur = (pattern.tempoMs / 1000) * 0.96;
      const masterVol = this.volume * 0.085;

      // Voice 1: Brass / Cello Bass
      const bassHz = pattern.bass[stepIdx % pattern.bass.length];
      if (bassHz > 0) {
        this.triggerVoice(this.audioCtx, 'triangle', bassHz, now, dur * 1.05, masterVol * 1.15, 520);
      }
      // Voice 2: Strings Harmony Pad
      const harmHz = pattern.harmony[stepIdx % pattern.harmony.length];
      if (harmHz > 0) {
        this.triggerVoice(this.audioCtx, 'sine', harmHz, now, dur * 1.12, masterVol * 0.58, 950);
      }
      // Voice 3: Orchestral Lead Melody
      const melHz = pattern.melody[stepIdx];
      if (melHz > 0) {
        this.triggerVoice(this.audioCtx, pattern.leadWave, melHz, now, dur * 0.85, masterVol * 0.55, pattern.leadFilterHz);
      }
      // Voice 4: Timpani / Taiko / Snare Percussion
      const drum = pattern.drums[stepIdx % pattern.drums.length];
      if (drum === 1) {
        this.triggerDrum(this.audioCtx, now, 86, 42, 0.22, masterVol * 1.25);
      } else if (drum === 2) {
        this.triggerSnare(this.audioCtx, now, 0.09, masterVol * 0.52);
      }
      this.synthStep++;
    };

    playBeat();
    this.synthTimer = window.setInterval(playBeat, pattern.tempoMs);
  }

  private triggerVoice(
    ctx: AudioContext,
    type: OscillatorType,
    freq: number,
    startTime: number,
    duration: number,
    gainPeak: number,
    filterHz: number,
  ): void {
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(filterHz, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.055);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + Math.max(0.12, duration));

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.06);
  }

  private triggerDrum(
    ctx: AudioContext,
    startTime: number,
    startHz: number,
    endHz: number,
    duration: number,
    gainPeak: number,
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startHz, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(24, endHz), startTime + duration);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(gainPeak, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.03);
  }

  private triggerSnare(ctx: AudioContext, startTime: number, duration: number, gainPeak: number): void {
    const len = Math.max(256, Math.floor(ctx.sampleRate * duration));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1600, startTime);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, startTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(startTime);
  }

  private stopTrackOnly(): void {
    if (this.synthTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.synthTimer);
      this.synthTimer = null;
    }
    if (this.audio) {
      try {
        this.audio.pause();
        this.audio.currentTime = 0;
      } catch {
        // ignore
      }
    }
    this.audio = null;
    this.currentUri = '';
  }

  public stop(): void {
    this.stopTrackOnly();
    this.currentContext = null;
  }
}
