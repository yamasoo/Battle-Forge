import type {
  DataPack,
  DivisionFormationId,
  DomainId,
  ScenarioConfig,
  UnitTemplate,
  WeaponMount,
  WeaponSpec,
} from '../types';
import { DIVISION_FORMATIONS } from '../engine/division';
import {
  buildCustomScenario,
  buildTerrainPreset,
  computeRosterCost,
  computeTemplateCost,
  CUSTOM_ROSTER_BUDGET,
  loadForgeRosters,
  saveForgeRosters,
  terrainPresetOptions,
  type CustomRosterEntry,
  type TerrainPresetId,
  uniqueDiyId,
  upsertUnitTemplate,
  upsertWeaponSpec,
} from '../engine/forgeStore';
import { formatStars, getScenarioRecord } from '../app/records';
import { clearChildren, h } from './dom';
import { trapModal } from './modal';

export type ForgeTab = 'scenarios' | 'designer' | 'weapons';

export interface ForgeViewCallbacks {
  getPack: () => DataPack;
  onSwitchDomain: (domain: DomainId) => void;
  onLaunchScenario: (scenario: ScenarioConfig) => void;
  onPackMutated: (pack: DataPack) => void;
  onResetDomainPack: () => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export class ForgeView {
  private backdrop: HTMLElement | null = null;
  private untrap: (() => void) | null = null;
  private activeTab: ForgeTab = 'scenarios';
  private cb: ForgeViewCallbacks;

  private blueRoster: CustomRosterEntry[] = [];
  private redRoster: CustomRosterEntry[] = [];
  private terrainPreset: TerrainPresetId = 'default';
  private blueSide: 'south' | 'north' = 'south';
  private rosterBudget = CUSTOM_ROSTER_BUDGET;
  private editingTemplateId = '';
  private editingWeaponId = '';

  constructor(callbacks: ForgeViewCallbacks) {
    this.cb = callbacks;
  }

  public open(initialTab: ForgeTab = 'scenarios'): void {
    this.activeTab = initialTab;
    const stored = loadForgeRosters();
    if (stored) {
      this.blueRoster = stored.blue;
      this.redRoster = stored.red;
    }
    this.ensureDefaultRosters();
    this.persistRosters();
    this.render();
  }

  public close(): void {
    this.untrap?.();
    this.untrap = null;
    if (this.backdrop) {
      this.backdrop.remove();
      this.backdrop = null;
    }
    this.cb.onClose();
  }

  private persistRosters(): void {
    saveForgeRosters(this.blueRoster, this.redRoster);
  }

  private downloadJson(filename: string, data: unknown): void {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }

  private ensureDefaultRosters(): void {
    const pack = this.cb.getPack();
    const tplIds = Object.keys(pack.templates);
    if (tplIds.length === 0) return;
    if (!pack.templates[this.editingTemplateId]) {
      this.editingTemplateId = tplIds[0];
    }
    const wIds = Object.keys(pack.weapons);
    if (wIds.length > 0 && !pack.weapons[this.editingWeaponId]) {
      this.editingWeaponId = wIds[0];
    }

    const validBlue = this.blueRoster.filter((r) => Boolean(pack.templates[r.templateId]));
    const validRed = this.redRoster.filter((r) => Boolean(pack.templates[r.templateId]));
    if (validBlue.length === 0) {
      this.blueRoster = [
        { templateId: tplIds[0], count: 2, divisionName: '我方第一分隊', divisionFormation: 'line_ahead' },
        ...(tplIds[1] ? [{ templateId: tplIds[1], count: 2, divisionName: '我方第二分隊', divisionFormation: 'echelon' as DivisionFormationId }] : []),
      ];
    } else {
      this.blueRoster = validBlue;
    }
    if (validRed.length === 0) {
      this.redRoster = [
        { templateId: tplIds[0], count: 2, divisionName: '敵方第一分隊', divisionFormation: 'line_ahead' },
        ...(tplIds[1] ? [{ templateId: tplIds[1], count: 2, divisionName: '敵方第二分隊', divisionFormation: 'echelon' as DivisionFormationId }] : []),
      ];
    } else {
      this.redRoster = validRed;
    }
  }

  private render(): void {
    this.untrap?.();
    this.untrap = null;
    if (this.backdrop) this.backdrop.remove();
    const pack = this.cb.getPack();

    const domains: Array<{ id: DomainId; label: string }> = [
      { id: 'naval', label: '海戰' },
      { id: 'land', label: '地面會戰' },
      { id: 'space', label: '宇宙戰' },
    ];

    const tabs: Array<{ id: ForgeTab; label: string }> = [
      { id: 'scenarios', label: '劇本與自由編隊' },
      { id: 'designer', label: '設計與建造（DIY）' },
      { id: 'weapons', label: '武器圖鑑' },
    ];

    const body = h('div', { className: 'bf-forge-body' });
    if (this.activeTab === 'scenarios') this.renderScenariosTab(body, pack);
    else if (this.activeTab === 'designer') this.renderDesignerTab(body, pack);
    else this.renderWeaponsTab(body, pack);

    const panel = h(
      'div',
      { className: 'bf-forge-panel', onClick: (e: Event) => e.stopPropagation() },
      h(
        'div',
        { className: 'bf-forge-head' },
        h(
          'div',
          { className: 'bf-forge-head-left' },
          h('div', { className: 'bf-modal-title' }, `Battle-Forge 作戰工坊｜${pack.rules.title}`),
          h(
            'div',
            { className: 'bf-glass bf-segmented' },
            ...domains.map((d) =>
              h(
                'button',
                {
                  className: `bf-seg-btn ${pack.rules.domain === d.id ? 'active' : ''}`,
                  onClick: () => {
                    this.cb.onSwitchDomain(d.id);
                    this.blueRoster = [];
                    this.redRoster = [];
                    this.ensureDefaultRosters();
                    this.persistRosters();
                    this.render();
                  },
                },
                d.label,
              ),
            ),
          ),
        ),
        h(
          'div',
          { className: 'bf-btn-row' },
          h(
            'button',
            {
              className: 'bf-icon-btn',
              onClick: () => {
                if (
                  typeof window !== 'undefined' &&
                  !window.confirm('確定要還原此領域為預設資料包？\n目前的自訂資料會保留一份本機備份（_backup）。')
                ) {
                  return;
                }
                this.cb.onResetDomainPack();
                this.ensureDefaultRosters();
                this.persistRosters();
                this.render();
              },
            },
            '還原預設資料',
          ),
          h('button', { className: 'bf-icon-btn', onClick: () => this.close() }, '返回戰場 ✕'),
        ),
      ),
      h(
        'div',
        { className: 'bf-forge-tabs' },
        ...tabs.map((t) =>
          h(
            'button',
            {
              className: `bf-forge-tab ${this.activeTab === t.id ? 'active' : ''}`,
              onClick: () => {
                this.activeTab = t.id;
                this.render();
              },
            },
            t.label,
          ),
        ),
      ),
      body,
    );

    this.backdrop = h('div', { className: 'bf-modal-backdrop', onClick: () => this.close() }, panel);
    document.body.appendChild(this.backdrop);
    this.untrap = trapModal(this.backdrop, { onClose: () => this.close() });
  }

  private renderScenariosTab(container: HTMLElement, pack: DataPack): void {
    clearChildren(container);

    // 1. Historical / Built-in Scenarios
    const scenGrid = h('div', { className: 'bf-card-grid' });
    for (const sc of pack.scenarios) {
      const blueCount = sc.units.filter((u) => u.faction === 'blue').length;
      const redCount = sc.units.filter((u) => u.faction === 'red').length;
      const rec = getScenarioRecord(sc.id);
      scenGrid.appendChild(
        h(
          'div',
          { className: 'bf-card' },
          h('div', { className: 'bf-card-title' }, sc.name),
          h('div', { className: 'bf-card-meta' }, `${sc.era ?? pack.rules.title} · 我方 ${blueCount} vs 敵方 ${redCount}`),
          rec
            ? h('div', { className: 'bf-scenario-record' }, `最佳 ${formatStars(rec.bestStars)} · 通關 ${rec.wins}/${rec.plays}`)
            : null,
          h('div', { className: 'bf-card-desc' }, sc.description),
          h(
            'button',
            {
              className: 'bf-cmd-btn active',
              onClick: () => {
                this.cb.onLaunchScenario(sc);
                this.close();
              },
            },
            '載入此劇本並出擊',
          ),
        ),
      );
    }

    // 2. Custom Skirmish Builder
    const tplEntries = Object.values(pack.templates);
    const summaryEl = h('div', { className: 'bf-card-meta' });
    const overEl = h('div', { className: 'bf-roster-over' });
    const refreshCosts = () => {
      const blueCost = computeRosterCost(pack, this.blueRoster);
      const redCost = computeRosterCost(pack, this.redRoster);
      summaryEl.textContent = `我方戰力 ${blueCost} / 敵方 ${redCost} / 上限 ${this.rosterBudget}`;
      const over = blueCost > this.rosterBudget || redCost > this.rosterBudget;
      overEl.textContent = over
        ? `戰力超過上限：我方 ${blueCost}／敵方 ${redCost}（上限 ${this.rosterBudget} pt）`
        : '';
      overEl.style.display = over ? '' : 'none';
    };

    const terrainSel = h(
      'select',
      {
        className: 'bf-select',
        onChange: (e: Event) => {
          this.terrainPreset = (e.target as HTMLSelectElement).value as TerrainPresetId;
          this.persistRosters();
        },
      },
      ...terrainPresetOptions(pack.rules.domain).map((opt) =>
        h('option', { value: opt.id, selected: opt.id === this.terrainPreset ? true : undefined }, opt.label),
      ),
    );

    const directionSel = h(
      'select',
      {
        className: 'bf-select',
        onChange: (e: Event) => {
          this.blueSide = (e.target as HTMLSelectElement).value === 'north' ? 'north' : 'south';
          this.persistRosters();
        },
      },
      h('option', { value: 'south', selected: this.blueSide === 'south' ? true : undefined }, '我方南側北進'),
      h('option', { value: 'north', selected: this.blueSide === 'north' ? true : undefined }, '我方北側南進'),
    );

    const budgetInput = h('input', {
      className: 'bf-input bf-input-sm',
      type: 'number',
      min: 100,
      value: this.rosterBudget,
      onChange: (e: Event) => {
        const input = e.target as HTMLInputElement;
        this.rosterBudget = Math.max(100, Math.round(Number(input.value)) || CUSTOM_ROSTER_BUDGET);
        input.value = String(this.rosterBudget);
        refreshCosts();
      },
    });

    const renderRosterSide = (title: string, roster: CustomRosterEntry[], isBlue: boolean) => {
      const list = h('div', { className: 'bf-roster-list' });
      const titleEl = h('div', { className: 'bf-card-title' });
      const updateTitle = () => {
        titleEl.textContent = `${title}（總戰力 ${computeRosterCost(pack, roster)} pt）`;
      };
      updateTitle();
      const rostersChanged = () => {
        this.persistRosters();
        refreshCosts();
      };

      roster.forEach((row, idx) => {

        const tplSel = h(
          'select',
          {
            className: 'bf-select',
            onChange: (e: Event) => {
              row.templateId = (e.target as HTMLSelectElement).value;
              updateTitle();
              rostersChanged();
            },
          },
          ...tplEntries.map((t) =>
            h('option', { value: t.templateId, selected: t.templateId === row.templateId ? true : undefined }, `${t.classLabel} (${computeTemplateCost(pack, t)}pt)`),
          ),
        );

        const nameInput = h('input', {
          className: 'bf-input',
          value: row.divisionName,
          onChange: (e: Event) => {
            row.divisionName = (e.target as HTMLInputElement).value;
            this.persistRosters();
          },
        });

        const formSel = h(
          'select',
          {
            className: 'bf-select',
            onChange: (e: Event) => {
              row.divisionFormation = (e.target as HTMLSelectElement).value as DivisionFormationId;
              this.persistRosters();
            },
          },
          ...DIVISION_FORMATIONS.map((f) =>
            h('option', { value: f.id, selected: f.id === row.divisionFormation ? true : undefined }, f.label),
          ),
        );

        const countInput = h('input', {
          className: 'bf-input bf-input-sm',
          type: 'number',
          min: 1,
          max: 8,
          value: row.count,
          onChange: (e: Event) => {
            // Leaving the field by clicking a button must not rebuild that button mid-click
            const input = e.target as HTMLInputElement;
            row.count = Math.max(1, Math.min(8, Math.round(Number(input.value)) || 1));
            input.value = String(row.count);
            updateTitle();
            rostersChanged();
          },
        });

        list.appendChild(
          h(
            'div',
            { className: 'bf-roster-row' },
            tplSel,
            nameInput,
            countInput,
            formSel,
            h(
              'button',
              {
                className: 'bf-icon-btn',
                onClick: () => {
                  roster.splice(idx, 1);
                  this.persistRosters();
                  this.render();
                },
              },
              '刪除',
            ),
          ),
        );
      });

      return h(
        'div',
        { className: 'bf-card' },
        h(
          'div',
          { className: 'bf-card-head-row' },
          titleEl,
          h(
            'button',
            {
              className: 'bf-icon-btn',
              onClick: () => {
                if (tplEntries.length === 0) return;
                roster.push({
                  templateId: tplEntries[0].templateId,
                  count: 2,
                  divisionName: `${isBlue ? '我方' : '敵方'}第 ${roster.length + 1} 分隊`,
                  divisionFormation: 'line_ahead',
                });
                this.persistRosters();
                this.render();
              },
            },
            '+ 新增分隊',
          ),
        ),
        list,
      );
    };

    container.append(
      h('div', { className: 'bf-section-title' }, '歷史與參考劇本'),
      scenGrid,
      h('div', { className: 'bf-section-title' }, '自由編隊作戰（可使用 DIY 自訂單位）'),
      h(
        'div',
        { className: 'bf-card' },
        h('div', { className: 'bf-card-title' }, '戰場設定'),
        h(
          'div',
          { className: 'bf-forge-row' },
          h('span', { className: 'bf-forge-label' }, '地形預設'),
          terrainSel,
          h('span', { className: 'bf-forge-label' }, '部署方向'),
          directionSel,
          h('span', { className: 'bf-forge-label' }, '戰力上限（pt）'),
          budgetInput,
        ),
        summaryEl,
        overEl,
      ),
      h(
        'div',
        { className: 'bf-two-col' },
        renderRosterSide('我方編隊（藍軍）', this.blueRoster, true),
        renderRosterSide('敵方編隊（紅軍）', this.redRoster, false),
      ),
      h(
        'div',
        { className: 'bf-btn-row' },
        h(
          'button',
          {
            className: 'bf-cmd-btn active',
            onClick: () => {
              refreshCosts();
              const blueCost = computeRosterCost(pack, this.blueRoster);
              const redCost = computeRosterCost(pack, this.redRoster);
              if (blueCost > this.rosterBudget || redCost > this.rosterBudget) {
                this.cb.onNotify(
                  `戰力超過上限（我方 ${blueCost}／敵方 ${redCost}／上限 ${this.rosterBudget}），請調整編隊或提高上限`,
                );
                return;
              }
              const customScen = buildCustomScenario(pack, {
                name: `自由編隊會戰（${pack.rules.title}）`,
                blueRoster: this.blueRoster,
                redRoster: this.redRoster,
                terrain: buildTerrainPreset(pack, this.terrainPreset),
                blueSide: this.blueSide,
              });
              if (customScen.units.length < 2) {
                this.cb.onNotify('請至少在雙方各配置 1 支單位');
                return;
              }
              this.cb.onLaunchScenario(customScen);
              this.close();
            },
          },
          '以此自由編隊立即出擊',
        ),
      ),
    );
    refreshCosts();
  }

  private renderDesignerTab(container: HTMLElement, pack: DataPack): void {
    clearChildren(container);
    const tplList = Object.values(pack.templates);
    const current = pack.templates[this.editingTemplateId] ?? tplList[0];
    if (!current) return;

    const draft: UnitTemplate = JSON.parse(JSON.stringify(current)) as UnitTemplate;
    const weaponList = Object.values(pack.weapons);

    const numField = (label: string, val: number, step: number, onChange: (n: number) => void) =>
      h(
        'label',
        { className: 'bf-form-item' },
        h('span', { className: 'bf-field-desc' }, label),
        h('input', {
          className: 'bf-input',
          type: 'number',
          step,
          value: val,
          onChange: (e: Event) => onChange(Number((e.target as HTMLInputElement).value) || 0),
        }),
      );

    const primaryWeaponId = draft.weapons[0]?.weaponId ?? weaponList[0]?.id ?? '';
    const secondaryWeaponId = draft.weapons[1]?.weaponId ?? '';

    const makeWeaponSelect = (label: string, selectedId: string, allowNone: boolean, onChange: (id: string) => void) =>
      h(
        'label',
        { className: 'bf-form-item' },
        h('span', { className: 'bf-field-desc' }, label),
        h(
          'select',
          {
            className: 'bf-select',
            onChange: (e: Event) => onChange((e.target as HTMLSelectElement).value),
          },
          allowNone ? h('option', { value: '', selected: selectedId === '' ? true : undefined }, '（無）') : null,
          ...weaponList.map((w) =>
            h('option', { value: w.id, selected: w.id === selectedId ? true : undefined }, `${w.name}（射程 ${w.range}）`),
          ),
        ),
      );

    const sidebar = h(
      'div',
      { className: 'bf-card' },
      h('div', { className: 'bf-card-title' }, '現有單位模板'),
      ...tplList.map((t) =>
        h(
          'button',
          {
            className: `bf-list-btn ${t.templateId === current.templateId ? 'active' : ''}`,
            onClick: () => {
              this.editingTemplateId = t.templateId;
              this.render();
            },
          },
          `${t.classLabel} · ${computeTemplateCost(pack, t)} pt`,
        ),
      ),
      h(
        'button',
        {
          className: 'bf-icon-btn',
          onClick: () => {
            const copy = JSON.parse(JSON.stringify(current)) as UnitTemplate;
            copy.templateId = uniqueDiyId(current.templateId, Object.keys(pack.templates));
            copy.classLabel = `${current.classLabel}（改）`;
            upsertUnitTemplate(pack, copy);
            this.cb.onPackMutated(pack);
            this.editingTemplateId = copy.templateId;
            this.cb.onNotify(`已建立自訂模板：${copy.classLabel}`);
            this.render();
          },
        },
        '+ 複製為新 DIY 模板',
      ),
    );

    const formCard = h(
      'div',
      { className: 'bf-card' },
      h('div', { className: 'bf-card-title' }, `編輯模板：${draft.classLabel}（預估戰力 ${computeTemplateCost(pack, draft)} pt）`),
      h(
        'div',
        { className: 'bf-form-grid' },
        h(
          'label',
          { className: 'bf-form-item' },
          h('span', { className: 'bf-field-desc' }, '顯示名稱'),
          h('input', {
            className: 'bf-input',
            value: draft.classLabel,
            onChange: (e: Event) => {
              draft.classLabel = (e.target as HTMLInputElement).value;
            },
          }),
        ),
        numField('結構耐久（maxIntegrity）', draft.stats.maxIntegrity, 10, (n) => (draft.stats.maxIntegrity = Math.max(10, n))),
        numField('士氣／護盾（maxCohesion）', draft.stats.maxCohesion, 5, (n) => (draft.stats.maxCohesion = Math.max(10, n))),
        numField('最大航速／跑速（m/s）', draft.physics.maxSpeed, 1, (n) => (draft.physics.maxSpeed = Math.max(1, n))),
        numField('轉向速率（rad/s）', draft.physics.turnRate, 0.05, (n) => (draft.physics.turnRate = Math.max(0.05, n))),
        numField('正面裝甲／防禦（front）', draft.stats.defenseArcs.front, 2, (n) => (draft.stats.defenseArcs.front = Math.max(1, n))),
        numField('側面裝甲／防禦（flank）', draft.stats.defenseArcs.flank, 2, (n) => (draft.stats.defenseArcs.flank = Math.max(1, n))),
        numField('後方裝甲／防禦（rear）', draft.stats.defenseArcs.rear, 2, (n) => (draft.stats.defenseArcs.rear = Math.max(1, n))),
        numField('寬度／正面寬（baseWidth）', draft.geometry.baseWidth, 4, (n) => (draft.geometry.baseWidth = Math.max(8, n))),
        numField('長度／縱深（baseLength）', draft.geometry.baseLength, 10, (n) => (draft.geometry.baseLength = Math.max(10, n))),
        makeWeaponSelect('主武裝掛載', primaryWeaponId, false, (id) => {
          const arc: WeaponMount['mountArc'] = pack.rules.domain === 'naval' ? 'broadside' : 'front';
          if (draft.weapons[0]) draft.weapons[0].weaponId = id;
          else draft.weapons.push({ weaponId: id, mountArc: arc });
        }),
        makeWeaponSelect('副武裝掛載', secondaryWeaponId, true, (id) => {
          if (!id) {
            draft.weapons = draft.weapons.slice(0, 1);
          } else if (draft.weapons[1]) {
            draft.weapons[1].weaponId = id;
          } else {
            draft.weapons.push({ weaponId: id, mountArc: 'all' });
          }
        }),
      ),
      h(
        'div',
        { className: 'bf-btn-row' },
        h(
          'button',
          {
            className: 'bf-cmd-btn active',
            onClick: () => {
              const res = upsertUnitTemplate(pack, draft);
              if (!res.ok) {
                this.cb.onNotify(res.errors.join('；'));
                return;
              }
              this.cb.onPackMutated(pack);
              this.cb.onNotify(`已儲存單位模板：${draft.classLabel}`);
              this.render();
            },
          },
          '儲存模板設定',
        ),
        h(
          'button',
          {
            className: 'bf-icon-btn',
            onClick: () => {
              const filename = `battle-forge-template-${draft.templateId}.json`;
              this.downloadJson(filename, draft);
              this.cb.onNotify(`已下載模板 JSON：${filename}`);
            },
          },
          '匯出 JSON',
        ),
      ),
    );

    container.append(h('div', { className: 'bf-forge-split' }, sidebar, formCard));
  }

  private renderWeaponsTab(container: HTMLElement, pack: DataPack): void {
    clearChildren(container);
    const weapons = Object.values(pack.weapons);
    const current = pack.weapons[this.editingWeaponId] ?? weapons[0];
    if (!current) return;

    const draft: WeaponSpec = JSON.parse(JSON.stringify(current)) as WeaponSpec;

    const numField = (label: string, val: number, step: number, onChange: (n: number) => void) =>
      h(
        'label',
        { className: 'bf-form-item' },
        h('span', { className: 'bf-field-desc' }, label),
        h('input', {
          className: 'bf-input',
          type: 'number',
          step,
          value: val,
          onChange: (e: Event) => onChange(Number((e.target as HTMLInputElement).value) || 0),
        }),
      );

    const listCard = h(
      'div',
      { className: 'bf-card' },
      h('div', { className: 'bf-card-title' }, '武器圖鑑清單'),
      ...weapons.map((w) =>
        h(
          'button',
          {
            className: `bf-list-btn ${w.id === current.id ? 'active' : ''}`,
            onClick: () => {
              this.editingWeaponId = w.id;
              this.render();
            },
          },
          `${w.name}（${w.era ?? w.kind}）`,
        ),
      ),
      h(
        'button',
        {
          className: 'bf-icon-btn',
          onClick: () => {
            const copy = JSON.parse(JSON.stringify(current)) as WeaponSpec;
            copy.id = uniqueDiyId(current.id, Object.keys(pack.weapons));
            copy.name = `${current.name}（改）`;
            upsertWeaponSpec(pack, copy);
            this.cb.onPackMutated(pack);
            this.editingWeaponId = copy.id;
            this.cb.onNotify(`已新增自訂武器：${copy.name}`);
            this.render();
          },
        },
        '+ 複製為新武器',
      ),
    );

    const detailCard = h(
      'div',
      { className: 'bf-card' },
      h('div', { className: 'bf-card-title' }, `${draft.name}（標準類型：${draft.kind}）`),
      h(
        'div',
        { className: 'bf-form-grid' },
        h(
          'label',
          { className: 'bf-form-item' },
          h('span', { className: 'bf-field-desc' }, '武器名稱'),
          h('input', {
            className: 'bf-input',
            value: draft.name,
            onChange: (e: Event) => (draft.name = (e.target as HTMLInputElement).value),
          }),
        ),
        numField('有效射程（邏輯公尺）', draft.range, 50, (n) => (draft.range = Math.max(20, n))),
        numField('裝填時間（秒）', draft.reloadTime, 0.5, (n) => (draft.reloadTime = Math.max(0.5, n))),
        numField('單發傷害（damage）', draft.damage, 1, (n) => (draft.damage = Math.max(0, n))),
        numField('士氣打擊（cohesionDamage）', draft.cohesionDamage, 1, (n) => (draft.cohesionDamage = Math.max(0, n))),
        numField('衝鋒／心理震撼（shockMorale）', draft.shockMorale ?? 0, 2, (n) => (draft.shockMorale = Math.max(0, n))),
        numField('穿甲力（penetration）', draft.penetration, 2, (n) => (draft.penetration = Math.max(1, n))),
        numField('齊射數量（salvoCount）', draft.salvoCount, 1, (n) => (draft.salvoCount = Math.max(1, Math.round(n)))),
      ),
      h(
        'div',
        { className: 'bf-btn-row' },
        h(
          'button',
          {
            className: 'bf-cmd-btn active',
            onClick: () => {
              const res = upsertWeaponSpec(pack, draft);
              if (!res.ok) {
                this.cb.onNotify(res.errors.join('；'));
                return;
              }
              this.cb.onPackMutated(pack);
              this.cb.onNotify(`已更新武器參數：${draft.name}`);
              this.render();
            },
          },
          '儲存武器參數',
        ),
        h(
          'button',
          {
            className: 'bf-icon-btn',
            onClick: () => {
              const filename = `battle-forge-weapon-${draft.id}.json`;
              this.downloadJson(filename, draft);
              this.cb.onNotify(`已下載武器 JSON：${filename}`);
            },
          },
          '匯出 JSON',
        ),
      ),
    );

    container.append(h('div', { className: 'bf-forge-split' }, listCard, detailCard));
  }
}
