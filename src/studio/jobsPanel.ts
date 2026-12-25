import { clearChildren, h } from '../ui/dom';

export type StudioJobStatus = 'running' | 'ok' | 'warn' | 'err';

export interface StudioJobRecord {
  id: number;
  title: string;
  status: StudioJobStatus;
  detail: string;
  startedAt: number;
  finishedAt?: number;
}

export interface RunningJobHandle {
  update: (detail: string) => void;
  finish: (status: Exclude<StudioJobStatus, 'running'>, detail: string) => void;
}

/** 180-second baseline watchdog threshold per user operational rule. */
export const STUDIO_WATCHDOG_SECONDS = 180;

export class StudioJobsPanel {
  private seq = 1;
  private jobs: StudioJobRecord[] = [];
  private actionsBox: HTMLElement;
  private listBox: HTMLElement;
  private actionsExpanded = false;
  private actionButtons: HTMLElement[] = [];
  private tickTimer: number | null = null;

  constructor(container: HTMLElement) {
    this.actionsBox = h('div', { className: 'card', style: { padding: '8px 10px' } });
    this.listBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });

    container.append(
      h(
        'div',
        { className: 'card', style: { flex: '1 1 auto', minHeight: '0', display: 'flex', flexDirection: 'column', gap: '8px' } },
        h(
          'div',
          { className: 'job-head' },
          h('strong', null, '任務與 AI 執行佇列'),
          h('span', { className: 'chip chip-accent', title: '長時任務每 180 秒巡檢心跳' }, `Timer ${STUDIO_WATCHDOG_SECONDS}s`),
        ),
        h('div', { style: { flex: '1 1 auto', overflowY: 'auto', minHeight: '140px' } }, this.listBox),
      ),
      this.actionsBox,
    );
    this.renderJobs();
  }

  public setActions(buttons: HTMLElement[]): void {
    this.actionButtons = buttons;
    this.renderActions();
  }

  private renderActions(): void {
    clearChildren(this.actionsBox);
    const toggleBtn = h(
      'button',
      {
        className: 'btn btn-ghost btn-sm',
        style: { width: '100%', justifyContent: 'space-between', padding: '4px 6px' },
        onClick: () => {
          this.actionsExpanded = !this.actionsExpanded;
          this.renderActions();
        },
      },
      h('strong', { style: { fontSize: '12.5px' } }, `${this.actionsExpanded ? '▾' : '▸'} 快捷驗證與發布（${this.actionButtons.length}）`),
      h('span', { style: { fontSize: '11px', color: 'var(--fg-muted)' } }, this.actionsExpanded ? '收合' : '展開'),
    );
    this.actionsBox.append(toggleBtn);
    if (this.actionsExpanded) {
      this.actionsBox.append(
        h(
          'div',
          { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px', marginTop: '8px' } },
          ...this.actionButtons,
        ),
      );
    }
  }

  private ensureTicker(): void {
    const hasRunning = this.jobs.some((j) => j.status === 'running');
    if (hasRunning && this.tickTimer === null && typeof window !== 'undefined') {
      this.tickTimer = window.setInterval(() => {
        if (!this.jobs.some((j) => j.status === 'running')) {
          if (this.tickTimer !== null) {
            window.clearInterval(this.tickTimer);
            this.tickTimer = null;
          }
          return;
        }
        this.renderJobs();
      }, 1000);
    } else if (!hasRunning && this.tickTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.tickTimer);
      this.tickTimer = null;
    }
  }

  public start(title: string, detail: string): RunningJobHandle {
    const rec = this.record(title, 'running', detail);
    this.ensureTicker();
    return {
      update: (nextDetail: string) => {
        rec.detail = nextDetail;
        this.renderJobs();
      },
      finish: (status, finalDetail) => {
        rec.status = status;
        rec.detail = finalDetail;
        rec.finishedAt = Date.now();
        this.ensureTicker();
        this.renderJobs();
      },
    };
  }

  public record(title: string, status: StudioJobStatus, detail: string): StudioJobRecord {
    const now = Date.now();
    const rec: StudioJobRecord = {
      id: this.seq++,
      title,
      status,
      detail,
      startedAt: now,
      finishedAt: status === 'running' ? undefined : now,
    };
    this.jobs.unshift(rec);
    if (this.jobs.length > 20) this.jobs.pop();
    this.ensureTicker();
    this.renderJobs();
    return rec;
  }

  private renderJobs(): void {
    clearChildren(this.listBox);
    if (this.jobs.length === 0) {
      this.listBox.appendChild(
        h('div', { style: { fontSize: '12px', color: 'var(--fg-muted)' } }, '尚無執行紀錄。可從上方按鈕執行資料驗證、平衡快測或匯出打包。'),
      );
      return;
    }

    for (const job of this.jobs) {
      const chipCls =
        job.status === 'ok'
          ? 'chip chip-ok'
          : job.status === 'warn'
            ? 'chip chip-warn'
            : job.status === 'err'
              ? 'chip chip-err'
              : 'chip chip-accent';
      const statusText =
        job.status === 'ok'
          ? '通過'
          : job.status === 'warn'
            ? '警告'
            : job.status === 'err'
              ? '失敗'
              : '執行中';
      const elapsedSec = Math.max(0, ((job.finishedAt ?? Date.now()) - job.startedAt) / 1000);

      this.listBox.appendChild(
        h(
          'div',
          { className: 'job-item' },
          h(
            'div',
            { className: 'job-head' },
            h('strong', null, job.title),
            h('span', { className: chipCls }, `${statusText} · ${elapsedSec.toFixed(1)}s`),
          ),
          h('div', { style: { color: 'var(--fg-muted)' } }, job.detail),
        ),
      );
    }
  }
}
