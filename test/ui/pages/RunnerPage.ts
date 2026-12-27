import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

/** Page object for the v5 Runner view. */
export class RunnerPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get envSelect(): Locator {
    return this.page.getByLabel('Runner environment');
  }

  get stopOnErrorCheckbox(): Locator {
    return this.page.getByRole('checkbox', { name: 'Stop on first error' });
  }

  get iterationsInput(): Locator {
    return this.page.getByLabel('Runner iterations');
  }

  get delayInput(): Locator {
    return this.page.getByLabel('Runner base delay (ms)');
  }

  get refreshButton(): Locator {
    return this.page.getByRole('button', { name: 'Refresh' });
  }

  get runButton(): Locator {
    return this.page.getByRole('button', { name: 'Run', exact: true });
  }

  get cancelButton(): Locator {
    return this.page.getByRole('button', { name: 'Cancel', exact: true });
  }

  get resetButton(): Locator {
    return this.page.getByRole('button', { name: 'Reset', exact: true });
  }

  get exportJsonButton(): Locator {
    return this.page.getByRole('button', { name: 'Export JSON' });
  }

  get exportDialog(): Locator {
    return this.dialog('Export Runner JSON');
  }

  get resultsRegion(): Locator {
    return this.page.getByRole('region', { name: 'Runner results' });
  }

  collectionCheckbox(name: string): Locator {
    return this.page.getByRole('checkbox', { name: `Select collection ${name}` });
  }

  requestCheckbox(name: string): Locator {
    return this.page.getByRole('checkbox', { name: `Select request ${name}` });
  }

  duplicateQueueButton(name: string): Locator {
    return this.page.getByRole('button', { name: `Duplicate ${name} in queue` });
  }

  resultRowButton(name: string | RegExp): Locator {
    return this.resultsRegion.getByRole('button', { name }).first();
  }
}
