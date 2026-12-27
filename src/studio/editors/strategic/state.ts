/**
 * UI state of the grand-strategy editor (selected tab, AI build-out form, caches), kept across re-renders.
 * Lives in its own module so every tab file can read and update it.
 */
import type { CsKbBrief, NsBookBrief } from '../../integrations';
import type { StrategicPresetGenre, StrategicGenModule, StrategicAiDraftResult, COMMANDER_STAT_TEMPLATES } from '../../strategicAiWriter';

import type { StrategicSubTab } from '../strategicEditor';

export interface StrategicUiState {
  activeSubTab: StrategicSubTab;
  selectedRegionIdx: number;
  selectedScenarioIdx: number;
  kbText: string;
  kbSourceNote: string;
  csQuery: string;
  csKbsCache: CsKbBrief[];
  csAutoScanAttempted: boolean;
  selectedCsKbId: string;
  nsBooksCache: NsBookBrief[];
  selectedNsBookId: string;
  aiGenre: StrategicPresetGenre;
  aiModule: StrategicGenModule;
  aiTitle: string;
  aiBrief: string;
  aiRegionCount: number;
  aiCommanderCount: number;
  lastDraft: StrategicAiDraftResult | null;
  draftPreviewOpen: boolean;
  draftPreviewTab: 'regions' | 'commanders' | 'scenarios' | 'doctrines' | 'json';
  appliedDraftOnce: boolean;
  llmGenerating: boolean;
  llmProgressLogs: string[];
  llmStartedAt: number;
  lastBoundProjectKey: string;
  statTemplateKey: keyof typeof COMMANDER_STAT_TEMPLATES;
}

export const strategicUi: StrategicUiState = {
  activeSubTab: 'ai',
  selectedRegionIdx: 0,
  selectedScenarioIdx: 0,
  kbText: '',
  kbSourceNote: '',
  csQuery: '',
  csKbsCache: [],
  csAutoScanAttempted: false,
  selectedCsKbId: '',
  nsBooksCache: [],
  selectedNsBookId: '',
  aiGenre: 'logh_dual',
  aiModule: 'full',
  aiTitle: '',
  aiBrief: '依掛載的世界觀知識庫建立大戰略勢力、領地拓撲、主要將領、開局陣位與 AI 進攻方針。',
  aiRegionCount: 12,
  aiCommanderCount: 14,
  lastDraft: null,
  draftPreviewOpen: true,
  draftPreviewTab: 'regions',
  appliedDraftOnce: false,
  llmGenerating: false,
  llmProgressLogs: [],
  llmStartedAt: 0,
  lastBoundProjectKey: '',
  statTemplateKey: 'logh10',
};
