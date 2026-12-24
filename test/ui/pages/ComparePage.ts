import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

/** Page object for the JSON/TXT Compare view. */
export class ComparePage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get leftRegion(): Locator {
    return this.page.getByRole('region', { name: 'Reference (Left)' });
  }

  get rightRegion(): Locator {
    return this.page.getByRole('region', { name: 'Compared (Right)' });
  }

  get leftFindButton(): Locator {
    return this.page.getByRole('button', { name: 'Find in Reference (Left)' });
  }

  get leftReplaceButton(): Locator {
    return this.page.getByRole('button', { name: 'Replace in Reference (Left)' });
  }

  get compareButton(): Locator {
    return this.page.getByRole('button', { name: 'Compare', exact: true }).last();
  }

  get clearBothButton(): Locator {
    return this.page.getByRole('button', { name: 'Clear both' });
  }
}
