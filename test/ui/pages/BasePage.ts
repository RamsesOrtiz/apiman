import type { Locator, Page } from '@playwright/test';

/** Shared shell interactions: top navigation tabs, account menu, and dialogs. */
export class BasePage {
  constructor(protected readonly page: Page) {}

  get workspaceNav(): Locator {
    return this.page.getByRole('navigation', { name: 'Workspace view' });
  }

  get accountMenuButton(): Locator {
    return this.page.getByRole('button', { name: /Account menu for/i });
  }

  get sidebarToggleButton(): Locator {
    return this.page.getByRole('button', { name: /Hide request sidebar|Show request sidebar/i });
  }

  tabButton(label: 'Workbench' | 'Runner' | 'Load Test' | 'Monitors' | 'SOAP / XML' | 'API Mock' | 'Compare' | 'Web Token'): Locator {
    return this.workspaceNav.getByRole('button', { name: label, exact: true });
  }

  async openView(label: 'Workbench' | 'Runner' | 'Load Test' | 'Monitors' | 'SOAP / XML' | 'API Mock' | 'Compare' | 'Web Token'): Promise<void> {
    await this.tabButton(label).click();
  }

  async openAccountMenu(): Promise<void> {
    await this.accountMenuButton.click();
  }

  async openMenuItem(name: string | RegExp): Promise<void> {
    await this.openAccountMenu();
    await this.page.getByRole('menuitem', { name }).click();
  }

  async logOut(): Promise<void> {
    await this.openMenuItem('Log out');
  }

  dialog(name: string | RegExp): Locator {
    return this.page.getByRole('dialog', { name });
  }

  alertDialog(name: string | RegExp): Locator {
    return this.page.getByRole('alertdialog', { name });
  }

  async pressEscape(): Promise<void> {
    await this.page.keyboard.press('Escape');
  }
}
