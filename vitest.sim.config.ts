import { defineConfig, mergeConfig } from 'vite';
import base from './vite.config.ts';

/** Long-running balance simulations: `npm run sim:rtk194`. */
export default mergeConfig(
  base,
  defineConfig({ test: { include: ['tests/sim/**/*.sim.ts'], testTimeout: 900_000 } } as never),
);
