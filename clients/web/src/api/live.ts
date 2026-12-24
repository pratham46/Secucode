import { HubConnectionBuilder, HubConnectionState, LogLevel } from '@microsoft/signalr';
import type { ApiClient } from './client';
import type { LiveAttemptMessage, NotificationDto } from './types';

export const ATTEMPT_MESSAGES = ['AttemptStarted', 'EventRecorded', 'CodeSaved', 'AttemptSubmitted', 'DeadlineChanged', 'AttemptReopened', 'AttemptVoided'] as const;
export type AttemptMessage = (typeof ATTEMPT_MESSAGES)[number];
export type LiveHandlers = Partial<Record<AttemptMessage, (m: LiveAttemptMessage) => void> & { NotificationReceived(n: NotificationDto): void }>;
export interface LiveOptions { examId?: number; onDisconnected?(): void }

// The server puts each user in their own group on connect, so a student hears about their attempt without joining
// anything. Pushes sent while disconnected are lost: onConnected runs after every connect and reconnect so the
// caller re-reads the attempt (the backend's live contract). With an examId (staff), it first joins that exam's group.
export function connectLive(api: ApiClient, handlers: LiveHandlers, onConnected: () => void, { examId, onDisconnected }: LiveOptions = {}): () => void {
  const connection = new HubConnectionBuilder()
    .withUrl(new URL('/hubs/exams', location.origin).href, { accessTokenFactory: () => api.freshAccessToken() })
    .withAutomaticReconnect({ nextRetryDelayInMilliseconds: c => Math.min(30_000, 1000 * 2 ** c.previousRetryCount) })
    .configureLogging(LogLevel.Warning)
    .build();
  for (const [name, handler] of Object.entries(handlers)) connection.on(name, handler);
  const joined = async () => {
    if (examId !== undefined) await connection.invoke('JoinExam', examId);
    onConnected();
  };
  connection.onreconnecting(() => onDisconnected?.());
  connection.onreconnected(() => void joined().catch(() => onDisconnected?.()));

  let stopped = false;
  // Automatic reconnect covers drops after the first connect; this loop covers the first connect itself.
  void (async () => {
    while (!stopped) {
      try {
        if (connection.state === HubConnectionState.Disconnected) await connection.start();
        await joined();
        return;
      } catch {
        await new Promise(r => setTimeout(r, 5000));
      }
    }
  })();

  return () => {
    stopped = true;
    void connection.stop();
  };
}
