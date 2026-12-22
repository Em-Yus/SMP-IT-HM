import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * Mengembalikan tinggi keyboard layar (px) secara real-time dan status tampil/sembunyi.
 * Memakai event bawaan React Native, sehingga berjalan lewat EAS OTA tanpa build APK baru.
 * iOS memakai `WillChangeFrame` agar animasi sheet sinkron dengan keyboard.
 */
export function useKeyboardInset() {
  const [height, setHeight] = useState(0);

  useEffect(() => {
    const showEvt = Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow';
    const hideEvt = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';

    const showSub = Keyboard.addListener(showEvt, (e) => {
      setHeight(Math.max(0, Math.round(e.endCoordinates?.height ?? 0)));
    });
    const hideSub = Keyboard.addListener(hideEvt, () => setHeight(0));

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  return { keyboardHeight: height, isKeyboardVisible: height > 0 };
}
