internal import ExpoModulesCore
import UIKit

/// The view controller a `NavStack` pushes for one `NavScreen`. Its view holds the screen's component view.
final class NavScreenController: UIViewController {
  weak var screen: NavScreenView?
  private weak var contentScrollView: UIScrollView?

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    screen?.frame = view.bounds
    attachContentScrollView()
  }

  override func didMove(toParent parent: UIViewController?) {
    super.didMove(toParent: parent)
    // Popped by UIKit (back button or swipe) while JS still renders the screen.
    if parent == nil, let screen, let stack = screen.stack {
      stack.screenWasPoppedNatively(screen)
    }
  }

  /// Lets the navigation bar follow the screen's content scrolling under it (its scroll edge appearance).
  private func attachContentScrollView() {
    guard contentScrollView == nil, let found = firstScrollView(in: view) else {
      return
    }
    contentScrollView = found
    setContentScrollView(found, for: .top)
  }

  private func firstScrollView(in root: UIView) -> UIScrollView? {
    var queue = [root]
    while !queue.isEmpty {
      let view = queue.removeFirst()
      if let scrollView = view as? UIScrollView {
        return scrollView
      }
      queue.append(contentsOf: view.subviews)
    }
    return nil
  }
}

struct NavBarItem: Record {
  @Field var id: String = ""
  /// An SF Symbol name.
  @Field var icon: String = ""
  @Field var label: String = ""
}

/// One screen of a `NavStack`. Fabric mounts it into the stack, which places it in `controller`'s view.
final class NavScreenView: ExpoView {
  let onItemPress = EventDispatcher()
  let onDismissPrevented = EventDispatcher()

  let controller = NavScreenController()
  var screenKey = 0
  /// Set while the stack holds the screen as a mounted child.
  weak var stack: NavStackView?
  /// UIKit popped the screen before JS removed it, so JS removing it must not pop again.
  var isNativelyDismissed = false
  /// The stack reported the screen's exit transition ended.
  var hasEnded = false
  var isLeaving = false {
    didSet {
      if oldValue != isLeaving {
        stack?.scheduleUpdate()
      }
    }
  }
  var preventDismiss = false {
    didSet {
      updateBackAction()
      stack?.scheduleUpdate()
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    controller.screen = self
    controller.view.backgroundColor = .systemBackground
    controller.navigationItem.backButtonDisplayMode = .minimal
  }

  func setTrailingItems(_ items: [NavBarItem]) {
    // UIKit lists right bar items from the trailing edge.
    controller.navigationItem.rightBarButtonItems = items.reversed().map { item in
      let button = UIBarButtonItem(
        title: item.label,
        image: UIImage(systemName: item.icon),
        primaryAction: UIAction { [weak self] _ in
          self?.onItemPress(["id": item.id])
        }
      )
      button.accessibilityLabel = item.label
      return button
    }
  }

  /// While dismissal is prevented, the back button reports the attempt instead of popping.
  private func updateBackAction() {
    controller.navigationItem.backAction =
      preventDismiss
      ? UIAction { [weak self] _ in
        self?.onDismissPrevented([:])
      }
      : nil
  }
}

final class NavScreen: Module {
  public func definition() -> ModuleDefinition {
    View(NavScreenView.self) {
      Events("onItemPress", "onDismissPrevented")

      Prop("screenKey") { (view: NavScreenView, screenKey: Int) in
        view.screenKey = screenKey
      }
      Prop("title") { (view: NavScreenView, title: String) in
        view.controller.navigationItem.title = title
      }
      Prop("leaving") { (view: NavScreenView, leaving: Bool) in
        view.isLeaving = leaving
      }
      Prop("preventDismiss") { (view: NavScreenView, preventDismiss: Bool) in
        view.preventDismiss = preventDismiss
      }
      Prop("trailingItems") { (view: NavScreenView, items: [NavBarItem]) in
        view.setTrailingItems(items)
      }
    }
  }
}
