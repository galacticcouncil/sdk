import { Papi } from '../api';

import { SolverRoutingEntry } from './routing';

export class IceClient extends Papi {
  async getSolverRouting(): Promise<SolverRoutingEntry[]> {
    const query = this.api.query.ICE.SolverRouting;
    return query.getEntries({ at: this.at });
  }

  async getMaxIntentDuration(): Promise<bigint> {
    const query = this.api.constants.Intent.MaxAllowedIntentDuration;
    return query();
  }

  async getTimestamp(): Promise<bigint> {
    const query = this.api.query.Timestamp.Now;
    return query.getValue({ at: 'best' });
  }
}
