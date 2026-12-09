import { useState, useCallback } from 'react';
import { DeviceEventEmitter, Platform, ToastAndroid } from 'react-native';

/**
 * Hook standar tarik layar ke bawah (Pull-to-Refresh) untuk seluruh halaman scrollable di Mobile-App,
 * menggantikan tombol refresh mengambang di pojok kanan atas layar.
 */
export function usePullToRefresh(onReload?: () => Promise<any> | void) {
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      if (onReload) {
        await Promise.resolve(onReload());
      } else {
        DeviceEventEmitter.emit('globalRefresh');
        await new Promise((resolve) => setTimeout(resolve, 650));
      }
      if (Platform.OS === 'android') {
        ToastAndroid.show('Data diperbarui', ToastAndroid.SHORT);
      }
    } catch (_e) {
    } finally {
      setRefreshing(false);
    }
  }, [onReload]);

  return { refreshing, onRefresh };
}
