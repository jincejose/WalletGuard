import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';

const defaultWalletGuardUrl =
  Platform.OS === 'android'
    ? 'http://10.0.2.2:8080/'
    : 'http://localhost:8080/';
const walletGuardUrl = (
  process.env.EXPO_PUBLIC_WALLETGUARD_URL ?? defaultWalletGuardUrl
).trim();

export default function App() {
  const webView = useRef<WebView<{}>>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener(
      'hardwareBackPress',
      () => {
        if (!canGoBack) return false;
        webView.current?.goBack();
        return true;
      },
    );
    return () => subscription.remove();
  }, [canGoBack]);

  function navigationChanged(state: WebViewNavigation) {
    setCanGoBack(state.canGoBack);
  }

  function handleNavigation(url: string) {
    if (/^https?:\/\//i.test(url)) return true;
    void Linking.openURL(url).catch(() =>
      setLoadError('This link could not be opened by an installed app.'),
    );
    return false;
  }

  function retry() {
    setLoadError('');
    setLoading(true);
    setReloadKey((current) => current + 1);
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar barStyle="light-content" />
      <WebView
        key={reloadKey}
        ref={webView}
        source={{ uri: walletGuardUrl }}
        javaScriptEnabled
        domStorageEnabled
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        allowsBackForwardNavigationGestures
        onNavigationStateChange={navigationChanged}
        onShouldStartLoadWithRequest={(request) =>
          handleNavigation(request.url)
        }
        onLoadStart={() => {
          setLoadError('');
          setLoading(true);
        }}
        onLoadEnd={() => setLoading(false)}
        onError={(event) => {
          setLoading(false);
          setLoadError(event.nativeEvent.description || 'Could not reach WalletGuard.');
        }}
        style={styles.webView}
      />
      {loading && !loadError && (
        <View style={styles.overlay} pointerEvents="none">
          <ActivityIndicator color="#47b66e" size="large" />
          <Text style={styles.message}>Opening WalletGuard…</Text>
        </View>
      )}
      {!!loadError && (
        <View style={styles.errorScreen}>
          <Text style={styles.title}>WalletGuard is unreachable</Text>
          <Text style={styles.message}>
            Start the WalletGuard Docker stack and check the phone’s connection
            to the computer. Current address: {walletGuardUrl}
          </Text>
          <Text style={styles.detail}>{loadError}</Text>
          <Pressable accessibilityRole="button" onPress={retry} style={styles.button}>
            <Text style={styles.buttonText}>Retry</Text>
          </Pressable>
        </View>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#050807' },
  webView: { flex: 1, backgroundColor: '#050807' },
  overlay: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    backgroundColor: '#050807',
  },
  errorScreen: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 28,
    backgroundColor: '#050807',
  },
  title: { color: '#e9f0eb', fontSize: 21, fontWeight: '700', marginBottom: 12 },
  message: {
    color: '#a0b0a6',
    fontSize: 15,
    lineHeight: 23,
    textAlign: 'center',
  },
  detail: { color: '#72867a', fontSize: 12, marginTop: 12, textAlign: 'center' },
  button: {
    marginTop: 22,
    borderRadius: 10,
    backgroundColor: '#38a85d',
    paddingHorizontal: 28,
    paddingVertical: 13,
  },
  buttonText: { color: '#041008', fontSize: 14, fontWeight: '700' },
});
