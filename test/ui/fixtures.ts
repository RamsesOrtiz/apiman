import { test as base } from '@playwright/test';
import { uiConfig } from './config';
import { ApiHelper } from './helpers/api';
import { ComparePage } from './pages/ComparePage';
import { LoginPage } from './pages/LoginPage';
import { LoadTestPage } from './pages/LoadTestPage';
import { MocksPage } from './pages/MocksPage';
import { RunnerPage } from './pages/RunnerPage';
import { WebTokenPage } from './pages/WebTokenPage';
import { WorkbenchPage } from './pages/WorkbenchPage';
import { ChangePasswordDialog, FeatureAccessDialog, UsersDialog } from './pages/dialogs/AdminDialogs';
import { TicketsDialog } from './pages/dialogs/TicketsDialog';
import {
  CollectionsTransferModal,
  EnvironmentsDialog,
  ExportHistoryModal,
  ImportCurlModal,
} from './pages/dialogs/WorkbenchDialogs';
import { getWorkerAdmin } from './support';

export interface UiFixtures {
  config: typeof uiConfig;
  workerAdmin: { username: string; password: string; name: string };
  api: ApiHelper;
  loginPage: LoginPage;
  workbenchPage: WorkbenchPage;
  runnerPage: RunnerPage;
  loadTestPage: LoadTestPage;
  mocksPage: MocksPage;
  comparePage: ComparePage;
  webTokenPage: WebTokenPage;
  usersDialog: UsersDialog;
  featureAccessDialog: FeatureAccessDialog;
  changePasswordDialog: ChangePasswordDialog;
  ticketsDialog: TicketsDialog;
  environmentsDialog: EnvironmentsDialog;
  exportHistoryModal: ExportHistoryModal;
  importCurlModal: ImportCurlModal;
  collectionsTransferModal: CollectionsTransferModal;
}

export const test = base.extend<UiFixtures>({
  config: async ({}, use) => {
    await use(uiConfig);
  },
  workerAdmin: async ({ page }, use) => {
    await use(await getWorkerAdmin(page));
  },
  api: async ({ page }, use) => {
    await use(new ApiHelper(page));
  },
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
  workbenchPage: async ({ page }, use) => {
    await use(new WorkbenchPage(page));
  },
  runnerPage: async ({ page }, use) => {
    await use(new RunnerPage(page));
  },
  loadTestPage: async ({ page }, use) => {
    await use(new LoadTestPage(page));
  },
  mocksPage: async ({ page }, use) => {
    await use(new MocksPage(page));
  },
  comparePage: async ({ page }, use) => {
    await use(new ComparePage(page));
  },
  webTokenPage: async ({ page }, use) => {
    await use(new WebTokenPage(page));
  },
  usersDialog: async ({ page }, use) => {
    await use(new UsersDialog(page));
  },
  featureAccessDialog: async ({ page }, use) => {
    await use(new FeatureAccessDialog(page));
  },
  changePasswordDialog: async ({ page }, use) => {
    await use(new ChangePasswordDialog(page));
  },
  ticketsDialog: async ({ page }, use) => {
    await use(new TicketsDialog(page));
  },
  environmentsDialog: async ({ page }, use) => {
    await use(new EnvironmentsDialog(page));
  },
  exportHistoryModal: async ({ page }, use) => {
    await use(new ExportHistoryModal(page));
  },
  importCurlModal: async ({ page }, use) => {
    await use(new ImportCurlModal(page));
  },
  collectionsTransferModal: async ({ page }, use) => {
    await use(new CollectionsTransferModal(page));
  },
});

export { expect } from '@playwright/test';
