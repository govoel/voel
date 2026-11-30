declare module 'react-native/Libraries/Utilities/Platform' {
  // React Native's platform constants, reached the way @effect/ui-native does, without React Native's JS entry.
  const Platform: { readonly OS: 'ios' | 'android'; readonly Version: number | string };
  export default Platform;
}
