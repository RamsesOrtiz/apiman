import type { Locator, Page } from '@playwright/test';

export class UsersDialog {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole('dialog', { name: 'Users' });
  }

  get filterButton(): Locator {
    return this.root.getByRole('button', { name: 'Filter' });
  }

  get filterInput(): Locator {
    return this.root.getByRole('searchbox', { name: 'Filter users' });
  }

  userRow(username: string): Locator {
    return this.root.locator('li', { hasText: username });
  }

  async openFilter(query: string): Promise<void> {
    if ((await this.filterButton.getAttribute('aria-expanded')) !== 'true') {
      await this.filterButton.click();
    }
    await this.filterInput.fill(query);
  }

  async resetPassword(username: string, newPassword: string): Promise<void> {
    const row = this.userRow(username);
    await row.getByRole('button', { name: 'Reset password' }).click();
    await row.getByLabel(`New password for ${username}`).fill(newPassword);
    await row.getByRole('button', { name: 'Reset', exact: true }).click();
  }
}

export class FeatureAccessDialog {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole('dialog', { name: 'Feature Access' });
  }

  get filterButton(): Locator {
    return this.root.getByRole('button', { name: 'Filter' });
  }

  get filterInput(): Locator {
    return this.root.getByRole('searchbox', { name: 'Filter users in feature access' });
  }

  get userSelect(): Locator {
    return this.root.getByLabel('Select user');
  }

  userSection(username: string): Locator {
    return this.root.getByRole('region', { name: `Feature access for ${username}` });
  }

  featureCheckbox(username: string, featureLabel: string): Locator {
    return this.userSection(username).getByRole('checkbox', { name: `${featureLabel} access for ${username}` });
  }

  get doneButton(): Locator {
    return this.root.getByRole('button', { name: 'Done' });
  }

  async openFilter(query: string): Promise<void> {
    if ((await this.filterButton.getAttribute('aria-expanded')) !== 'true') {
      await this.filterButton.click();
    }
    await this.filterInput.fill(query);
  }
}

export class ChangePasswordDialog {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole('dialog', { name: 'Change password' });
  }

  get currentPasswordInput(): Locator {
    return this.root.getByLabel('Current password');
  }

  get newPasswordInput(): Locator {
    return this.root.getByLabel('New password', { exact: true });
  }

  get confirmPasswordInput(): Locator {
    return this.root.getByLabel('Confirm new password');
  }

  get updateButton(): Locator {
    return this.root.getByRole('button', { name: 'Update password' });
  }

  async submit(currentPassword: string, newPassword: string, confirmPassword = newPassword): Promise<void> {
    await this.currentPasswordInput.fill(currentPassword);
    await this.newPasswordInput.fill(newPassword);
    await this.confirmPasswordInput.fill(confirmPassword);
    await this.updateButton.click();
  }
}
