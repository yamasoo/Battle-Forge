import { createFieldBattle } from '@battle-forge/rtk-rules';
import { type FieldView, mountFieldView } from '../fieldview/view.ts';
import { LAB_DATA, LAB_SCENARIOS } from './scenarios.ts';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const picker = $<HTMLSelectElement>('#scenario');
const root = $<HTMLDivElement>('#battle');
let scenarioIndex = 0;
let view: FieldView;

function restart() {
  view?.destroy();
  view = mountFieldView(root, {
    battle: createFieldBattle(LAB_SCENARIOS[scenarioIndex], LAB_DATA),
    human: 'player',
    sideNames: { player: '我軍', enemy: '敵軍' },
    hideStatus: true,
    extraButtons: [{ id: 'restart', label: '重新開始', onClick: restart }],
    onStatus: (status, hud) => {
      $('#status').textContent = status;
      $('#hud').textContent = hud;
    },
  });
}

picker.innerHTML = LAB_SCENARIOS.map((sc, i) => `<option value="${i}">${sc.name}</option>`).join('');
picker.addEventListener('change', () => {
  scenarioIndex = Number(picker.value);
  restart();
});
restart();

// Dev-only handle for browser tests; stripped from production builds.
if (import.meta.env.DEV) {
  (window as unknown as { __hexlab: unknown }).__hexlab = {
    get battle() {
      return view.battle;
    },
    openDuel: (a: never, b: never) => view.openDuel(a, b),
    draw: () => view.draw(),
  };
}
