import { expect, test } from '../fixtures';

test('should-render-docs-tab-last-style-export-duplicate-delete-without-import-and-fit-mobile', async ({
  page,
  loginPage,
  workbenchPage,
  workerAdmin,
}) => {
  await loginPage.goto();
  await loginPage.signInAs(workerAdmin.username, workerAdmin.password);

  // Docs tab must appear last in the workspace navigation.
  const navButtons = page.getByRole('navigation', { name: 'Workspace view' }).getByRole('button');
  const count = await navButtons.count();
  await expect(navButtons.nth(count - 1)).toHaveText(/Docs/);

  await workbenchPage.openView('Docs');
  await expect(page.getByRole('button', { name: /import/i })).toHaveCount(0);

  // Create doc with independent per-block alignment, formatting, and tags.
  await page.getByLabel('Document title').fill('Service Runbook');
  const bodyInput = page.getByLabel('Document body');
  await bodyInput.fill('# Centered Title\n**Check health** before deploy.\n- [x] Verify DNS');
  // Select only the first line ("# Centered Title") and center it.
  await bodyInput.evaluate((el: HTMLTextAreaElement) => {
    el.focus();
    el.setSelectionRange(0, '# Centered Title'.length);
  });
  await page.getByRole('button', { name: 'Align center' }).click();
  // Clicking Bold right after Center must wrap ONLY the inner text (not the :::center fences).
  await page.getByRole('button', { name: 'Bold' }).click();
  // Clicking Align center again must NOT nest a second :::center block.
  await page.getByRole('button', { name: 'Align center' }).click();
  const afterCenterBold = await bodyInput.inputValue();
  expect(afterCenterBold).toContain(':::center\n**# Centered Title**\n:::');
  expect(afterCenterBold).not.toContain('**:::center');
  // Select the body line and justify + shrink it independently.
  await bodyInput.evaluate((el: HTMLTextAreaElement) => {
    const target = '**Check health** before deploy.';
    const idx = el.value.indexOf(target);
    el.focus();
    el.setSelectionRange(idx, idx + target.length);
  });
  await page.getByRole('button', { name: 'Justify' }).click();
  await page.getByLabel('Letter size').selectOption('sm');

  // Re-select the title line and enlarge it to XL independently.
  await bodyInput.evaluate((el: HTMLTextAreaElement) => {
    const target = '**# Centered Title**';
    const idx = el.value.indexOf(target);
    el.focus();
    el.setSelectionRange(idx, idx + target.length);
  });
  await page.getByLabel('Letter size').selectOption('xl');

  await page.getByRole('button', { name: 'Text color Emerald' }).click();
  await page.getByLabel('New tag').fill('ops');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('status')).toContainText('Document created.');

  // Update button disabled while clean.
  await expect(page.getByRole('button', { name: 'Update', exact: true })).toBeDisabled();

  // Preview mode shows independent center/XL title + justify/small body, bold text & checklist.
  await page.getByRole('button', { name: 'preview', exact: true }).click();
  const preview = page.getByLabel('Document preview');
  await expect(preview.locator('.text-center')).toContainText('Centered Title');
  await expect(preview.locator('.text-center .text-xl')).toContainText('Centered Title');
  await expect(preview.locator('.text-justify')).toContainText('Check health before deploy.');
  await expect(preview.locator('.text-justify .text-xs')).toContainText('Check health before deploy.');
  await expect(preview.locator('.text-justify strong')).toContainText('Check health');
  await expect(preview.getByRole('checkbox')).toBeChecked();
  await expect(preview).toHaveClass(/text-emerald-300/);

  // Print sheet contains body text ONLY (no doc title or tags).
  const printSheet = page.locator('#apiman-doc-print-sheet');
  await expect(printSheet).toContainText('Centered Title');
  await expect(printSheet).not.toContainText('Service Runbook');
  await expect(printSheet).not.toContainText('#ops');

  // Export menu lists .txt, .md, PDF, Copy text (no import).
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const exportMenu = page.getByRole('menu', { name: 'Export document' });
  await expect(exportMenu.getByRole('menuitem', { name: 'Download .txt' })).toBeVisible();
  await expect(exportMenu.getByRole('menuitem', { name: 'Download .md' })).toBeVisible();
  await expect(exportMenu.getByRole('menuitem', { name: 'Export PDF' })).toBeVisible();
  await expect(exportMenu.getByRole('menuitem', { name: 'Copy text' })).toBeVisible();
  await page.keyboard.press('Escape');

  // Duplicate doc.
  await page.getByRole('button', { name: 'Duplicate current document' }).click();
  await expect(page.getByRole('status')).toContainText('Document duplicated.');
  await expect(page.getByLabel('Document title')).toHaveValue('Service Runbook (copy)');

  // Mobile 360x640 fit check.
  await page.setViewportSize({ width: 360, height: 640 });
  const hasOverflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(hasOverflow).toBe(false);
  await page.setViewportSize({ width: 1280, height: 800 });

  // Delete duplicate via ConfirmModal.
  await page.getByRole('button', { name: 'Delete current document' }).click();
  await page.getByRole('alertdialog', { name: 'Delete document?' }).getByRole('button', { name: 'Delete document' }).click();
  await expect(page.getByRole('status')).toContainText('Document deleted.');
});
