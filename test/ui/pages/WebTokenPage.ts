import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

/** Page object for the local Web Token (JWT Decoder) view. */
export class WebTokenPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get tokenInput(): Locator {
    return this.page.getByRole('textbox', { name: 'JWT token' });
  }

  get findPayloadButton(): Locator {
    return this.page.getByRole('button', { name: 'Find in decoded payload' });
  }

  get clearButton(): Locator {
    return this.page.getByRole('button', { name: 'Clear', exact: true });
  }
}
