/**
 * Shared Studio state and actions handed to each page module (see studio/main.ts `pageCtx`).
 * Writable members are live: assigning `ctx.pack = x` updates the Studio's own variable.
 */
import type { DataPack, DomainId } from '../../types';
import type { StudioJobsPanel } from '../jobsPanel';
import type { StudioServiceEndpoints } from '../services';
import type { StudioShellHandle } from '../shell';

export interface StudioPageContext {
  aiProviderId: string;
  currentDomain: DomainId;
  readonly domainSelect: HTMLSelectElement;
  readonly downloadPackJson: () => void;
  editingUnitId: string;
  editingWeaponId: string;
  endpoints: StudioServiceEndpoints;
  readonly exportBfPack: () => void;
  readonly exportOfflinePackage: (kind: "single-html" | "offline-zip" | "portable-zip") => Promise<void>;
  readonly jobs: StudioJobsPanel;
  pack: DataPack;
  readonly persistPack: (opts?: { recordHistory?: boolean | undefined; }) => void;
  previewScenarioId: string;
  readonly renderCurrentRoute: () => void;
  readonly runValidate: () => void;
  readonly shell: StudioShellHandle;
  readonly studioToast: (msg: string) => void;
}
