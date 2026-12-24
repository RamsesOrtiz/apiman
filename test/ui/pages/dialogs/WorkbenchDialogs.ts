import type { Locator, Page } from '@playwright/test';

export class EnvironmentsDialog {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole('dialog', { name: 'Environments' });
  }

  get newNameInput(): Locator {
    return this.root.getByPlaceholder('New environment');
  }

  get createButton(): Locator {
    return this.root.getByRole('button', { name: 'Create environment' });
  }

  get setActiveButton(): Locator {
    return this.root.getByRole('button', { name: 'Set active' });
  }

  get addVariableButton(): Locator {
    return this.root.getByRole('button', { name: 'Add variable' });
  }

  get saveVariablesButton(): Locator {
    return this.root.getByRole('button', { name: 'Save variables' });
  }

  duplicateButton(name: string): Locator {
    return this.root.getByRole('button', { name: `Duplicate environment ${name}`, exact: true });
  }

  deleteButton(name: string): Locator {
    return this.root.getByRole('button', { name: `Delete environment ${name}`, exact: true });
  }

  async create(name: string): Promise<void> {
    await this.newNameInput.fill(name);
    await this.createButton.click();
  }
}

export class ExportHistoryModal {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole('dialog', { name: 'Export history' });
  }

  get redactCheckbox(): Locator {
    return this.root.getByRole('checkbox', { name: /Redact sensitive headers/i });
  }

  get exportButton(): Locator {
    return this.root.getByRole('button', { name: 'Export', exact: true });
  }
}

export class ImportCurlModal {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole('dialog', { name: 'Import cURL' });
  }

  get commandInput(): Locator {
    return this.root.getByLabel(/Paste a cURL command/i);
  }

  get importButton(): Locator {
    return this.root.getByRole('button', { name: 'Import', exact: true });
  }
}

export class CollectionsTransferModal {
  constructor(private readonly page: Page) {}

  get root(): Locator {
    return this.page.getByRole('dialog', { name: 'Export / Import collections' });
  }

  get redactCheckbox(): Locator {
    return this.root.getByRole('checkbox', { name: /Redact auth credentials/i });
  }

  get exportButton(): Locator {
    return this.root.getByRole('button', { name: 'Export collections JSON' });
  }

  get fileInput(): Locator {
    return this.root.locator('input[type="file"]');
  }
}
