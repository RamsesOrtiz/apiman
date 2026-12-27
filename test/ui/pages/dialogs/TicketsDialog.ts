import type { Locator, Page } from '@playwright/test';
import { BasePage } from '../BasePage';

/** Page object for the v7 Support Tickets dialog. */
export class TicketsDialog extends BasePage {
  constructor(page: Page) {
    super(page);
  }

  get root(): Locator {
    return this.dialog('Support Tickets');
  }

  async open(): Promise<void> {
    await this.openMenuItem(/Tickets/);
  }

  get newTicketButton(): Locator {
    return this.root.getByRole('button', { name: 'New Ticket' });
  }

  get titleInput(): Locator {
    return this.root.getByLabel('Title');
  }

  get messageInput(): Locator {
    return this.root.getByLabel(/Message/);
  }

  get submitButton(): Locator {
    return this.root.getByRole('button', { name: 'Submit Ticket' });
  }

  get replyInput(): Locator {
    return this.root.getByLabel('Reply message');
  }

  get sendReplyButton(): Locator {
    return this.root.getByRole('button', { name: 'Send', exact: true });
  }

  get deleteButton(): Locator {
    return this.root.getByRole('button', { name: 'Delete', exact: true });
  }

  get closeButton(): Locator {
    return this.root.getByRole('button', { name: 'Close support tickets' });
  }

  ticketRow(title: string | RegExp): Locator {
    return this.root.getByRole('complementary', { name: 'Ticket list' }).getByRole('button', { name: title });
  }
}
