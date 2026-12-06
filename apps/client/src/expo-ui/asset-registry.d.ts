// Types React Native's untyped asset registry, which effect/ui-native reads too.
declare module 'react-native/asset-registry' {
  interface PackagerAsset {
    readonly httpServerLocation: string;
    readonly name: string;
    readonly type: string;
    readonly hash: string;
    readonly width?: number;
    readonly height?: number;
    readonly scales: ReadonlyArray<number>;
  }

  export const getAssetByID: (assetId: number) => PackagerAsset | undefined;
}
