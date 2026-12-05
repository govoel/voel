# Native Home

A client-local first slice of Effect UI. Home and Details use Effect components,
Router commands and RouterStack. The rest of the client still uses Expo Router;
this stack owns only the Home tab. There is no second Kotlin/Swift route history.

- `elements.ts` defines the six elements this slice needs.
- `host.ts` implements Effect's synchronous Renderer.Host and publishes immutable
  view snapshots. React only transports these snapshots to Expo UI; screen state
  and navigation logic live in Effect. No stock React Native controls are used.
- `views.android.tsx` places the entire tree under one Expo UI Host, inheriting its
  MaterialExpressiveTheme. VoelStack uses Compose Navigation 3 for native
  transitions and predictive Back.
- `views.ios.tsx` uses Expo UI's SwiftUI controls with a UINavigationController
  whose keyed hosting controllers survive covered-screen updates. UIKit owns the
  real minimized Back button, its history menu, and interactive pop transitions.
- The Renderer and Router Layers are scoped to the mounted Home tab. Additional
  application Layers can be provided at that same boundary as screens migrate.

Native Back reports the source entry ID and an absolute target index. The bridge
rejects stale events, then asks Effect's Router to move. Blocks are mirrored to
native, and an inactive Home tab does not intercept Android Back. Popped view
snapshots survive until native finishes disposing their exit transition; their
Effect components are already unmounted and cannot receive stale events.

This is not yet a migration of the client's other stacks, tabs, account services,
or deep links. Home's internal routes are not exposed as Expo URL routes. Add
elements as real screens need them rather than building a general component kit.

## Verification

The focused host tests mount real Effect components and exercise push/pop,
covered-screen model retention, duplicate Back, blocks, and stale callbacks.
On device, enter a note on Home, open Details, and return using platform Back.
The note must remain. On Details, block navigation and check that Back cannot
leave; allow navigation and check that Back works again. On Android, also cancel
a predictive-Back gesture and check that Details remains visible.

Verified on an Android emulator and the iOS 27 simulator on m6, including
completed/cancelled native swipes, blocked navigation, and retained input. iOS
also verifies native Back taps and history-menu jumps. Pre-iOS-26 and physical
device gesture behavior have not been verified.

Native module changes require rebuilding the app, not just reloading Metro.
