/** Battery of the computer, and how much the app must save because of it. */
import { powerMonitor } from 'electron';
import { readPower, savingFor, type PowerState, type Saving } from '../core/power.js';
import type { Settings } from '../core/model.js';

export class Energy {
  power: PowerState = { onBattery: false, level: null };
  saving: Saving = 'normal';
  /** Last answer of the browser about the battery. */
  #battery: { charging: boolean; level: number } | null = null;

  constructor(private readonly settings: () => Settings, private readonly onChange: () => void) {
    // Linux gives no such warning: there the timer of the desk is enough.
    if (process.platform !== 'linux') {
      powerMonitor.on('on-ac', () => this.update());
      powerMonitor.on('on-battery', () => this.update());
    }
  }

  /** Reads the power state again and applies what changes. */
  update(): void {
    const power = readPower(process.platform, powerMonitor.isOnBatteryPower(), this.#battery);
    const saving = savingFor(this.settings().power, power, this.saving);
    const changed = saving !== this.saving || power.level !== this.power.level || power.onBattery !== this.power.onBattery;
    this.power = power;
    this.saving = saving;
    if (changed) this.onChange();
  }

  /** The interface tells the charge, because only the browser knows it. */
  report(charging: unknown, level: unknown): void {
    if (typeof charging !== 'boolean' || typeof level !== 'number') return;
    this.#battery = { charging, level };
    this.update();
  }
}
