import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

/** Page object for the v7 Load Test view. */
export class LoadTestPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get envSelect(): Locator {
    return this.page.getByLabel('Load Test environment');
  }

  get vusInput(): Locator {
    return this.page.getByLabel('Virtual users');
  }

  get durationInput(): Locator {
    return this.page.getByLabel('Duration (seconds)');
  }

  get delayInput(): Locator {
    return this.page.getByLabel('Think delay (ms)');
  }

  get refreshButton(): Locator {
    return this.page.getByRole('button', { name: 'Refresh' });
  }

  get startButton(): Locator {
    return this.page.getByRole('button', { name: 'Start', exact: true });
  }

  get stopButton(): Locator {
    return this.page.getByRole('button', { name: 'Stop', exact: true });
  }

  get resetButton(): Locator {
    return this.page.getByRole('button', { name: 'Reset', exact: true });
  }

  get telemetryRegion(): Locator {
    return this.page.getByRole('region', { name: 'Load Test telemetry' });
  }

  requestCheckbox(name: string): Locator {
    return this.page.getByRole('checkbox', { name: `Select request ${name}` });
  }
}
