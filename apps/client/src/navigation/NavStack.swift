internal import ExpoModulesCore
import UIKit

final class NavStackView: ExpoView, UINavigationControllerDelegate {
  let onDismissed = EventDispatcher()
  let onTransitionEnd = EventDispatcher()

  /// The tab whose stack this is, empty for a sheet's.
  var tab = ""

  private let navigationController = UINavigationController()
  private var screens: [NavScreenView] = []
  private var isUpdateScheduled = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    navigationController.delegate = self
    addSubview(navigationController.view)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    navigationController.view.frame = bounds
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil {
      navigationController.willMove(toParent: nil)
      navigationController.removeFromParent()
      return
    }
    guard navigationController.parent == nil, let parent = parentViewController else {
      return
    }
    parent.addChild(navigationController)
    navigationController.didMove(toParent: parent)
  }

  override func mountChildComponentView(_ childComponentView: UIView, index: Int) {
    guard let screen = childComponentView as? NavScreenView else {
      return
    }
    screen.stack = self
    screens.insert(screen, at: min(index, screens.count))
    scheduleUpdate()
  }

  override func unmountChildComponentView(_ childComponentView: UIView, index: Int) {
    guard let screen = childComponentView as? NavScreenView else {
      return
    }
    screens.removeAll { $0 === screen }
    screen.stack = nil
    // Fabric requires an unmounted view to have no superview.
    screen.removeFromSuperview()
    // The screen and its controller retain each other.
    screen.controller.view = nil
    scheduleUpdate()
  }

  func screenWasRemoved(_ screen: NavScreenView) {
    guard screens.contains(where: { $0 === screen }) else {
      return
    }
    if screen.isLeaving {
      reportTransitionEnd(screen)
    } else if !screen.isNativelyDismissed {
      screen.isNativelyDismissed = true
      onDismissed(["screenKey": screen.screenKey])
    }
  }

  private func reportTransitionEnd(_ screen: NavScreenView) {
    guard !screen.hasReportedTransitionEnd else {
      return
    }
    screen.hasReportedTransitionEnd = true
    onTransitionEnd(["screenKey": screen.screenKey])
  }

  /// Fabric mounts and unmounts children one at a time; apply them together once the transaction is done.
  func scheduleUpdate() {
    guard !isUpdateScheduled else {
      return
    }
    isUpdateScheduled = true
    DispatchQueue.main.async { [weak self] in
      self?.isUpdateScheduled = false
      self?.update()
    }
  }

  private func update() {
    // Changing the controllers during a push, pop or swipe-back breaks it; try again once it ends.
    if let coordinator = navigationController.transitionCoordinator {
      coordinator.animate(alongsideTransition: nil) { [weak self] _ in self?.scheduleUpdate() }
      return
    }
    let shown = screens.filter { !$0.isLeaving && !$0.isNativelyDismissed }
    let controllers = shown.map(\.controller)
    for screen in screens {
      screen.hasBackDestination = controllers.first !== screen.controller
    }
    // The back button's menu on a screen jumps back to any screen below it, removing every screen in between.
    var removesBlocked = false
    for (below, screen) in zip(shown, shown.dropFirst()) {
      removesBlocked = removesBlocked || screen.preventDismiss
      below.hidesBackMenu = removesBlocked
    }
    shown.last?.hidesBackMenu = false
    if !controllers.isEmpty, controllers != navigationController.viewControllers {
      let animated = window != nil && !navigationController.viewControllers.isEmpty
      navigationController.setViewControllers(controllers, animated: animated)
    }
    updateBackGestures()
    for screen in screens where screen.isLeaving && screen.controller.parent == nil {
      reportTransitionEnd(screen)
    }
  }

  private func updateBackGestures() {
    let top = screens.last { $0.controller === navigationController.topViewController }
    let enabled = !(top?.preventDismiss ?? false)
    navigationController.interactivePopGestureRecognizer?.isEnabled = enabled
    if #available(iOS 26.0, *) {
      navigationController.interactiveContentPopGestureRecognizer?.isEnabled = enabled
    }
  }

  func navigationController(
    _ navigationController: UINavigationController,
    didShow viewController: UIViewController,
    animated: Bool
  ) {
    updateBackGestures()
  }

  private var parentViewController: UIViewController? {
    var responder: UIResponder? = self
    while let next = responder?.next {
      if let controller = next as? UIViewController {
        return controller
      }
      responder = next
    }
    return nil
  }
}

final class NavContainerController: UIViewController {
  private var lastSize = CGSize.zero

  var content: UIView? {
    didSet {
      guard oldValue !== content else {
        return
      }
      oldValue?.removeFromSuperview()
      if let content {
        view.addSubview(content)
        lastSize = .zero
        view.setNeedsLayout()
      }
    }
  }

  override func viewDidLayoutSubviews() {
    super.viewDidLayoutSubviews()
    guard let content else {
      return
    }
    content.frame = view.bounds
    // Yoga lays the content out at the size UIKit gives it, such as a sheet's.
    if view.bounds.size != lastSize, let expoView = content as? ExpoView {
      lastSize = view.bounds.size
      expoView.setViewSize(view.bounds.size)
    }
  }
}

final class NavStack: Module {
  public func definition() -> ModuleDefinition {
    View(NavStackView.self) {
      Events("onDismissed", "onTransitionEnd")

      Prop("tab") { (view: NavStackView, tab: String) in
        view.tab = tab
      }
    }
  }
}
