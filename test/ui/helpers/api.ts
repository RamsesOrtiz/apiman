import { expect, type Page } from '@playwright/test';
import { uiConfig } from '../config';

export interface SeededUser {
  id: string;
  username: string;
  password: string;
  displayName: string;
}

/** Direct API setup/teardown helper using the current Playwright browser context's `request`. */
export class ApiHelper {
  constructor(private readonly page: Page) {}

  private get headers() {
    return uiConfig.uiHeaders;
  }

  async createUser(options: {
    username: string;
    displayName?: string;
    password?: string;
    role?: 'admin' | 'user';
    disabled?: boolean;
  }): Promise<SeededUser> {
    const password = options.password ?? uiConfig.regularPassword;
    const displayName = options.displayName ?? options.username;
    const login = await this.page.request.post('/api/auth/session', {
      headers: this.headers,
      data: { username: uiConfig.admin.username, password: uiConfig.admin.password },
    });
    expect(login.status(), `admin login failed: ${await login.text()}`).toBe(200);

    const created = await this.page.request.post('/api/admin/users', {
      headers: this.headers,
      data: { username: options.username, email: options.username + '@example.com', displayName, password, role: options.role ?? 'user' },
    });
    expect(created.status()).toBe(201);
    const user = (await created.json()) as { id: string };

    if (options.disabled) {
      const updated = await this.page.request.patch(`/api/admin/users/${encodeURIComponent(user.id)}`, {
        headers: this.headers,
        data: { isActive: false },
      });
      expect(updated.status(), `disable user failed: ${await updated.text()}`).toBe(200);
    }

    await this.page.request.post('/api/auth/logout', { headers: this.headers });
    await this.page.context().clearCookies();
    return { id: user.id, username: options.username, password, displayName };
  }

  async deleteUser(userId: string): Promise<void> {
    if (!userId) return;
    await this.page.evaluate(async (id) => {
      await fetch(`/api/admin/users/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
    }, userId);
  }

  async defaultWorkspaceId(): Promise<string> {
    const res = await this.page.evaluate(async () => {
      const r = await fetch('/api/workspaces', { headers: { 'X-Apiman-Client': 'local-ui' } });
      return (await r.json()) as Array<{ id: string }>;
    });
    return res[0]!.id;
  }

  async createCollection(workspaceId: string, name: string): Promise<{ id: string }> {
    return this.page.evaluate(
      async ({ wsId, colName }) => {
        const res = await fetch(`/api/workspaces/${encodeURIComponent(wsId)}/collections`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
          body: JSON.stringify({ name: colName }),
        });
        return (await res.json()) as { id: string };
      },
      { wsId: workspaceId, colName: name },
    );
  }

  async createSavedRequest(
    workspaceId: string,
    payload: {
      name: string;
      method: string;
      url: string;
      headers?: Array<{ key: string; value: string; enabled: boolean }>;
      auth?: Record<string, unknown>;
      body?: string;
      allowPrivateNetwork?: boolean;
      collectionId?: string | null;
    },
  ): Promise<{ id: string }> {
    return this.page.evaluate(
      async ({ wsId, data }) => {
        const res = await fetch(`/api/workspaces/${encodeURIComponent(wsId)}/requests`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Apiman-Client': 'local-ui' },
          body: JSON.stringify({
            headers: [],
            auth: { type: 'none' },
            body: '',
            allowPrivateNetwork: false,
            ...data,
          }),
        });
        return (await res.json()) as { id: string };
      },
      { wsId: workspaceId, data: payload },
    );
  }

  async deleteSavedRequest(requestId: string): Promise<void> {
    await this.page.evaluate(async (id) => {
      await fetch(`/api/requests/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
    }, requestId);
  }

  async deleteCollection(collectionId: string): Promise<void> {
    await this.page.evaluate(async (id) => {
      await fetch(`/api/collections/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'X-Apiman-Client': 'local-ui' },
      });
    }, collectionId);
  }
}
