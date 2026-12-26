/**
 * Canonical replaceable asset manifest for LOGH3 mode.
 *
 * Users can generate their own original/CC0/AI-generated art & music and place
 * files at these exact paths under `public/assets/logh3/` to replace the
 * built-in text badges, procedural VFX, and CC0 BGM fallbacks.
 */

export interface Logh3ReplaceableAssetSpec {
  id: string;
  category: 'audio_bgm' | 'audio_sfx' | 'portrait' | 'ship' | 'battle_object' | 'vfx' | 'cutin' | 'background';
  /** Target path relative to repo root (`public/assets/logh3/...`). */
  path: string;
  recommendedSize: string;
  description: string;
  currentFallback: string;
}

export const LOGH3_ASSET_ROOT = 'public/assets/logh3';

export const LOGH3_REPLACEABLE_ASSETS: readonly Logh3ReplaceableAssetSpec[] = [
  // --- Audio: BGM ---
  { id: 'bgm_title', category: 'audio_bgm', path: 'public/assets/logh3/audio/bgm_title.mp3', recommendedSize: 'MP3/OGG 128-192kbps', description: '標題／開局劇本選擇音樂', currentFallback: 'assets/bgm/space_scifi/dark-intro - Dark Intro_0.ogg (CC0)' },
  { id: 'bgm_strategy_empire', category: 'audio_bgm', path: 'public/assets/logh3/audio/bgm_strategy_empire.mp3', recommendedSize: 'MP3/OGG 128-192kbps', description: '帝國軍戰略星圖／內政音樂', currentFallback: 'assets/bgm/strategy_deploy/covert-operations - covert_operations.mp3 (CC0)' },
  { id: 'bgm_strategy_alliance', category: 'audio_bgm', path: 'public/assets/logh3/audio/bgm_strategy_alliance.mp3', recommendedSize: 'MP3/OGG 128-192kbps', description: '同盟軍戰略星圖／內政音樂', currentFallback: 'assets/bgm/strategy_deploy/covert-operations - covert_operations.mp3 (CC0)' },
  { id: 'bgm_battle_normal', category: 'audio_bgm', path: 'public/assets/logh3/audio/bgm_battle_normal.mp3', recommendedSize: 'MP3/OGG 128-192kbps', description: '艦隊會戰一般交戰音樂', currentFallback: 'assets/bgm/naval_march/battle-theme-0 - Battle.mp3 (CC0)' },
  { id: 'bgm_battle_climax', category: 'audio_bgm', path: 'public/assets/logh3/audio/bgm_battle_climax.mp3', recommendedSize: 'MP3/OGG 128-192kbps', description: '要塞攻防／決戰高潮音樂', currentFallback: 'assets/bgm/naval_march/doom-in-the-morning - MorningAttack.mp3 (CC0)' },
  { id: 'bgm_victory', category: 'audio_bgm', path: 'public/assets/logh3/audio/bgm_victory.mp3', recommendedSize: 'MP3/OGG 128-192kbps', description: '會戰／戰役勝利號角', currentFallback: 'assets/bgm/land_medieval/medieval-victory-theme - victory_0.mp3 (CC0)' },
  { id: 'bgm_defeat', category: 'audio_bgm', path: 'public/assets/logh3/audio/bgm_defeat.mp3', recommendedSize: 'MP3/OGG 128-192kbps', description: '會戰／戰役敗北挽歌', currentFallback: 'assets/bgm/space_scifi/dark-intro - Dark Intro_0.ogg (CC0)' },

  // --- Audio: SFX ---
  { id: 'sfx_beam_volley', category: 'audio_sfx', path: 'public/assets/logh3/audio/sfx_beam_volley.ogg', recommendedSize: 'OGG/WAV <1.5s', description: '光線砲齊射音效', currentFallback: '無（靜音／待補）' },
  { id: 'sfx_fortress_gun', category: 'audio_sfx', path: 'public/assets/logh3/audio/sfx_fortress_gun.ogg', recommendedSize: 'OGG/WAV <2.5s', description: '要塞主砲（雷神之鎚）發射音效', currentFallback: '無（靜音／待補）' },
  { id: 'sfx_explosion', category: 'audio_sfx', path: 'public/assets/logh3/audio/sfx_explosion.ogg', recommendedSize: 'OGG/WAV <1.5s', description: '艦隊擊沉／旗艦爆破音效', currentFallback: '無（靜音／待補）' },
  { id: 'sfx_ui_confirm', category: 'audio_sfx', path: 'public/assets/logh3/audio/sfx_ui_confirm.ogg', recommendedSize: 'OGG/WAV <0.3s', description: '指令下達／回合推進確認音', currentFallback: '無（靜音／待補）' },

  // --- Portraits ---
  { id: 'portrait_empire_range', category: 'portrait', path: 'public/assets/logh3/portraits/admiral_00.png ~ admiral_39.png', recommendedSize: '128x128 PNG', description: '帝國軍 40 位提督頭像（編號對應 admirals[0..39]）', currentFallback: '提督單字文字徽章' },
  { id: 'portrait_alliance_range', category: 'portrait', path: 'public/assets/logh3/portraits/admiral_40.png ~ admiral_81.png', recommendedSize: '128x128 PNG', description: '同盟軍 42 位提督頭像（編號對應 admirals[40..81]）', currentFallback: '提督單字文字徽章' },
  { id: 'portrait_default_empire', category: 'portrait', path: 'public/assets/logh3/portraits/admiral_default_empire.png', recommendedSize: '128x128 PNG', description: '帝國軍通用／未知提督頭像', currentFallback: '帝國單字文字徽章' },
  { id: 'portrait_default_alliance', category: 'portrait', path: 'public/assets/logh3/portraits/admiral_default_alliance.png', recommendedSize: '128x128 PNG', description: '同盟軍通用／未知提督頭像', currentFallback: '同盟單字文字徽章' },

  // --- Ship Sprites (Empire & Alliance x 8 kinds) ---
  { id: 'ship_emp_all', category: 'ship', path: 'public/assets/logh3/ships/ship_emp_{B,H,C,A,D,T,E,P}.png', recommendedSize: '64x64 透明 PNG（艦首朝右）', description: '帝國軍 8 艦種圖示（B戰艦/H高速戰艦/C巡航艦/A航母/D驅逐艦/T運補/E修護/P偵察）', currentFallback: '幾何箭頭＋B/H/C/A/D/T/E/P 文字代號' },
  { id: 'ship_all_all', category: 'ship', path: 'public/assets/logh3/ships/ship_all_{B,H,C,A,D,T,E,P}.png', recommendedSize: '64x64 透明 PNG（艦首朝右）', description: '同盟軍 8 艦種圖示（B戰艦/H高速戰艦/C巡航艦/A航母/D驅逐艦/T運補/E修護/P偵察）', currentFallback: '幾何箭頭＋B/H/C/A/D/T/E/P 文字代號' },

  // --- Battle Objects ---
  { id: 'planet_empire', category: 'battle_object', path: 'public/assets/logh3/battle/planet_empire.png', recommendedSize: '96x96 透明 PNG', description: '帝國領行星圖示', currentFallback: '藍色圓形＋●行星文字標記' },
  { id: 'planet_alliance', category: 'battle_object', path: 'public/assets/logh3/battle/planet_alliance.png', recommendedSize: '96x96 透明 PNG', description: '同盟領行星圖示', currentFallback: '橘紅圓形＋●行星文字標記' },
  { id: 'planet_neutral', category: 'battle_object', path: 'public/assets/logh3/battle/planet_neutral.png', recommendedSize: '96x96 透明 PNG', description: '中立行星圖示', currentFallback: '灰藍圓形＋●行星文字標記' },
  { id: 'fortress_iserlohn', category: 'battle_object', path: 'public/assets/logh3/battle/fortress_iserlohn.png', recommendedSize: '128x128 透明 PNG', description: '伊謝爾倫要塞（液態金屬球體）', currentFallback: '粗框圓形＋射程虛線環＋◆要塞文字標記' },
  { id: 'fortress_geiersburg', category: 'battle_object', path: 'public/assets/logh3/battle/fortress_geiersburg.png', recommendedSize: '128x128 透明 PNG', description: '禿鷹之城要塞', currentFallback: '粗框圓形＋射程虛線環＋◆要塞文字標記' },

  // --- Combat VFX Sprites ---
  { id: 'vfx_beam', category: 'vfx', path: 'public/assets/logh3/vfx/vfx_beam.png', recommendedSize: '256x32 透明 PNG', description: '光線砲齊射光束貼圖', currentFallback: 'Canvas 雙層光束線＋[光線齊射]文字徽章' },
  { id: 'vfx_missile', category: 'vfx', path: 'public/assets/logh3/vfx/vfx_missile.png', recommendedSize: '64x32 透明 PNG', description: '飛彈齊射彈群貼圖', currentFallback: 'Canvas 能量脈衝點＋文字徽章' },
  { id: 'vfx_fighter', category: 'vfx', path: 'public/assets/logh3/vfx/vfx_fighter.png', recommendedSize: '64x64 透明 PNG', description: '艦載機（瓦爾基里／斯巴達尼恩）中隊貼圖', currentFallback: 'Canvas 軌跡＋[艦載機]文字徽章' },
  { id: 'vfx_fortress_beam', category: 'vfx', path: 'public/assets/logh3/vfx/vfx_fortress_beam.png', recommendedSize: '512x96 透明 PNG', description: '要塞主砲（雷神之鎚）超巨型光束', currentFallback: 'Canvas 寬幅能量柱＋衝擊波環＋[◆要塞主砲]文字徽章' },
  { id: 'vfx_shield', category: 'vfx', path: 'public/assets/logh3/vfx/vfx_shield.png', recommendedSize: '128x128 透明 PNG', description: '艦隊防禦陣勢護盾光環', currentFallback: 'Canvas 六邊形護盾框＋[防禦 SHIELD]文字徽章' },
  { id: 'vfx_explosion', category: 'vfx', path: 'public/assets/logh3/vfx/vfx_explosion.png', recommendedSize: '256x256 4x4 Sprite Sheet PNG', description: '艦隊受創／擊沉爆破序列幀', currentFallback: 'Canvas 擴散衝擊波環＋[-XXX 艘]飄浮戰損文字' },

  // --- Combat Cut-in Panels ---
  { id: 'cutin_attack_empire', category: 'cutin', path: 'public/assets/logh3/cutin/cutin_attack_empire.png', recommendedSize: '640x160 PNG', description: '帝國軍艦隊齊射動畫特寫底圖', currentFallback: '文字徽章戰術特寫橫幅' },
  { id: 'cutin_attack_alliance', category: 'cutin', path: 'public/assets/logh3/cutin/cutin_attack_alliance.png', recommendedSize: '640x160 PNG', description: '同盟軍艦隊齊射動畫特寫底圖', currentFallback: '文字徽章戰術特寫橫幅' },
  { id: 'cutin_defend_empire', category: 'cutin', path: 'public/assets/logh3/cutin/cutin_defend_empire.png', recommendedSize: '640x160 PNG', description: '帝國軍防禦陣勢特寫底圖', currentFallback: '文字徽章防禦橫幅' },
  { id: 'cutin_defend_alliance', category: 'cutin', path: 'public/assets/logh3/cutin/cutin_defend_alliance.png', recommendedSize: '640x160 PNG', description: '同盟軍防禦陣勢特寫底圖', currentFallback: '文字徽章防禦橫幅' },
  { id: 'cutin_fortress_gun', category: 'cutin', path: 'public/assets/logh3/cutin/cutin_fortress_gun.png', recommendedSize: '640x160 PNG', description: '要塞主砲發射動畫特寫底圖', currentFallback: '紅金警示文字特寫橫幅' },

  // --- Backgrounds ---
  { id: 'bg_strategy_galaxy', category: 'background', path: 'public/assets/logh3/bg/bg_strategy_galaxy.jpg', recommendedSize: '1920x1080 JPG/WEBP', description: '銀河戰略星圖深空底圖', currentFallback: '深空純色＋星圖格線' },
  { id: 'bg_tactical_space', category: 'background', path: 'public/assets/logh3/bg/bg_tactical_space.jpg', recommendedSize: '2048x2040 JPG/WEBP', description: '會戰戰場深空星雲底圖', currentFallback: '深空純色＋240px 戰術格線' },
];

export function portraitAssetPath(admiralId: number): string {
  const padded = String(Math.max(0, admiralId)).padStart(2, '0');
  return `/assets/logh3/portraits/admiral_${padded}.png`;
}

export function shipAssetPath(faction: 0 | 1, shipCode: string): string {
  const prefix = faction === 0 ? 'emp' : 'all';
  return `/assets/logh3/ships/ship_${prefix}_${shipCode}.png`;
}
