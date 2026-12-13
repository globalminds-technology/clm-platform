import { type HttpClient } from '../http';

export interface SchedulerExecutionStats {
  lastRunAt: string;
  nextRunInSeconds: number;
  autoRenewedCerts: number;
  offlineGateways: number;
  criticalAlertsSent: number;
  isEngineActive: boolean;
}

export interface TestAlertResult {
  message: string;
  email: { sent: boolean; recipients: string[]; detail: string };
  chat: { sent: boolean; kind: 'SLACK' | 'TEAMS' | null; detail: string };
}

export class SchedulerEndpoint {
  constructor(private http: HttpClient) {}

  getStatus(): Promise<SchedulerExecutionStats> {
    return this.http.get<SchedulerExecutionStats>('lifecycle-scheduler/status');
  }

  evaluateNow(): Promise<SchedulerExecutionStats> {
    return this.http.post<SchedulerExecutionStats>('lifecycle-scheduler/evaluate-now', {});
  }

  /** Sends a test through the alert settings; pass the form values to test before saving. */
  sendTestAlert(form: { recipientEmail?: string; webhookUrl?: string } = {}): Promise<TestAlertResult> {
    return this.http.post<TestAlertResult>('lifecycle-scheduler/send-test-alert', form);
  }
}


