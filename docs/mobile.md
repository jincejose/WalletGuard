# Mobile and federation setup

The shell and all three remotes share React/TypeScript contracts. The shell owns
the authenticated API/SSE clients and injects them into remotes; wallet transport
is handled by the user's injected wallet or WalletConnect universal provider.

## Expo Go preview

`mobile/expo` is a small Expo Go app that opens the existing responsive WalletGuard
site in a native WebView. It reuses the Docker web gateway and BFF; it is a mobile
preview shell, not a rewrite of the feature screens in React Native. Expo's current
SDK and the WebView package are supported by Expo Go. Use Node 22.13 or newer.

Install Expo Go on the phone, then from the repository root:

```powershell
cd mobile/expo
npm install
npm start
```

Scan the Metro QR code with Expo Go. The phone and computer must be able to reach
each other. The app URL defaults to `http://10.0.2.2:8080/` for the Android
emulator and `http://localhost:8080/` for the iOS simulator. Override it with
`EXPO_PUBLIC_WALLETGUARD_URL` when using another device.

For a physical Android device connected by USB, keep the Compose gateway on its
loopback default and run `adb reverse tcp:8080 tcp:8080`. Then set the Expo app URL
to `http://localhost:8080/` before starting Metro:

```powershell
$env:EXPO_PUBLIC_WALLETGUARD_URL = 'http://localhost:8080/'
adb reverse tcp:8080 tcp:8080
cd mobile/expo
npm start
```

For a phone over Wi-Fi, get the computer's LAN IPv4 address with `ipconfig`, then
publish the web gateway on the private network and set that address in Expo:

```powershell
$env:WALLETGUARD_BIND = '0.0.0.0'
docker compose up -d web
$env:EXPO_PUBLIC_WALLETGUARD_URL = 'http://<computer-lan-ip>:8080/'
cd mobile/expo
npm start
```

Use this LAN binding only on a trusted private network. To restore loopback-only
access after mobile testing, run `docker compose up -d web` with
`WALLETGUARD_BIND` unset or set it to `127.0.0.1`.

The Expo Go WebView does not have desktop browser wallet extensions injected.
Use WalletConnect for mobile wallet pairing and configure the existing
`WALLETCONNECT_PROJECT_ID`. Background delivery and native notifications still
follow the Capacitor/device limitations below.

## Android debug build

Install Node 22+, JDK 21 and Android SDK platform 36 / build tools 35 or newer.
Set `JAVA_HOME`, `ANDROID_HOME` and optionally `GRADLE_USER_HOME` for your machine.
For an Android emulator with Compose on the host:

```powershell
npm ci
$env:VITE_API_ORIGIN = 'http://10.0.2.2:8080'
npm run mobile:sync
& '.\apps\shell\android\gradlew.bat' -p '.\apps\shell\android' assembleDebug --no-daemon
```

APK: `apps/shell/android/app/build/outputs/apk/debug/app-debug.apk`.
`mobile:bundle` copies all three real remote builds under the shell's bundled
`dist/remotes/` before Capacitor sync. Database/provider credentials are not bundled.
The debug manifest permits local HTTP; release builds should target an HTTPS BFF.
Native-origin CORS allows only Capacitor's localhost origins, without cookies.

For a USB-connected Android device, use `adb reverse tcp:8080 tcp:8080`, build with
`VITE_API_ORIGIN=http://localhost:8080`, and install with `adb install -r <apk>`.
The gateway is bound to host loopback by default, so a phone cannot simply use a LAN
IP without explicitly changing gateway bindings and network access.

## iOS

The generated `apps/shell/ios/App` Xcode/Swift Package Manager project includes the
same assets and local-notifications plugin. On macOS with Xcode, select a reachable
HTTPS API origin, run `npm run mobile:sync`, then `npm exec -w @walletguard/shell -- cap open ios`.
Choose a simulator or signing team/device and build. No iOS binary was built on Windows.

## WalletConnect and notifications

Create a free Reown/WalletConnect project, set its public `WALLETCONNECT_PROJECT_ID`
in `.env`, and recreate the BFF. In the app click **Connect with WalletConnect
(QR/mobile)**, scan the QR or use the MetaMask device link, and approve the session.
The requested transaction methods are wallet-managed; signing is still Sepolia-only.
Pairing can be cancelled. A project ID is configuration, not a wallet secret.

**Enable notifications** explicitly requests platform permission. Active-app SSE
events can schedule Capacitor local notifications; browsers use the Notification API.
This is not background push delivery: when the OS suspends the app, reconnecting SSE
replays durable missed notifications. Native notification display and real external
wallet pairing must be demonstrated on a device; automated wallet tests use an injected provider.

Browser downloads are implemented for CSV/ERP exports. Native WebView download/share
behaviour is device-dependent and was not verified; use the web UI for the judged export walkthrough.
