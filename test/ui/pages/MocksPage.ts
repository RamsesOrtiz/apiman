import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

/** Page object for the v6 API Mock view. */
export class MocksPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get newButton(): Locator {
    return this.page.getByRole('region', { name: 'Mock list' }).getByRole('button', { name: 'New' });
  }

  get nameInput(): Locator {
    return this.page.getByRole('textbox', { name: 'Mock name' });
  }

  get methodSelect(): Locator {
    return this.page.getByLabel('Method');
  }

  get statusInput(): Locator {
    return this.page.getByRole('spinbutton', { name: 'Status' });
  }

  get createButton(): Locator {
    return this.page.getByRole('button', { name: 'Create Mock' });
  }

  get updateButton(): Locator {
    return this.page.getByRole('button', { name: 'Update Mock' });
  }

  get testInWorkbenchButton(): Locator {
    return this.page.getByRole('button', { name: 'Test in Workbench' });
  }

  get bodyEditor(): Locator {
    return this.page.getByRole('region', { name: 'Mock editor' }).locator('.cm-content');
  }

  deleteButton(method: string, name: string): Locator {
    return this.page.getByRole('button', { name: `Delete mock ${method} ${name}`, exact: true });
  }
}
