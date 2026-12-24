import { type HttpClient } from '../http';

export interface AppNotification {
  id: string;
  kind: string;
  title: string;
  body: string;
  linkTab: string | null;
  requestId: string | null;
  read: boolean;
  createdAt: string;
}

/** The bell in the portal header: the signed-in user's own notifications. */
export class NotificationsEndpoint {
  constructor(private http: HttpClient) {}

  list(limit = 30): Promise<{ items: AppNotification[]; unread: number }> {
    return this.http.get<{ items: AppNotification[]; unread: number }>(`notifications?limit=${limit}`);
  }
  unreadCount(): Promise<{ unread: number }> {
    return this.http.get<{ unread: number }>('notifications/unread-count');
  }
  markRead(id: string): Promise<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>(`notifications/${id}/read`, {});
  }
  markAllRead(): Promise<{ ok: boolean }> {
    return this.http.post<{ ok: boolean }>('notifications/read-all', {});
  }
}
