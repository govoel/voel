internal import ExpoModulesCore
import UIKit

final class NavStackView: ExpoView, UINavigationControllerDelegate {
  let onDismissed = EventDispatcher()
  let onTransitionEnd = EventDispatcher()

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
    screen.controller.view.addSubview(screen)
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
    scheduleUpdate()
  }

  func screenWasPoppedNatively(_ screen: NavScreenView) {
    guard screens.contains(where: { $0 === screen }), !screen.isLeaving, !screen.isNativelyDismissed else {
      return
    }
    screen.isNativelyDismissed = true
    onDismissed(["screenKey": screen.screenKey])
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
    let controllers = screens.filter { !$0.isLeaving && !$0.isNativelyDismissed }.map(\.controller)
    for screen in screens {
      // A custom back action synthesizes a button even on the root, where there is nowhere to pop.
      screen.hasBackDestination = controllers.first !== screen.controller
    }
    if !controllers.isEmpty, controllers != navigationController.viewControllers {
      let animated = window != nil && !navigationController.viewControllers.isEmpty
      navigationController.setViewControllers(controllers, animated: animated)
    }
    updateBackGestures()
    reportEndedTransitions()
  }

  private func reportEndedTransitions() {
    guard navigationController.transitionCoordinator == nil else {
      return
    }
    let shown = navigationController.viewControllers
    for screen in screens
    where screen.isLeaving && !screen.hasReportedTransitionEnd && !shown.contains(screen.controller) {
      screen.hasReportedTransitionEnd = true
      onTransitionEnd(["screenKey": screen.screenKey])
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
    reportEndedTransitions()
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
    }
  }
}
