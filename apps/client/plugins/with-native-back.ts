import { String } from 'effect';
import { withMainActivity } from 'expo/config-plugins';
import type { ConfigPlugin } from 'expo/config-plugins';

const onCreate = 'super.onCreate(null)\n';

// React Native handles every Back gesture before the native stacks see it, so Android can't preview them.
// Its callback is private until react/react-native#59292; react-native-screens' example app does the same.
const disableReactNativeCallback = `
    ReactActivity::class.java.getDeclaredField("mBackPressedCallback").let {
      it.isAccessible = true
      (it.get(this) as androidx.activity.OnBackPressedCallback).isEnabled = false
    }
`;

const withNativeBack = ((config) =>
  withMainActivity(config, (mod) => {
    if (!String.includes(onCreate)(mod.modResults.contents)) {
      throw new Error('The Android template has no super.onCreate(null) in MainActivity');
    }

    mod.modResults.contents = String.replace(
      onCreate,
      `${onCreate}${disableReactNativeCallback}`
    )(mod.modResults.contents);

    return mod;
  })) satisfies ConfigPlugin;

export default withNativeBack;
