import type { Locator, Page } from '@playwright/test';
import { BasePage } from './BasePage';

/** Page object for the primary API Workbench view (request builder, response pane, History/Saved sidebar). */
export class WorkbenchPage extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  // Request bar
  get methodSelect(): Locator {
    return this.page.getByLabel('HTTP method');
  }

  get urlInput(): Locator {
    return this.page.getByRole('textbox', { name: 'Request URL' });
  }

  get sendButton(): Locator {
    return this.page.getByRole('button', { name: /Send/i });
  }

  get cancelButton(): Locator {
    return this.page.getByRole('button', { name: 'Cancel', exact: true });
  }

  get newRequestButton(): Locator {
    return this.page.getByRole('button', { name: /New/i });
  }

  get saveButton(): Locator {
    return this.page.getByRole('button', { name: 'Save', exact: true });
  }

  get updateButton(): Locator {
    return this.page.getByRole('button', { name: 'Update' });
  }

  get privateNetworkSwitch(): Locator {
    return this.page.getByRole('switch', { name: /Private/i });
  }

  get activeEnvSelect(): Locator {
    return this.page.getByLabel('Active environment');
  }

  get manageEnvironmentsButton(): Locator {
    return this.page.getByRole('button', { name: 'Manage environments' });
  }

  get importCurlButton(): Locator {
    return this.page.getByRole('button', { name: 'Import cURL' });
  }

  // Request tabs & body editor
  requestTab(name: 'Params' | 'Auth' | 'Headers' | 'Body'): Locator {
    return this.page.getByRole('tab', { name });
  }

  get bodyEditor(): Locator {
    return this.page.getByRole('tabpanel', { name: 'Body' }).locator('.cm-content');
  }

  get bodyFindButton(): Locator {
    return this.page.getByRole('button', { name: 'Find in request body' });
  }

  get bodyReplaceButton(): Locator {
    return this.page.getByRole('button', { name: 'Replace in request body' });
  }

  get bodyWrapButton(): Locator {
    return this.page.getByRole('region', { name: 'Request editor' }).getByRole('button', { name: 'Wrap' });
  }

  get bodySearchPanel(): Locator {
    return this.page.getByRole('region', { name: 'Request editor' }).locator('.cm-panel.cm-search');
  }

  // Response pane
  get responseRegion(): Locator {
    return this.page.getByRole('region', { name: 'Response' });
  }

  get responseFindButton(): Locator {
    return this.page.getByRole('button', { name: 'Find in response body' });
  }

  get responseSearchPanel(): Locator {
    return this.responseRegion.locator('.cm-panel.cm-search');
  }

  get responseRawButton(): Locator {
    return this.page.getByRole('button', { name: 'Show raw response' });
  }

  get responsePrettyButton(): Locator {
    return this.page.getByRole('button', { name: 'Show pretty response' });
  }

  get responseDownloadButton(): Locator {
    return this.page.getByRole('button', { name: 'Download response body' });
  }

  get responseCompareButton(): Locator {
    return this.page.getByRole('button', { name: 'Compare response body' });
  }

  // Sidebar
  get historyTab(): Locator {
    return this.page.getByRole('tab', { name: 'History' });
  }

  get savedTab(): Locator {
    return this.page.getByRole('tab', { name: 'Saved' });
  }

  get exportHistoryButton(): Locator {
    return this.page.getByRole('button', { name: 'Export history' });
  }

  get clearHistoryButton(): Locator {
    return this.page.getByRole('button', { name: 'Clear history' });
  }

  get addCollectionButton(): Locator {
    return this.page.getByRole('button', { name: 'Add collection' });
  }

  get filterSavedInput(): Locator {
    return this.page.getByRole('searchbox', { name: 'Filter saved requests' });
  }

  async sendUrl(url: string, opts: { allowPrivate?: boolean } = {}): Promise<void> {
    await this.urlInput.fill(url);
    if (opts.allowPrivate) {
      const checked = await this.privateNetworkSwitch.isChecked();
      if (!checked) await this.privateNetworkSwitch.click();
    }
    await this.sendButton.click();
  }

  async setBody(text: string): Promise<void> {
    await this.requestTab('Body').click();
    await this.bodyEditor.click();
    await this.page.keyboard.insertText(text);
  }
}
