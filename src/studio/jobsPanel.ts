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

/** 180-second baseline watchdog threshold per user operational rule. */
export const STUDIO_WATCHDOG_SECONDS = 180;

export class StudioJobsPanel {
  private seq = 1;
  private jobs: StudioJobRecord[] = [];
  private actionsBox: HTMLElement;
  private listBox: HTMLElement;

  constructor(container: HTMLElement) {
    this.actionsBox = h('div', { className: 'card' });
    this.listBox = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } });

    container.append(
      this.actionsBox,
      h(
        'div',
        { className: 'card' },
        h(
          'div',
          { className: 'job-head' },
          h('strong', null, '任務與檢測佇列'),
          h('span', { className: 'chip chip-accent', title: '長時任務每 180 秒巡檢心跳' }, `Timer ${STUDIO_WATCHDOG_SECONDS}s`),
        ),
        this.listBox,
      ),
    );
    this.renderJobs();
  }

  public setActions(buttons: HTMLElement[]): void {
    clearChildren(this.actionsBox);
    this.actionsBox.append(
      h('strong', null, '快捷驗證與發布'),
      h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } }, ...buttons),
    );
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
    if (this.jobs.length > 15) this.jobs.pop();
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
