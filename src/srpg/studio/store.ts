/**
 * 戰棋工坊 keeps its own projects under `bf.srpg.*`, apart from Studio (`bf.studio.*`) and
 * 群雄劇本工坊 (`bf.rtk.*`), so the kinds never mix.
 */
import { IdbBackedStorage } from '../../app/idbStore';
import { type SrpgProject as RtkProject, newProject } from './model.ts';

const INDEX_KEY = 'bf.srpg.projects.index.v1';
const PROJECT_KEY = (id: string) => `bf.srpg.project.v1.${id}`;

export interface ProjectMeta {
  id: string;
  name: string;
  updatedAt: string;
}

export class SrpgProjectStore {
  constructor(readonly storage: Storage) {}

  static async open(): Promise<{ store: SrpgProjectStore; persistent: boolean }> {
    try {
      const idb = await IdbBackedStorage.open({});
      return { store: new SrpgProjectStore(idb), persistent: true };
    } catch {
      return { store: new SrpgProjectStore(localStorage), persistent: false };
    }
  }

  list(): ProjectMeta[] {
    try {
      const raw = JSON.parse(this.storage.getItem(INDEX_KEY) ?? '[]') as ProjectMeta[];
      return Array.isArray(raw) ? raw.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : [];
    } catch {
      return [];
    }
  }

  load(id: string): RtkProject | null {
    try {
      const raw = this.storage.getItem(PROJECT_KEY(id));
      if (!raw) return null;
      return { ...newProject(id), ...(JSON.parse(raw) as RtkProject) };
    } catch {
      return null;
    }
  }

  save(p: RtkProject): void {
    this.storage.setItem(PROJECT_KEY(p.id), JSON.stringify(p));
    const list = this.list().filter((m) => m.id !== p.id);
    list.push({ id: p.id, name: p.name, updatedAt: p.updatedAt });
    this.storage.setItem(INDEX_KEY, JSON.stringify(list));
  }

  remove(id: string): void {
    this.storage.removeItem(PROJECT_KEY(id));
    this.storage.setItem(INDEX_KEY, JSON.stringify(this.list().filter((m) => m.id !== id)));
  }

  /** A new project kept in memory only: it is saved on the first edit, so an untouched blank never piles up. */
  draft(name?: string): RtkProject {
    const id = `srpg_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
    return newProject(id, name);
  }

  has(id: string): boolean {
    return this.list().some((m) => m.id === id);
  }

  create(name?: string): RtkProject {
    const id = `srpg_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`;
    const p = newProject(id, name);
    this.save(p);
    return p;
  }
}
