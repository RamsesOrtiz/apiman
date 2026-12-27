import { expect, test } from '../fixtures';

test('should-create-ticket-notify-admin-reply-soft-delete-and-fit-mobile', async ({
  page,
  api,
  config,
  loginPage,
  ticketsDialog,
  workerAdmin,
}) => {
  const stamp = Date.now();
  const userName = `uitk${stamp}`;
  const ticketTitle = `UI Ticket ${stamp}`;

  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
  const created = await api.createUser({
    username: userName,
    displayName: 'Ticket Regular User',
    password: config.regularPassword,
    role: 'user',
  });

  try {
    // Log in as regular user and create a ticket.
    await loginPage.logOut();
    await loginPage.signInAs(userName, config.regularPassword, 'Ticket Regular User');
    await ticketsDialog.open();
    await expect(ticketsDialog.root).toBeVisible();
    await ticketsDialog.titleInput.fill(ticketTitle);
    await ticketsDialog.messageInput.fill('Need help verifying headers.');
    await ticketsDialog.submitButton.click();
    await expect(ticketsDialog.root.getByText('Need help verifying headers.')).toBeVisible();

    // Mobile 360x640 check inside open dialog.
    await page.setViewportSize({ width: 360, height: 640 });
    const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    expect(hasOverflow).toBe(false);
    await page.setViewportSize({ width: 1280, height: 800 });

    await ticketsDialog.closeButton.click();

    // Log in as admin -> unread badge appears over account menu -> open & reply.
    await loginPage.logOut();
    await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
    await expect(ticketsDialog.accountMenuButton).toHaveAccessibleName(/unread ticket notification/i);
    await ticketsDialog.open();
    await ticketsDialog.ticketRow(new RegExp(ticketTitle)).click();
    await ticketsDialog.replyInput.fill('We checked and confirmed the header behavior.');
    await ticketsDialog.sendReplyButton.click();
    await expect(ticketsDialog.root.getByText('We checked and confirmed the header behavior.')).toBeVisible();
    await ticketsDialog.closeButton.click();

    // Log back in as regular user -> unread badge appears -> sees admin name & reply.
    await loginPage.logOut();
    await loginPage.signInAs(userName, config.regularPassword, 'Ticket Regular User');
    await expect(ticketsDialog.accountMenuButton).toHaveAccessibleName(/unread ticket notification/i);
    await ticketsDialog.open();
    await ticketsDialog.ticketRow(new RegExp(ticketTitle)).click();
    await expect(ticketsDialog.root.getByText('We checked and confirmed the header behavior.')).toBeVisible();
    await expect(ticketsDialog.root.getByText(workerAdmin.name).first()).toBeVisible();
    await ticketsDialog.closeButton.click();

    // Admin soft deletes ticket -> stays visible as Deleted (read-only).
    await loginPage.logOut();
    await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
    await ticketsDialog.open();
    await ticketsDialog.ticketRow(new RegExp(ticketTitle)).click();
    await ticketsDialog.deleteButton.click();
    await page.getByRole('alertdialog', { name: 'Soft delete this ticket?' }).getByRole('button', { name: 'Delete ticket' }).click();
    await expect(ticketsDialog.root.getByText('This ticket is deleted and read-only.')).toBeVisible();
    await ticketsDialog.closeButton.click();

    // User no longer sees the soft-deleted ticket.
    await loginPage.logOut();
    await loginPage.signInAs(userName, config.regularPassword, 'Ticket Regular User');
    await ticketsDialog.open();
    await expect(ticketsDialog.ticketRow(new RegExp(ticketTitle))).toHaveCount(0);
    await ticketsDialog.closeButton.click();
  } finally {
    await loginPage.logOut().catch(() => undefined);
    await loginPage.goto();
    await loginPage.signInAs(workerAdmin.username, workerAdmin.password);
    await api.deleteUser(created.id).catch(() => undefined);
  }
});
