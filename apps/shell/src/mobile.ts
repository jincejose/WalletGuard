import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import type { AlertNotification } from '@walletguard/contracts';
let enabled = false;
const delivered = new Set<number>();
export async function enableNotifications() {
  if (Capacitor.isNativePlatform())
    enabled =
      (await LocalNotifications.requestPermissions()).display === 'granted';
  else if ('Notification' in window)
    enabled = (await Notification.requestPermission()) === 'granted';
  else throw new Error('Notifications are unavailable in this browser.');
  if (!enabled) throw new Error('Notification permission was not granted.');
}
export async function notifyAlert(notification: AlertNotification) {
  if (!enabled || delivered.has(notification.id)) return;
  delivered.add(notification.id);
  if (Capacitor.isNativePlatform())
    await LocalNotifications.schedule({
      notifications: [
        {
          id: notification.id,
          title: 'WalletGuard alert',
          body: notification.message,
          schedule: { at: new Date(Date.now() + 1000) },
        },
      ],
    });
  else if ('Notification' in window && Notification.permission === 'granted')
    new Notification('WalletGuard alert', {
      body: notification.message,
      tag: String(notification.id),
    });
}
