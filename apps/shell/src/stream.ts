import type {
  AlertNotification,
  SubscribeNotifications,
} from '@walletguard/contracts';
import { apiOrigin } from './apiOrigin';

export function notificationStream(token: string): SubscribeNotifications {
  return (onEvent, onStatus) => {
    const controller = new AbortController();
    let cursor = '0';
    async function connect() {
      while (!controller.signal.aborted) {
        try {
          onStatus('Connecting');
          const response = await fetch(
            `${apiOrigin}/api/v1/notifications/stream`,
            {
              headers: {
                Authorization: `Bearer ${token}`,
                'Last-Event-ID': cursor,
              },
              signal: controller.signal,
            },
          );
          if (response.status === 401) {
            onStatus('Session expired — sign in again');
            return;
          }
          if (!response.ok || !response.body)
            throw new Error('Stream unavailable');
          onStatus('Connected');
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          while (!controller.signal.aborted) {
            const next = await reader.read();
            if (next.done) break;
            buffer += decoder.decode(next.value, { stream: true });
            let end: number;
            while ((end = buffer.indexOf('\n\n')) >= 0) {
              const frame = buffer.slice(0, end);
              buffer = buffer.slice(end + 2);
              const data = frame
                .split('\n')
                .find((line) => line.startsWith('data: '));
              const id = frame
                .split('\n')
                .find((line) => line.startsWith('id: '));
              if (data) {
                const notification = JSON.parse(
                  data.slice(6),
                ) as AlertNotification;
                onEvent(notification);
                if (id) cursor = id.slice(4);
              }
            }
          }
        } catch {
          if (!controller.signal.aborted) onStatus('Reconnecting');
        }
        if (!controller.signal.aborted)
          await new Promise((resolve) => setTimeout(resolve, 2000));
      }
    }
    void connect();
    return () => controller.abort();
  };
}
