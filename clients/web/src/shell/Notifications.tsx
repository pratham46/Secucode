import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { connectLive } from '../api/live';
import type { NotificationDto, NotificationListDto } from '../api/types';
import { useAuth } from '../auth/AuthContext';
import { useNow } from '../lib/useNow';
import { Button, ErrorBar } from '../ui';
import { ago } from '../lib/ago';

const KEY = ['notifications'];

// The bell in the sidebar. The native popover closes on Escape and on a click elsewhere by itself.
export function Notifications({ collapsed }: { collapsed: boolean }) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const panel = useRef<HTMLDivElement>(null);
  const now = useNow(30_000);
  const list = useQuery({ queryKey: KEY, queryFn: () => api.get<NotificationListDto>('/api/notifications') });

  useEffect(() => connectLive(api, {
    NotificationReceived: () => {
      // What a notification announces is on some page: refresh the lists it could be about.
      for (const queryKey of [KEY, ['student-exams'], ['my-results'], ['attempt']]) void queryClient.invalidateQueries({ queryKey });
    },
  }, () => void queryClient.invalidateQueries({ queryKey: KEY })), [api, queryClient]);

  const read = async (ids: number[] | null) => {
    await api.post('/api/notifications/read', { ids });
    await queryClient.invalidateQueries({ queryKey: KEY });
  };
  const open = (n: NotificationDto) => {
    if (n.readAt === null) read([n.id]).catch(() => {}); // staying unread is harmless
    panel.current?.hidePopover?.();
    if (n.link?.startsWith('/')) navigate(n.link);
  };

  const unread = list.data?.unread ?? 0;
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications';
  return (
    <>
      <button type="button" className="nav-item bell" aria-label={label} title={collapsed ? label : undefined} {...{ popovertarget: 'bell-panel' }}>
        <svg className="nav-icon" width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z M10 21h4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <span className="nav-label">Notifications</span>
        {unread > 0 && <span className="bell-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
      </button>
      <span className="sr-only" role="status">{unread > 0 ? `${unread} unread notifications` : ''}</span>
      <div ref={panel} id="bell-panel" className="bell-panel" role="dialog" aria-label="Notifications" {...{ popover: 'auto' }}>
        <div className="row">
          <h2 className="subtitle">Notifications</h2>
          {unread > 0 && <Button variant="subtle" onClick={() => void read(null).catch(() => {})}>Mark all as read</Button>}
        </div>
        {list.isError ? <ErrorBar error={list.error} onRetry={() => list.refetch()} />
          : list.data?.items.length === 0 ? <p className="secondary">Nothing new.</p>
          : (
            <ul>
              {list.data?.items.map(n => (
                <li key={n.id}>
                  <button type="button" data-unread={n.readAt === null} onClick={() => open(n)}>
                    <strong>{n.title}</strong>
                    <span>{n.body}</span>
                    <time dateTime={n.createdAt} className="secondary">{ago(n.createdAt, now)}</time>
                  </button>
                </li>
              ))}
            </ul>
          )}
      </div>
    </>
  );
}
