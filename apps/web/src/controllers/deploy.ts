import { api } from '../lib/api';
import type { DeployStatus } from '../types';

export const DEPLOY_ACTIVE_STATES = new Set(['queued', 'running', 'restarting']);

export function fetchDeployStatus() {
  return api.get<DeployStatus>('/api/admin/deploy');
}

export function startDeploy() {
  return api.post<DeployStatus>('/api/admin/deploy');
}
