import type { AppConfig } from '../../config.js';

export function outcomePrerequisites(config: AppConfig): boolean {
  return config.assignmentWindow?.enabled === true
    && config.latenessAlerts?.enabled === true;
}
