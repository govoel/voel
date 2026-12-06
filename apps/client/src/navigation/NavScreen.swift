internal import ExpoModulesCore
import UIKit

final class NavScreenController: UIViewController {
  weak var screen: NavScreenView?
  private weak var contentScrollView: UIScrollView?

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    attachContentScrollView()
  }

  override func didMove(toParent parent: UIViewController?) {
    super.didMove(toParent: parent)
    if parent == nil, let screen, let stack = screen.stack {
      stack.screenWasRemoved(screen)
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
  @Field var sfSymbol: String = ""
  @Field var label: String = ""
}

final class NavScreenView: ExpoView {
  let onItemPress = EventDispatcher()
  let onDismissPrevented = EventDispatcher()

  let controller = NavScreenController()
  var screenKey = 0
  weak var stack: NavStackView?
  var isNativelyDismissed = false
  var hasReportedTransitionEnd = false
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
  var hasBackDestination = false {
    didSet { updateBackAction() }
  }
  /// Hides the history menu on the back button of the screen above, because jumping back through it would remove a
  /// screen that prevents dismissal.
  var hidesBackMenu = false {
    didSet {
      if oldValue != hidesBackMenu {
        controller.navigationItem.backBarButtonItem = hidesBackMenu ? MenuHiddenBackBarButtonItem() : nil
      }
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    controller.screen = self
    controller.view = self
    backgroundColor = .systemBackground
    controller.navigationItem.backButtonDisplayMode = .minimal
  }

  func setTrailingItems(_ items: [NavBarItem]) {
    // UIKit lists right bar items from the trailing edge.
    controller.navigationItem.rightBarButtonItems = items.reversed().map { item in
      let button = UIBarButtonItem(
        title: item.label,
        image: UIImage(systemName: item.sfSymbol),
        primaryAction: UIAction { [weak self] _ in
          self?.onItemPress(["id": item.id])
        }
      )
      button.accessibilityLabel = item.label
      return button
    }
  }

  private func updateBackAction() {
    controller.navigationItem.backAction =
      preventDismiss && hasBackDestination
      ? UIAction { [weak self] _ in
        self?.onDismissPrevented([:])
      }
      : nil
  }
}

/// A back button without the history menu, which pops several screens at once and so can't be blocked by
/// `backAction`. UIKit gives a back button its menu through `menu`, so ignoring that hides it.
private final class MenuHiddenBackBarButtonItem: UIBarButtonItem {
  override init() {
    super.init()
    // A custom back item ignores `backButtonDisplayMode`, so leave out the title to stay minimal.
    title = ""
  }

  @available(*, unavailable)
  required init?(coder: NSCoder) {
    fatalError("init(coder:) has not been implemented")
  }

  override var menu: UIMenu? {
    get { nil }
    set {}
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
